import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  consumeAuthReturnPath,
  extractInitials,
  formatFriendlyAuthError,
  normalizeAccountProfile,
  parseAuthCallbackLocation,
  saveAuthReturnPath,
  stripAuthCallbackParams,
  validateAvatarUrl,
  validateSafeReturnPath,
} from '../src/lib/accountProfile.ts';
import {
  DEVICE_LOCAL_SETTING_KEYS,
  mergeImportedSettings,
  sanitizeSettingsForBackup,
} from '../src/lib/backupFormat.ts';
import { resolveCanonicalRoute } from '../src/lib/router.ts';
import { createSyncCoordinator } from '../src/lib/syncCoordinator.ts';

function readRepoFile(relativePath) {
  return readFileSync(new URL(`../${relativePath}`, import.meta.url), 'utf8');
}

function stripJsComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function createMemoryStorage() {
  const map = new Map();
  return {
    map,
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function extractFunctionBody(source, anchor) {
  const start = source.indexOf(anchor);
  assert.notEqual(start, -1, `Expected to find anchor: ${anchor}`);

  // If the anchor contains an arrow function via useCallback(, move into its callback.
  let scanFrom = start;
  const arrowIdx = source.indexOf('=>', start);
  const nextBrace = source.indexOf('{', start);
  const parenStart = source.indexOf('(', start);

  if (anchor.includes('useCallback(')) {
    const innerParen = source.indexOf('(', start + anchor.length);
    if (innerParen !== -1 && innerParen < nextBrace) {
      let pDepth = 0;
      for (let i = innerParen; i < source.length; i += 1) {
        if (source[i] === '(') pDepth += 1;
        else if (source[i] === ')') {
          pDepth -= 1;
          if (pDepth === 0) {
            scanFrom = i + 1;
            break;
          }
        }
      }
    }
  } else if (parenStart !== -1 && parenStart < (nextBrace === -1 ? source.length : nextBrace)) {
    let pDepth = 0;
    for (let i = parenStart; i < source.length; i += 1) {
      if (source[i] === '(') pDepth += 1;
      else if (source[i] === ')') {
        pDepth -= 1;
        if (pDepth === 0) {
          scanFrom = i + 1;
          break;
        }
      }
    }
  } else if (arrowIdx !== -1 && (nextBrace === -1 || arrowIdx < nextBrace)) {
    scanFrom = arrowIdx + 2;
  }

  // Skip inline return type braces (e.g. Promise<{ ... }>) by advancing to the body '{'.
  let braceStart = source.indexOf('{', scanFrom);
  while (braceStart !== -1 && source[braceStart - 1] === '<') {
    let typeDepth = 0;
    for (let i = braceStart; i < source.length; i += 1) {
      if (source[i] === '{') typeDepth += 1;
      else if (source[i] === '}') {
        typeDepth -= 1;
        if (typeDepth === 0) {
          braceStart = source.indexOf('{', i + 1);
          break;
        }
      }
    }
  }
  assert.notEqual(braceStart, -1, `Expected opening brace after: ${anchor}`);

  let depth = 0;
  for (let i = braceStart; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return source.slice(start, i + 1);
      }
    }
  }
  assert.fail(`Unclosed function body for anchor: ${anchor}`);
}

const SYNC_TABLES = [
  'study_records',
  'prereq_status',
  'review_logs',
  'zaoju_entries',
  'quiz_attempts',
  'item_flags',
  'user_settings',
];

// ---------------------------------------------------------------------------
// 1. accountProfile.ts — validateAvatarUrl & extractInitials
// ---------------------------------------------------------------------------

test('accountProfile: validateAvatarUrl allows only HTTPS Googleusercontent hosts', () => {
  assert.equal(
    validateAvatarUrl('https://lh3.googleusercontent.com/a/example'),
    'https://lh3.googleusercontent.com/a/example'
  );
  assert.equal(
    validateAvatarUrl('https://googleusercontent.com/avatar'),
    'https://googleusercontent.com/avatar'
  );

  const rejected = [
    'http://lh3.googleusercontent.com/a/example',
    'javascript:alert(1)',
    'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    'https://evil-googleusercontent.com/a',
    'https://googleusercontent.com.evil.com/a',
    'https://user:pass@lh3.googleusercontent.com/a',
    'https://lh3.googleusercontent.com/a\nfoo',
    'https://lh3.googleusercontent.com/\u0000a',
    '',
    '   ',
    null,
    undefined,
    42,
    { url: 'https://lh3.googleusercontent.com/a/example' },
  ];

  for (const input of rejected) {
    assert.equal(
      validateAvatarUrl(input),
      null,
      `Expected avatar URL to be rejected: ${String(input)}`
    );
  }
});

test('accountProfile: extractInitials handles Latin, CJK, email fallback, and empty inputs', () => {
  assert.equal(extractInitials('Lin Wei', 'lin.wei@example.com'), 'LW');
  // Single-word Latin returns the single uppercase initial per implementation.
  assert.equal(extractInitials('Mei', 'mei@example.com'), 'M');
  assert.equal(extractInitials('张明', 'zhang@example.com'), '张');
  assert.equal(extractInitials('', 'lin.wei@example.com'), 'LW');
  assert.equal(extractInitials('   ', 'mei@example.com'), 'M');
  assert.equal(extractInitials('', '张明@example.com'), '张');
  assert.equal(extractInitials('', ''), 'Z');
  assert.equal(extractInitials('   ', '@example.com'), 'Z');
});

// ---------------------------------------------------------------------------
// 2. accountProfile.ts — normalizeAccountProfile & identity linking safety
// ---------------------------------------------------------------------------

test('accountProfile: normalizeAccountProfile gates link/unlink safely across identity states', () => {
  // Email-only user with known identities
  const emailOnly = normalizeAccountProfile(
    {
      id: 'u-email',
      email: 'mei@example.com',
      user_metadata: { full_name: 'Mei Chen' },
    },
    [{ id: 'id-email-1', provider: 'email' }]
  );
  assert.equal(emailOnly.identitiesKnown, true);
  assert.equal(emailOnly.hasGoogle, false);
  assert.equal(emailOnly.hasEmail, true);
  assert.equal(emailOnly.canLinkGoogle, true);
  assert.equal(emailOnly.canUnlinkGoogle, false);
  assert.equal(emailOnly.googleIdentityId, null);

  // Google-only user with known identities (must NEVER allow unlinking sole identity)
  const googleOnly = normalizeAccountProfile(
    {
      id: 'u-google',
      email: 'lin@example.com',
      user_metadata: {
        full_name: 'Lin Wei',
        avatar_url: 'https://lh3.googleusercontent.com/a/lin',
      },
    },
    [{ id: 'id-google-1', provider: 'google' }]
  );
  assert.equal(googleOnly.identitiesKnown, true);
  assert.equal(googleOnly.hasGoogle, true);
  assert.equal(googleOnly.hasEmail, false);
  assert.equal(googleOnly.canLinkGoogle, false);
  assert.equal(googleOnly.canUnlinkGoogle, false);
  assert.equal(googleOnly.googleIdentityId, 'id-google-1');
  assert.equal(googleOnly.avatarUrl, 'https://lh3.googleusercontent.com/a/lin');

  // Google + Email user with known identities (2 identities)
  const bothLinked = normalizeAccountProfile(
    {
      id: 'u-both',
      email: 'lin.wei@example.com',
      user_metadata: { full_name: 'Lin Wei' },
    },
    [
      { id: 'id-email-2', provider: 'email' },
      { identity_id: 'id-google-2', provider: 'google' },
    ]
  );
  assert.equal(bothLinked.identitiesKnown, true);
  assert.equal(bothLinked.hasGoogle, true);
  assert.equal(bothLinked.hasEmail, true);
  assert.equal(bothLinked.canLinkGoogle, false);
  assert.equal(bothLinked.canUnlinkGoogle, true);
  assert.equal(bothLinked.googleIdentityId, 'id-google-2');

  // Unknown identities (only app_metadata.providers present) must conservatively forbid unlink
  const unknownIdentities = normalizeAccountProfile({
    id: 'u-unknown',
    email: 'mystery@example.com',
    app_metadata: { providers: ['google', 'email'] },
  });
  assert.equal(unknownIdentities.identitiesKnown, false);
  assert.equal(unknownIdentities.hasGoogle, true);
  assert.equal(unknownIdentities.hasEmail, true);
  assert.equal(unknownIdentities.canLinkGoogle, false);
  assert.equal(unknownIdentities.canUnlinkGoogle, false);

  // Unsafe avatar URL on user metadata is stripped to null
  const unsafeAvatar = normalizeAccountProfile(
    {
      id: 'u-unsafe',
      email: 'safe@example.com',
      user_metadata: {
        avatar_url: 'javascript:alert(1)',
        picture: 'http://lh3.googleusercontent.com/a/insecure',
      },
    },
    [
      {
        id: 'id-google-3',
        provider: 'google',
        identity_data: {
          avatar_url: 'https://evil-googleusercontent.com/a/bad',
          picture: 'https://googleusercontent.com.evil.com/a/bad',
        },
      },
    ]
  );
  assert.equal(unsafeAvatar.avatarUrl, null);
});

// ---------------------------------------------------------------------------
// 3. accountProfile.ts — PKCE callback parsing, strip, open-redirect & TTL
// ---------------------------------------------------------------------------

test('accountProfile: validateSafeReturnPath allows app routes and blocks open redirects', () => {
  assert.equal(validateSafeReturnPath('/'), '/');
  assert.equal(validateSafeReturnPath('/b2/lesson/5?mode=listen'), '/b2/lesson/5?mode=listen');
  assert.equal(validateSafeReturnPath('/b5/hanzi?lesson=3'), '/b5/hanzi?lesson=3');

  const rejected = [
    '//evil.com',
    'https://evil.com/x',
    'javascript:alert(1)',
    '\\\\evil.com',
    '/auth/callback',
    '/auth/callback/',
    '/b0/lesson/1',
    '/b99/lesson/1',
    '/b5/lesson/1\nfoo',
    '/\u0000b5/lesson/1',
    '',
  ];

  for (const input of rejected) {
    assert.equal(
      validateSafeReturnPath(input),
      null,
      `Expected return path to be rejected: ${JSON.stringify(input)}`
    );
  }
});

test('accountProfile: saveAuthReturnPath and consumeAuthReturnPath enforce one-shot, owner scope, and 10m TTL', () => {
  const storage = createMemoryStorage();

  // Round-trip valid route & consume-once semantics
  const saved = saveAuthReturnPath('/b2/lesson/5?mode=listen', 'user-a', storage);
  assert.equal(saved, '/b2/lesson/5?mode=listen');
  assert.equal(consumeAuthReturnPath('user-a', storage), '/b2/lesson/5?mode=listen');
  assert.equal(consumeAuthReturnPath('user-a', storage), null);

  // Reject mismatched signed-in owner
  saveAuthReturnPath('/b5/hanzi?lesson=3', 'user-a', storage);
  assert.equal(consumeAuthReturnPath('user-b', storage), null);

  // Permit guest -> signed-in owner handoff
  saveAuthReturnPath('/b5/hanzi?lesson=3', 'guest', storage);
  assert.equal(consumeAuthReturnPath('user-b', storage), '/b5/hanzi?lesson=3');
  assert.equal(consumeAuthReturnPath('user-b', storage), null);

  // Reject unsafe return path on save
  assert.equal(saveAuthReturnPath('https://evil.com/x', 'guest', storage), null);

  // Expire after 10-minute (600_000 ms) TTL
  const key = 'zhongwen_studio_auth_return_v1';
  storage.setItem(
    key,
    JSON.stringify({
      path: '/b2/lesson/5?mode=listen',
      ownerScope: 'guest',
      savedAt: Date.now() - 600_001,
    })
  );
  assert.equal(consumeAuthReturnPath('user-a', storage), null);

  // Valid just inside TTL
  storage.setItem(
    key,
    JSON.stringify({
      path: '/b2/lesson/5?mode=listen',
      ownerScope: 'guest',
      savedAt: Date.now() - 599_000,
    })
  );
  assert.equal(consumeAuthReturnPath('user-a', storage), '/b2/lesson/5?mode=listen');

  // Reject future timestamp
  storage.setItem(
    key,
    JSON.stringify({
      path: '/b2/lesson/5?mode=listen',
      ownerScope: 'guest',
      savedAt: Date.now() + 60_000,
    })
  );
  assert.equal(consumeAuthReturnPath('user-a', storage), null);
});

test('accountProfile: parseAuthCallbackLocation classifies none, pkce-code, error, and legacy-implicit', () => {
  const none = parseAuthCallbackLocation('/', '', '');
  assert.equal(none.status, 'none');
  assert.equal(none.isCallbackPath, false);
  assert.equal(none.hasCode, false);
  assert.equal(none.hasAccessTokenFragment, false);

  const pkce = parseAuthCallbackLocation('/auth/callback', '?code=abc', '');
  assert.equal(pkce.status, 'pkce-code');
  assert.equal(pkce.isCallbackPath, true);
  assert.equal(pkce.hasCode, true);
  assert.equal(pkce.errorCode, null);

  const queryErr = parseAuthCallbackLocation(
    '/auth/callback',
    '?error=access_denied&error_description=User+denied',
    ''
  );
  assert.equal(queryErr.status, 'error');
  assert.equal(queryErr.errorCode, 'access_denied');
  assert.equal(queryErr.errorDescription, 'User denied');

  const hashErr = parseAuthCallbackLocation(
    '/auth/callback',
    '',
    '#error=server_error&error_description=Temporarily+unavailable'
  );
  assert.equal(hashErr.status, 'error');
  assert.equal(hashErr.errorCode, 'server_error');
  assert.equal(hashErr.errorDescription, 'Temporarily unavailable');

  const implicit = parseAuthCallbackLocation(
    '/auth/callback',
    '',
    '#access_token=tok123&token_type=bearer'
  );
  assert.equal(implicit.status, 'legacy-implicit');
  assert.equal(implicit.hasAccessTokenFragment, true);
});

test('accountProfile: stripAuthCallbackParams removes OAuth params/fragments and preserves app params', () => {
  assert.equal(
    stripAuthCallbackParams({
      pathname: '/auth/callback',
      search: '?code=abc&state=xyz&error=access_denied&error_code=401&error_description=nope',
      hash: '#access_token=tok&refresh_token=ref',
    }),
    '/'
  );

  assert.equal(
    stripAuthCallbackParams({
      pathname: '/auth/callback/',
      search: '?code=abc&state=xyz&lesson=3',
      hash: '#section-2',
    }),
    '/?lesson=3#section-2'
  );

  assert.equal(
    stripAuthCallbackParams({
      pathname: '/b2/lesson/5',
      search: '?mode=listen&code=stale&state=s1',
      hash: '#access_token=secret&expires_in=3600',
    }),
    '/b2/lesson/5?mode=listen'
  );

  assert.equal(
    stripAuthCallbackParams({
      pathname: '/b5/hanzi',
      search: '?lesson=3',
      hash: '#stroke-order',
    }),
    '/b5/hanzi?lesson=3#stroke-order'
  );
});

test('accountProfile: formatFriendlyAuthError maps OAuth failures to calm learner-facing copy', () => {
  const denied = formatFriendlyAuthError({ code: 'access_denied' });
  assert.match(denied, /cancel/i);
  assert.match(denied, /local study data is safe/i);

  const expired = formatFriendlyAuthError('invalid_grant: code expired');
  assert.match(expired, /expired/i);
  assert.match(expired, /try signing in again/i);

  const pkce = formatFriendlyAuthError('missing pkce code verifier');
  assert.match(pkce, /another tab|expired/i);
  assert.match(pkce, /google sign-in/i);

  const manualLinking = formatFriendlyAuthError('Manual linking is disabled');
  assert.match(manualLinking, /turned off|server settings/i);

  const alreadyLinked = formatFriendlyAuthError('Identity is already linked to another user');
  assert.match(alreadyLinked, /already linked/i);
  assert.match(alreadyLinked, /another zhongwen studio account/i);
});

// ---------------------------------------------------------------------------
// 4. backupFormat.ts (P0.3 — 5 device-local credential/endpoint keys)
// ---------------------------------------------------------------------------

test('backupFormat (P0.3): sanitize and merge isolate all 5 device-local credential/endpoint keys', () => {
  const expectedKeys = ['aiApiKey', 'aiEndpoint', 'syncPassword', 'syncEndpoint', 'syncUsername'];
  assert.deepEqual([...DEVICE_LOCAL_SETTING_KEYS].sort(), [...expectedKeys].sort());

  const localSettings = {
    theme: 'dark',
    scriptMode: 'traditional',
    newPerDay: 15,
    aiApiKey: 'local-ai-key',
    aiEndpoint: 'https://local-ai.example/v1',
    syncPassword: 'local-sync-password',
    syncEndpoint: 'https://local-dav.example/sync',
    syncUsername: 'local-dav-user',
  };

  const sanitized = sanitizeSettingsForBackup(localSettings);
  assert.equal(sanitized.theme, 'dark');
  assert.equal(sanitized.scriptMode, 'traditional');
  assert.equal(sanitized.newPerDay, 15);
  for (const key of expectedKeys) {
    assert.equal(sanitized[key], '', `sanitizeSettingsForBackup must blank ${key}`);
  }

  const incomingSettings = {
    theme: 'light',
    scriptMode: 'simplified',
    aiApiKey: 'attacker-ai-key',
    aiEndpoint: 'https://attacker.example/ai',
    syncPassword: 'attacker-password',
    syncEndpoint: 'https://attacker.example/dav',
    syncUsername: 'attacker-user',
  };

  const merged = mergeImportedSettings(localSettings, incomingSettings);
  assert.equal(merged.theme, 'light');
  assert.equal(merged.scriptMode, 'simplified');
  for (const key of expectedKeys) {
    assert.equal(
      merged[key],
      localSettings[key],
      `mergeImportedSettings must preserve local ${key} and ignore remote value`
    );
  }
});

// ---------------------------------------------------------------------------
// 5. syncCoordinator.ts (P1.1 — A -> B mid-flight isolation & sign-out reset)
// ---------------------------------------------------------------------------

test('syncCoordinator (P1.1): switching A -> B mid-flight isolates stale resolve and resets on sign-out', async () => {
  const deferredA = createDeferred();
  const syncedAtB = '2026-12-28T07:30:00.000Z';
  const calls = [];

  const coordinator = createSyncCoordinator({
    isOnline: () => true,
    debounceMs: 5000,
    performSync: (userId) => {
      calls.push(userId);
      if (userId === 'user-a') return deferredA.promise;
      if (userId === 'user-b') return Promise.resolve({ syncedAt: syncedAtB });
      throw new Error(`Unexpected user: ${userId}`);
    },
  });

  try {
    coordinator.setSession('user-a');
    const syncAPromise = coordinator.syncNow();
    assert.equal(coordinator.getState().status, 'syncing');
    assert.deepEqual(calls, ['user-a']);

    // Switch to User B while User A's sync is still pending.
    coordinator.setSession('user-b');
    const outcomeB = await coordinator.syncNow();
    assert.deepEqual(calls, ['user-a', 'user-b']);
    assert.deepEqual(outcomeB, { syncedAt: syncedAtB });

    const stateAfterB = coordinator.getState();
    assert.equal(stateAfterB.userId, 'user-b');
    assert.equal(stateAfterB.status, 'synced');
    assert.equal(stateAfterB.lastSyncedAt, syncedAtB);
    assert.equal(stateAfterB.lastError, null);
    assert.equal(stateAfterB.dirtyCount, 0);

    // Resolving stale User A AFTER User B completes must not overwrite User B's state.
    deferredA.resolve({ syncedAt: '2026-12-28T06:00:00.000Z' });
    assert.equal(await syncAPromise, null);

    const stateAfterStaleA = coordinator.getState();
    assert.equal(stateAfterStaleA.userId, 'user-b');
    assert.equal(stateAfterStaleA.status, 'synced');
    assert.equal(stateAfterStaleA.lastSyncedAt, syncedAtB);
    assert.equal(stateAfterStaleA.lastError, null);
    assert.equal(stateAfterStaleA.dirtyCount, 0);

    // Sign-out clears sync metadata and transitions to local mode.
    coordinator.setSession(null);
    const signedOut = coordinator.getState();
    assert.equal(signedOut.userId, null);
    assert.equal(signedOut.lastSyncedAt, null);
    assert.equal(signedOut.dirtyCount, 0);
    assert.equal(signedOut.lastError, null);
    assert.equal(signedOut.status, 'local');
  } finally {
    coordinator.dispose();
  }
});

test('syncCoordinator (P1.1): stale User A rejection after User B completes does not taint User B', async () => {
  const deferredA = createDeferred();
  const syncedAtB = '2026-12-28T08:00:00.000Z';

  const coordinator = createSyncCoordinator({
    isOnline: () => true,
    debounceMs: 5000,
    performSync: (userId) => {
      if (userId === 'user-a') return deferredA.promise;
      return Promise.resolve({ syncedAt: syncedAtB });
    },
  });

  try {
    coordinator.setSession('user-a');
    const syncAPromise = coordinator.syncNow();

    coordinator.setSession('user-b');
    await coordinator.syncNow();
    assert.equal(coordinator.getState().status, 'synced');
    assert.equal(coordinator.getState().lastSyncedAt, syncedAtB);

    deferredA.reject(new Error('stale network error from A'));
    assert.equal(await syncAPromise, null);

    const stateAfterReject = coordinator.getState();
    assert.equal(stateAfterReject.userId, 'user-b');
    assert.equal(stateAfterReject.status, 'synced');
    assert.equal(stateAfterReject.lastSyncedAt, syncedAtB);
    assert.equal(stateAfterReject.lastError, null);
    assert.equal(stateAfterReject.dirtyCount, 0);
  } finally {
    coordinator.dispose();
  }
});

// ---------------------------------------------------------------------------
// 6. router.ts (P1.2 — /auth/callback route)
// ---------------------------------------------------------------------------

test('router (P1.2): /auth/callback and /auth/callback/ resolve as non-book auth callback routes', () => {
  for (const path of ['/auth/callback', '/auth/callback/']) {
    const resolved = resolveCanonicalRoute(path, '');
    assert.equal(resolved.isAuthCallback, true, `${path}: isAuthCallback`);
    assert.equal(resolved.route.isAuthCallback, true, `${path}: route.isAuthCallback`);
    assert.equal(resolved.invalidRoute, false, `${path}: invalidRoute`);
    assert.equal(resolved.explicitBook, false, `${path}: explicitBook`);
    assert.equal(resolved.wasLegacyAlias, false, `${path}: wasLegacyAlias`);
    assert.equal(resolved.canonicalPath, '/auth/callback', `${path}: canonicalPath`);
  }
});

// ---------------------------------------------------------------------------
// 7. Security & Data Integrity Contracts (db.ts, supabaseSync.ts, App.tsx, QuizPage.tsx)
// ---------------------------------------------------------------------------

test('contract (db.ts): summary, atomic replace, session re-check, schema v4, and no auto-enroll', () => {
  const src = readRepoFile('src/lib/db.ts');

  // getLocalLearnerSummary tracks required fields
  const summaryFn = extractFunctionBody(src, 'export async function getLocalLearnerSummary()');
  for (const field of [
    'itemFlags',
    'totalZaojuEntries',
    'nonSeedStudyRecords',
    'hasTransferableData',
  ]) {
    assert.match(summaryFn, new RegExp(`\\b${field}\\b`), `getLocalLearnerSummary must track ${field}`);
  }

  // replaceLocalAccountSnapshotFromCloud runs in a single 'rw' transaction, merges safely, clears recovery snapshot, checks session
  const replaceFn = extractFunctionBody(
    src,
    'export async function replaceLocalAccountSnapshotFromCloud('
  );
  const txMatches = replaceFn.match(/db\.transaction\(\s*['"]rw['"]/g) ?? [];
  assert.equal(txMatches.length, 1, 'replaceLocalAccountSnapshotFromCloud must use a single rw transaction');
  assert.match(replaceFn, /\bmergeImportedSettings\(/);
  assert.match(replaceFn, /\bclearPreRestoreSnapshot\(\)/);
  assert.match(replaceFn, /\bisCurrentSession\b/);
  assert.match(replaceFn, /assertCurrent\(\)/);

  // applyMergedSyncSnapshot re-checks isCurrentSession() after async reads
  const mergeFn = extractFunctionBody(src, 'export async function applyMergedSyncSnapshot(');
  const promiseAllIdx = mergeFn.indexOf('Promise.all(');
  assert.notEqual(promiseAllIdx, -1, 'applyMergedSyncSnapshot must read live tables');
  const postRead = mergeFn.slice(promiseAllIdx);
  assert.match(
    postRead,
    /isCurrentSession\(\)/,
    'applyMergedSyncSnapshot must re-check isCurrentSession() after async reads'
  );

  // Dexie schema v4 untouched
  assert.match(src, /export const SCHEMA_VERSIONS = \[1, 2, 3, 4\] as const;/);
  assert.match(src, /this\.version\(4\)/);
  assert.doesNotMatch(src, /this\.version\(5\)/);

  // ensureSeeded() does not auto-enroll 'lesson-1'
  const seededFn = extractFunctionBody(src, 'export async function ensureSeeded()');
  assert.doesNotMatch(seededFn, /lesson-1/);
  assert.doesNotMatch(seededFn, /enrollLessonIntoFsrs/);
});

test('contract (supabaseSync.ts): PKCE config, unlink guard, pagination, validation, and session guards', () => {
  const src = readRepoFile('src/lib/supabaseSync.ts');
  const code = stripJsComments(src);

  assert.match(code, /flowType:\s*['"]pkce['"]/);
  assert.match(code, /detectSessionInUrl:\s*true/);
  assert.doesNotMatch(
    code,
    /\bexchangeCodeForSession\b/,
    'supabaseSync.ts must rely on detectSessionInUrl and never call exchangeCodeForSession'
  );
  assert.match(code, /\$\{window\.location\.origin\}\/auth\/callback/);
  assert.match(code, /signOut\(\s*\{\s*scope:\s*['"]local['"]\s*\}\s*\)/);
  assert.match(code, /\.linkIdentity\(/);

  const unlinkFn = extractFunctionBody(code, 'export async function unlinkGoogleAccount()');
  assert.match(unlinkFn, /getUserIdentities\(\)/);
  assert.match(unlinkFn, /unlinkIdentity\(/);

  const paginateFn = extractFunctionBody(code, 'async function fetchAllPaginated<T>(');
  assert.match(paginateFn, /if\s*\(\s*page\.length\s*===\s*0\s*\)\s*break;/);
  assert.match(paginateFn, /offset\s*\+=\s*page\.length;/);

  assert.match(code, /export function validateRemoteSyncSnapshot\(/);
  assert.match(code, /validateRemoteSyncSnapshot\(\{/);
  assert.match(code, /onLocalMerged/);

  const upsertFn = extractFunctionBody(code, 'async function upsertInChunks(');
  assert.match(upsertFn, /checkSession\?\.\(\)/);
});

test('contract (App.tsx): generation guard, safe cloud replace, dirty tracking, and no exchangeCodeForSession', () => {
  const src = readRepoFile('src/App.tsx');
  const code = stripJsComments(src);

  assert.match(code, /\bauthActivationGenRef\b/);

  // Immediate setSession(null) on UID change before awaits
  const activateFn = extractFunctionBody(code, 'const activateCloudSession = useCallback(');
  const setSessionNullIdx = activateFn.indexOf('coordinatorRef.current?.setSession(null)');
  const firstAwaitIdx = activateFn.indexOf('await ');
  assert.notEqual(setSessionNullIdx, -1, 'activateCloudSession must suspend sync on UID change');
  assert.notEqual(firstAwaitIdx, -1, 'activateCloudSession should await local owner check');
  assert.ok(
    setSessionNullIdx < firstAwaitIdx,
    'setSession(null) on UID change must execute before any await'
  );

  // pullCloudSnapshotForUser before replaceLocalAccountSnapshotFromCloud, and no resetLocalLearnerDataForAccountSwitch
  const startFreshFn = extractFunctionBody(code, 'const handleStartFreshFromCloud = useCallback(');
  const pullIdx = startFreshFn.indexOf('pullCloudSnapshotForUser(');
  const replaceIdx = startFreshFn.indexOf('replaceLocalAccountSnapshotFromCloud(');
  assert.notEqual(pullIdx, -1, 'handleStartFreshFromCloud must pull cloud snapshot first');
  assert.notEqual(replaceIdx, -1, 'handleStartFreshFromCloud must call replaceLocalAccountSnapshotFromCloud');
  assert.ok(pullIdx < replaceIdx, 'pullCloudSnapshotForUser must run before replaceLocalAccountSnapshotFromCloud');
  assert.doesNotMatch(startFreshFn, /\bresetLocalLearnerDataForAccountSwitch\b/);

  // onLocalMerged wired into syncWithSupabase
  assert.match(code, /onLocalMerged:\s*async\s*\(\)\s*=>/);

  // recordStudyLocation marks coordinator dirty
  const recordLocFn = extractFunctionBody(code, 'const recordStudyLocation = useCallback(');
  assert.match(recordLocFn, /coordinatorRef\.current\?\.markDirty\(true\)/);

  // Zero exchangeCodeForSession anywhere in App.tsx
  assert.doesNotMatch(code, /\bexchangeCodeForSession\b/);
});

test('contract (QuizPage.tsx): handleFlagQuestion refreshes app data for sync', () => {
  const src = readRepoFile('src/pages/QuizPage.tsx');
  const flagFn = extractFunctionBody(src, 'const handleFlagQuestion = async');
  assert.match(flagFn, /\bonRefreshData\(\)/);
});

// ---------------------------------------------------------------------------
// 8. SQL Migration 003_google_account_sync_hardening.sql (P2)
// ---------------------------------------------------------------------------

test('migration 003 (P2): pins search_path, adds zaoju index, and enforces least-privilege grants on all 7 tables', () => {
  const sql = readRepoFile('supabase/migrations/003_google_account_sync_hardening.sql');
  const lower = sql.toLowerCase();

  assert.match(
    lower,
    /create or replace function public\.preserve_newer_updated_at\(\)[\s\S]*?set search_path = ''/
  );
  assert.match(
    lower,
    /create index if not exists idx_zaoju_entries_user_created\s+on public\.zaoju_entries\s*\(user_id,\s*created_at asc,\s*client_id\)/
  );

  for (const table of SYNC_TABLES) {
    assert.match(
      lower,
      new RegExp(`revoke all on table public\\.${table} from anon;`),
      `Expected REVOKE ALL from anon on ${table}`
    );
    assert.match(
      lower,
      new RegExp(`revoke delete, truncate, references, trigger on table public\\.${table} from authenticated;`),
      `Expected REVOKE destructive privileges from authenticated on ${table}`
    );
    assert.match(
      lower,
      new RegExp(`grant select, insert, update on table public\\.${table} to authenticated;`),
      `Expected GRANT select, insert, update to authenticated on ${table}`
    );
  }
});

// ---------------------------------------------------------------------------
// 9. Helium High Remediation Wave (P1.1, P1.3, P2.3, P2.4, P3.2)
// ---------------------------------------------------------------------------

test('P1.1 (supabaseSync.ts): initializes auth before getSession, preserves session on init error, and reports missing PKCE verifier', () => {
  const src = readRepoFile('src/lib/supabaseSync.ts');
  const code = stripJsComments(src);
  const fn = extractFunctionBody(code, 'export async function getAuthCallbackErrorOrSession()');

  const initIdx = fn.indexOf('client.auth.initialize()');
  const errorBranchIdx = fn.indexOf("if (parsed.status === 'error')");
  const getSessionAfterInitIdx = fn.indexOf('const { data, error } = await client.auth.getSession()');
  assert.notEqual(initIdx, -1, 'Expected client.auth.initialize() call in getAuthCallbackErrorOrSession');
  assert.ok(errorBranchIdx !== -1 && initIdx > errorBranchIdx, 'initialize() should run on the non-error callback path');
  assert.ok(
    getSessionAfterInitIdx !== -1 && initIdx < getSessionAfterInitIdx,
    'client.auth.initialize() must run before client.auth.getSession()'
  );

  // Preserves existing session & profile on initResult?.error
  const initErrBlock = fn.slice(initIdx, getSessionAfterInitIdx);
  assert.match(initErrBlock, /if\s*\(\s*initResult\?\.error\s*\)/);
  assert.match(initErrBlock, /client\.auth\.getSession\(\)/);
  assert.match(initErrBlock, /getSupabaseAccountProfile\(\)/);
  assert.match(initErrBlock, /formatFriendlyAuthError\(\s*initResult\.error,\s*['"]sign-in['"]\s*\)/);

  // Surfaces code_verifier error when pkce-code yields no session
  assert.match(
    fn,
    /if\s*\(\s*parsed\.status\s*===\s*['"]pkce-code['"]\s*\)\s*\{[\s\S]*?formatFriendlyAuthError\(\s*['"]code_verifier['"],\s*['"]sign-in['"]\s*\)/
  );
});

test('P1.3 (accountProfile.ts): canUnlinkGoogle requires a supported email identity with a usable email address', () => {
  const unsupportedProviders = ['phone', 'anonymous', 'github', 'apple'];
  for (const provider of unsupportedProviders) {
    const profile = normalizeAccountProfile(
      {
        id: `u-${provider}`,
        email: 'learner@example.com',
        user_metadata: { full_name: 'Learner' },
      },
      [
        { id: 'id-google-1', provider: 'google' },
        { id: `id-${provider}-1`, provider },
      ]
    );
    assert.equal(
      profile.canUnlinkGoogle,
      false,
      `Google paired only with ${provider} must NOT allow unlinking`
    );
  }

  // Email identity with missing, empty, or whitespace-only email everywhere must fail closed
  for (const badEmail of [undefined, null, '', '   ']) {
    const profile = normalizeAccountProfile(
      {
        id: 'u-email-empty',
        email: badEmail,
      },
      [
        { id: 'id-google-1', provider: 'google' },
        { id: 'id-email-1', provider: 'email', identity_data: { email: '   ' } },
      ]
    );
    assert.equal(
      profile.canUnlinkGoogle,
      false,
      `Google + email identity with no usable email (${JSON.stringify(badEmail)}) must NOT allow unlinking`
    );
  }

  // Valid email on user.email permits unlink
  const withUserEmail = normalizeAccountProfile(
    { id: 'u-ok-user', email: 'lin@example.com' },
    [
      { id: 'id-google-1', provider: 'google' },
      { id: 'id-email-1', provider: 'email' },
    ]
  );
  assert.equal(withUserEmail.canUnlinkGoogle, true);

  // Valid email on email identity_data permits unlink even if user.email is empty
  const withIdentityEmail = normalizeAccountProfile(
    { id: 'u-ok-id', email: '' },
    [
      { id: 'id-google-1', provider: 'google' },
      { id: 'id-email-1', provider: 'email', identity_data: { email: 'lin@example.com' } },
    ]
  );
  assert.equal(withIdentityEmail.canUnlinkGoogle, true);

  // Unknown identities must stay conservative
  const unknown = normalizeAccountProfile({
    id: 'u-unknown',
    email: 'lin@example.com',
    app_metadata: { providers: ['google', 'email'] },
  });
  assert.equal(unknown.identitiesKnown, false);
  assert.equal(unknown.canUnlinkGoogle, false);
});

test('P2.3 (accountProfile.ts, supabaseSync.ts, App.tsx): preserves explicit guard errors and context-specific fallbacks', () => {
  const explicitMessages = [
    'Supabase environment variables are not configured.',
    'Enter a valid email address.',
    'Sign in before linking a Google account.',
    'Sign in before managing linked sign-in methods.',
    'Could not verify your linked sign-in methods right now. Please try again.',
    'No Google account is linked to this profile.',
    'Add another sign-in method before disconnecting Google so you cannot lock yourself out.',
    'Could not locate your Google sign-in method to disconnect.',
  ];

  for (const msg of explicitMessages) {
    assert.equal(formatFriendlyAuthError(msg, 'unlink'), msg);
    assert.equal(formatFriendlyAuthError(new Error(msg), 'magic-link'), msg);
  }

  // Context-specific fallback copy
  assert.match(formatFriendlyAuthError(new Error('boom'), 'sign-out'), /sign out/i);
  assert.match(formatFriendlyAuthError(new Error('boom'), 'unlink'), /disconnect/i);
  assert.match(formatFriendlyAuthError(new Error('boom'), 'link'), /link your google account/i);
  assert.match(formatFriendlyAuthError(new Error('boom'), 'magic-link'), /sign-in link/i);
  assert.match(formatFriendlyAuthError(new Error('boom'), 'sign-in'), /complete sign-in/i);
  assert.match(formatFriendlyAuthError(new Error('boom')), /complete sign-in/i);

  // Double-wrap idempotency for mapped error messages
  for (const [raw, ctx] of [
    ['code_verifier', 'sign-in'],
    ['invalid_grant', 'sign-in'],
    ['Failed to fetch', 'unlink'],
    ['429 too many requests', 'magic-link'],
    ['Manual linking is disabled', 'link'],
    ['redirect_uri not allowed', 'sign-in'],
  ]) {
    const first = formatFriendlyAuthError(raw, ctx);
    const second = formatFriendlyAuthError(new Error(first), ctx);
    assert.equal(second, first, `Expected idempotent formatting for ${raw}`);
  }

  // Verify context propagation in supabaseSync.ts and App.tsx
  const syncCode = stripJsComments(readRepoFile('src/lib/supabaseSync.ts'));
  assert.match(syncCode, /formatFriendlyAuthError\(\s*error,\s*['"]magic-link['"]\s*\)/);
  assert.match(syncCode, /formatFriendlyAuthError\(\s*error,\s*['"]link['"]\s*\)/);
  assert.match(syncCode, /formatFriendlyAuthError\(\s*unlinkError,\s*['"]unlink['"]\s*\)/);
  assert.match(syncCode, /formatFriendlyAuthError\(\s*error,\s*['"]sign-out['"]\s*\)/);

  const appCode = stripJsComments(readRepoFile('src/App.tsx'));
  assert.match(appCode, /formatFriendlyAuthError\(\s*err,\s*['"]sign-out['"]\s*\)/);
  assert.match(appCode, /formatFriendlyAuthError\(\s*err,\s*['"]magic-link['"]\s*\)/);
  assert.match(appCode, /formatFriendlyAuthError\(\s*err,\s*['"]link['"]\s*\)/);
  assert.match(appCode, /formatFriendlyAuthError\(\s*err,\s*['"]unlink['"]\s*\)/);
});

test('P2.4 (App.tsx): drains latestActivationPromiseRef before setAuthChecked(true) and keeps zero hooks after startupError', () => {
  const code = stripJsComments(readRepoFile('src/App.tsx'));

  const startupIdx = code.indexOf('if (startupError)');
  assert.notEqual(startupIdx, -1, 'Expected if (startupError) early return in App.tsx');

  const refIdx = code.indexOf('const latestActivationPromiseRef = useRef<Promise<void> | null>(null);');
  assert.ok(refIdx !== -1 && refIdx < startupIdx, 'latestActivationPromiseRef must be declared before if (startupError)');

  const afterStartup = code.slice(startupIdx);
  assert.doesNotMatch(
    afterStartup,
    /\buse(?:State|Effect|Memo|Callback|Ref|Reducer|Context|LayoutEffect)\s*\(/,
    'Zero React hooks may appear after if (startupError)'
  );

  const activateFn = extractFunctionBody(code, 'const activateCloudSession = useCallback(');
  assert.match(activateFn, /latestActivationPromiseRef\.current\s*=\s*currentPromise/);
  assert.match(activateFn, /if\s*\(\s*latestActivationPromiseRef\.current\s*===\s*currentPromise\s*\)/);

  const drainIdx = code.indexOf('while (latestActivationPromiseRef.current)');
  const setAuthCheckedIdx = code.indexOf('if (active) setAuthChecked(true);');
  assert.notEqual(drainIdx, -1, 'Expected drain loop over latestActivationPromiseRef.current');
  assert.ok(
    setAuthCheckedIdx !== -1 && drainIdx < setAuthCheckedIdx,
    'Drain loop must settle before setAuthChecked(true)'
  );
});

test('P3.2 (App.tsx): adoption and discard ConfirmAction dialogs guard double-submit while accountBusy', () => {
  const src = readRepoFile('src/App.tsx');
  const busyMatches = src.match(/busy=\{adoptingAccount \|\| accountBusy\}/g) ?? [];
  assert.equal(
    busyMatches.length,
    2,
    'Expected busy={adoptingAccount || accountBusy} on both adoption and discard ConfirmAction dialogs'
  );
});
