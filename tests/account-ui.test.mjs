import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { computeStudyDataSummary } from '../src/lib/studyDataSummary.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const read = (rel) => readFileSync(path.join(rootDir, rel), 'utf8');
const normalizeWhitespace = (source) => source.replace(/\s+/g, ' ');

function assertIncludes(source, needles, label) {
  for (const needle of needles) {
    assert.ok(source.includes(needle), `${label} must include ${JSON.stringify(needle)}`);
  }
}

function importSources(source) {
  return [...source.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((match) => match[1]);
}

function assertPresentationalOnly(rel, source) {
  const forbiddenImport =
    /supabaseSync|@supabase\/supabase-js|(?:^|\/)db\.ts$|syncCoordinator/;
  for (const specifier of importSources(source)) {
    assert.ok(
      !forbiddenImport.test(specifier),
      `${rel} must remain presentational; unexpected import ${JSON.stringify(specifier)}`
    );
  }
}

const EMPTY_INPUT = {
  hasChosenBook: false,
  records: [],
  prereqs: [],
  quizAttempts: [],
  zaojuEntries: [],
  logs: [],
};

function makeRecord(
  lexemeId,
  { stability = 0.5, writingStability = 0, quarantined = false } = {}
) {
  return {
    lexemeId,
    fsrsCard: { stability },
    writingFsrsCard: { stability: writingStability },
    quarantined,
    skillStage: 'recognize',
    lapses: 0,
    tapCount: 0,
  };
}

test('studyDataSummary: clean state returns unchosen-book labels and zero counts', () => {
  const empty = computeStudyDataSummary({ ...EMPTY_INPUT });
  assert.deepEqual(empty, {
    currentBookLabel: 'Choose a textbook',
    currentLessonLabel: 'No lesson selected',
    hasChosenBook: false,
    fsrsEnrolledCount: 0,
    quarantinedCount: 0,
    recognitionMasteredCount: 0,
    writingMasteredCount: 0,
    prereqsCheckedCount: 0,
    prereqsKnownCount: 0,
    quizAttemptsCount: 0,
    activeZaojuCount: 0,
    activityLogCount: 0,
  });

  const nullBook = computeStudyDataSummary({
    ...EMPTY_INPUT,
    activeBookId: null,
    hasChosenBook: true,
  });
  assert.equal(nullBook.hasChosenBook, false, 'null activeBookId must stay unchosen');
  assert.equal(nullBook.currentBookLabel, 'Choose a textbook');
  assert.equal(nullBook.currentLessonLabel, 'No lesson selected');
  assert.equal(nullBook.fsrsEnrolledCount, 0);

  const notChosen = computeStudyDataSummary({
    ...EMPTY_INPUT,
    activeBookId: 'b3',
    activeLessonNumber: 4,
    hasChosenBook: false,
  });
  assert.equal(notChosen.hasChosenBook, false, 'hasChosenBook: false must not resolve a book');
  assert.equal(notChosen.currentBookLabel, 'Choose a textbook');
  assert.equal(notChosen.currentLessonLabel, 'No lesson selected');
  assert.equal(notChosen.activityLogCount, 0);
});

test('studyDataSummary: rich Foundation fixture dedupes rows, honors mastery thresholds, and counts quarantined cards', () => {
  const records = [
    // Duplicate lexemeId: the earlier mastered row must be overridden by the later row.
    makeRecord('b3-l4-猜', { stability: 10, writingStability: 10 }),
    makeRecord('b3-l4-猜', { stability: 1, writingStability: 0.5 }),
    // Recognition at the exact threshold (2) and writing above it.
    makeRecord('b3-l4-谜', { stability: 2, writingStability: 3 }),
    // Writing-only mastery; recognition stays below threshold.
    makeRecord('b3-l4-谁', { stability: 0.5, writingStability: 2 }),
    // Enrolled but neither card is mastered.
    makeRecord('b3-l4-雪', { stability: 0.5, writingStability: 0.5 }),
    // Quarantined cards keep high stability values to prove they are excluded from mastery.
    makeRecord('b3-legacy-1', { stability: 12, writingStability: 12, quarantined: true }),
    makeRecord('b3-legacy-2', { stability: 2, writingStability: 2, quarantined: true }),
  ];

  const prereqs = [
    // Duplicate char: last entry ('needs-review') wins over 'known'.
    { char: '猜', status: 'known', updatedAt: '2026-01-01T00:00:00.000Z' },
    { char: '猜', status: 'needs-review', updatedAt: '2026-01-02T00:00:00.000Z' },
    // Duplicate char: last entry ('known') wins over 'needs-review'.
    { char: '谜', status: 'needs-review', updatedAt: '2026-01-01T00:00:00.000Z' },
    { char: '谜', status: 'known', updatedAt: '2026-01-02T00:00:00.000Z' },
    // Unknown is neither checked nor known.
    { char: '谁', status: 'unknown', updatedAt: '2026-01-01T00:00:00.000Z' },
    { char: '雪', status: 'needs-review', updatedAt: '2026-01-01T00:00:00.000Z' },
  ];

  const quizAttempts = [
    { quizId: 'b3-lesson-1' },
    { quizId: 'b3-lesson-2' },
    { quizId: 'b3-review-1' },
  ];

  const zaojuEntries = [
    { lessonId: 'b3-l4', targetWord: '猜', input: '我猜对了。', createdAt: '2026-01-01T00:00:00.000Z' },
    { lessonId: 'b3-l4', targetWord: '谜', input: '这是一个谜。', createdAt: '2026-01-02T00:00:00.000Z' },
    {
      lessonId: 'b3-l4',
      targetWord: '谁',
      input: '他是谁？',
      createdAt: '2026-01-03T00:00:00.000Z',
      deletedAt: '2026-01-04T00:00:00.000Z',
    },
  ];

  const logs = [
    { lexemeId: 'b3-l4-猜', rating: 3, strand: 'language', durationSec: 4, timestamp: '2026-01-01T00:00:00.000Z' },
    { lexemeId: 'b3-l4-谜', rating: 3, strand: 'input', durationSec: 5, timestamp: '2026-01-02T00:00:00.000Z' },
    { lexemeId: 'b3-l4-谁', rating: 2, strand: 'output', durationSec: 6, timestamp: '2026-01-03T00:00:00.000Z' },
    { lexemeId: 'b3-l4-雪', rating: 4, strand: 'fluency', durationSec: 7, timestamp: '2026-01-04T00:00:00.000Z' },
    { lexemeId: 'b3-l4-猜', rating: 1, strand: 'language', durationSec: 3, timestamp: '2026-01-05T00:00:00.000Z' },
  ];

  const summary = computeStudyDataSummary({
    activeBookId: 'b3',
    activeLessonNumber: 4,
    hasChosenBook: true,
    records,
    prereqs,
    quizAttempts,
    zaojuEntries,
    logs,
  });

  assert.equal(summary.hasChosenBook, true);
  assert.equal(summary.currentBookLabel, 'Book 3 · 第三册');
  assert.equal(summary.currentLessonLabel, 'Lesson 4 · 猜一猜');

  assert.equal(summary.quarantinedCount, 2, 'both quarantined rows must be counted');
  assert.equal(summary.fsrsEnrolledCount, 4, 'deduped, non-quarantined rows only');
  assert.equal(summary.recognitionMasteredCount, 1, 'only the deduped active recognition card at stability >= 2');
  assert.equal(summary.writingMasteredCount, 2, 'writing mastery is counted independently of recognition');

  assert.equal(summary.prereqsCheckedCount, 3, 'known + needs-review after last-entry-wins dedupe');
  assert.equal(summary.prereqsKnownCount, 1, 'known only after last-entry-wins dedupe');

  assert.equal(summary.activeZaojuCount, 2, 'deleted tombstones must not count as active sentences');
  assert.equal(summary.quizAttemptsCount, quizAttempts.length);
  assert.equal(summary.quizAttemptsCount, 3);
  assert.equal(summary.activityLogCount, logs.length, 'raw activity log rows are reported as-is');
  assert.equal(summary.activityLogCount, 5);
});

test('studyDataSummary: Book 5 resolves its volume label and Lesson 1 title cleanly', () => {
  const summary = computeStudyDataSummary({
    activeBookId: 'b5',
    activeLessonNumber: 1,
    hasChosenBook: true,
    records: [],
    prereqs: [],
    quizAttempts: [],
    zaojuEntries: [],
    logs: [],
  });

  assert.equal(summary.hasChosenBook, true);
  assert.equal(summary.currentBookLabel, 'Book 5 · 第五册');
  assert.equal(summary.currentLessonLabel, 'Lesson 1 · 买文具');
  assert.equal(summary.fsrsEnrolledCount, 0);
  assert.equal(summary.quarantinedCount, 0);
  assert.equal(summary.recognitionMasteredCount, 0);
  assert.equal(summary.writingMasteredCount, 0);
  assert.equal(summary.prereqsCheckedCount, 0);
  assert.equal(summary.prereqsKnownCount, 0);
  assert.equal(summary.quizAttemptsCount, 0);
  assert.equal(summary.activeZaojuCount, 0);
  assert.equal(summary.activityLogCount, 0);
});

test('GoogleMark: inline SVG only, decorative accessibility, and zero remote URLs', () => {
  const source = read('src/components/account/GoogleMark.tsx');
  assertIncludes(
    source,
    [
      '<svg',
      'aria-hidden="true"',
      'focusable="false"',
      'viewBox="0 0 24 24"',
      'xmlns="http://www.w3.org/2000/svg"',
    ],
    'GoogleMark'
  );

  const withoutSvgNamespace = source.replace(
    'xmlns="http://www.w3.org/2000/svg"',
    ''
  );
  assert.ok(
    !/https?:\/\//.test(withoutSvgNamespace),
    'GoogleMark must not reference any remote URL outside the SVG namespace'
  );
  for (const banned of ['<img', 'src=', 'href=', 'url(', 'fetch(', '<image']) {
    assert.ok(
      !source.includes(banned),
      `GoogleMark must stay self-contained and avoid ${JSON.stringify(banned)}`
    );
  }
});

test('AccountAvatar: privacy-preserving lazy image with keyed single-shot initials fallback', () => {
  const source = read('src/components/account/AccountAvatar.tsx');
  assertIncludes(
    source,
    [
      'referrerPolicy="no-referrer"',
      'loading="lazy"',
      'decoding="async"',
      'alt=""',
      "key={avatarUrl ?? 'none'}",
      'const [failed, setFailed] = useState(false)',
      'const showImage = Boolean(avatarUrl) && !failed',
      'onError={() => setFailed(true)}',
      '{initials}',
    ],
    'AccountAvatar'
  );

  assert.equal(
    (source.match(/onError=/g) || []).length,
    1,
    'AccountAvatar must have exactly one image error handler'
  );
  assert.equal(
    (source.match(/setFailed\(true\)/g) || []).length,
    1,
    'AccountAvatar must flip to initials exactly once per URL'
  );
  assert.ok(
    !source.includes('setFailed(false)'),
    'AccountAvatar must not retry a failed avatar URL'
  );
  assert.ok(
    !source.includes('onLoad='),
    'AccountAvatar must not re-arm retries on image load'
  );
});

test('AccountProfileCard: three honest states, wrappable emails, 44px targets, and presentational-only imports', () => {
  const rel = 'src/components/account/AccountProfileCard.tsx';
  const source = read(rel);
  assertPresentationalOnly(rel, source);

  // State 1: Supabase not configured.
  assertIncludes(
    source,
    [
      'if (!isConfigured)',
      'Cloud sync is not configured',
      'Cloud sync is not configured in this environment',
      'nothing is lost or uploaded',
    ],
    'AccountProfileCard unconfigured state'
  );

  // State 2: configured but signed out (Google button + email Magic Link form).
  assertIncludes(
    source,
    [
      'if (!profile)',
      'Sign in to sync your study data',
      'Continue with Google',
      'leadingIcon={<GoogleMark />}',
      '<form onSubmit={handleMagicLinkSubmit}',
      'type="email"',
      'Send Magic Link',
      'onSignInMagicLink?.(trimmed)',
    ],
    'AccountProfileCard signed-out state'
  );

  // State 3: signed in (avatar, provider badges, Link/Unlink Google, Sync now, Sign out).
  assertIncludes(
    source,
    [
      '<AccountAvatar',
      'profile.avatarUrl',
      'profile.initials',
      'profile.hasGoogle',
      'profile.hasEmail',
      'aria-label="Linked sign-in methods"',
      'Link Google account',
      'onLinkGoogle',
      'Unlink Google',
      'onRequestUnlinkGoogle',
      'Sync now',
      'onSyncNow',
      'Sign out',
      'onSignOut',
    ],
    'AccountProfileCard signed-in state'
  );

  // Long emails and error/notice text must wrap cleanly.
  assert.ok(source.includes('break-words'), 'AccountProfileCard must use break-words');
  assert.ok(
    source.includes('[overflow-wrap:anywhere]'),
    'AccountProfileCard must use overflow-wrap:anywhere'
  );
  const emailMarkup = "{emailAddress || 'No email address on file'}";
  const emailIdx = source.indexOf(emailMarkup);
  assert.ok(emailIdx !== -1, 'AccountProfileCard must render the signed-in email address');
  const emailBlock = source.slice(Math.max(0, emailIdx - 260), emailIdx);
  assert.ok(
    emailBlock.includes('break-words [overflow-wrap:anywhere]'),
    'signed-in email address must wrap anywhere'
  );

  // 44px minimum touch targets for every action and the email input.
  assert.ok(
    source.includes("const BUTTON_CLASS = 'min-h-[44px] motion-reduce:transition-none'"),
    'AccountProfileCard buttons must use the shared 44px class'
  );
  const buttonClassUses = source
    .split(/\r?\n/)
    .filter(
      (line) => line.includes('BUTTON_CLASS') && !line.includes('const BUTTON_CLASS')
    ).length;
  assert.ok(
    buttonClassUses >= 6,
    'AccountProfileCard must apply the 44px button class across its actions'
  );
  assert.ok(
    source.includes('className="min-h-[44px] motion-reduce:transition-none"'),
    'AccountProfileCard email input must be at least 44px tall'
  );
});

test('StudyDataSummaryCard: honest local preference labeling, quarantine notice, and private-on-device boundary', () => {
  const rel = 'src/components/account/StudyDataSummaryCard.tsx';
  const source = read(rel);
  const normalized = normalizeWhitespace(source);
  assertPresentationalOnly(rel, source);

  assertIncludes(
    source,
    [
      'summary.currentBookLabel',
      'summary.currentLessonLabel',
      'tabular-nums',
      'summary.quarantinedCount > 0',
      'Quarantined cards kept safe',
      'Private on this device',
      'Publisher PDFs',
      'Microphone shadowing recordings',
      'AI API keys & endpoints',
      'WebDAV backup passwords & endpoints',
      'Local active-book navigation preference',
      'FSRS Enrolled',
      'Recognition Mastered',
      'Writing Mastered',
      'Foundations Checked / Known',
      'Quiz Attempts',
      'Active 造句',
      'Activity Logs',
    ],
    'StudyDataSummaryCard'
  );

  assert.ok(
    normalized.includes(
      'Active book and last lesson are a local navigation preference — they stay on this device and are not synced.'
    ),
    'StudyDataSummaryCard must honestly label active book and lesson as a local, unsynced preference'
  );
  assert.ok(
    normalized.includes(
      'safely quarantined and excluded from active reviews. Nothing was deleted.'
    ),
    'StudyDataSummaryCard must explain quarantined cards are excluded but preserved'
  );
  assert.ok(
    normalized.includes(
      'These items stay in this browser and are never uploaded to your account or cloud sync:'
    ),
    'StudyDataSummaryCard must state the device-local privacy boundary'
  );
  assert.ok(
    normalized.includes('tabular-nums break-words [overflow-wrap:anywhere]'),
    'StudyDataSummaryCard count tiles must use tabular-nums and wrap safely'
  );
});

test('account/index.ts: exports all four presentational account components', () => {
  const source = read('src/components/account/index.ts');
  const exported = new Set();
  for (const match of source.matchAll(/export\s*\{([\s\S]*?)\}\s*from/g)) {
    for (const rawEntry of match[1].split(',')) {
      const entry = rawEntry.trim();
      if (!entry || entry.startsWith('type ')) continue;
      exported.add(entry.split(/\s+as\s+/).pop().trim());
    }
  }

  for (const name of [
    'GoogleMark',
    'AccountAvatar',
    'AccountProfileCard',
    'StudyDataSummaryCard',
  ]) {
    assert.ok(exported.has(name), `account/index.ts must export ${name}`);
  }
});

test('SettingsPanel: keeps deep-linkable sync section and renders account cards plus unlink confirmation', () => {
  const source = read('src/components/shell/SettingsPanel.tsx');

  const syncEntry = source.match(
    /\{\s*key:\s*'sync',[\s\S]*?anchorId:\s*'settings-section-sync',\s*\}/
  );
  assert.ok(syncEntry, 'SettingsPanel must keep the sync section entry');
  assertIncludes(
    syncEntry[0],
    ["label: 'Account & Study Data'", "anchorId: 'settings-section-sync'"],
    'SettingsPanel sync section entry'
  );

  assertIncludes(
    source,
    [
      "case 'sync':",
      'id="settings-section-sync"',
      '<AccountProfileCard',
      'isConfigured={supabaseEnabled}',
      '<StudyDataSummaryCard',
      'summary={studyDataSummary}',
      '<ConfirmAction',
      'title="Unlink Google account?"',
      'confirmLabel="Unlink Google"',
      'onConfirm={() => void handleConfirmUnlink()}',
      'onUnlinkGoogle',
    ],
    'SettingsPanel'
  );
});

test('shell integration: account profile wiring, 44px touch targets, and no hardcoded Book 5 hrefs', () => {
  const files = [
    ['src/components/shell/StudioSidebar.tsx', true],
    ['src/components/shell/MobileHeader.tsx', true],
    ['src/components/shell/MoreSheet.tsx', true],
    ['src/components/Layout.tsx', false],
  ];

  for (const [rel, usesAvatar] of files) {
    const source = read(rel);
    assert.ok(source.includes('accountProfile'), `${rel} must wire accountProfile`);
    assert.ok(source.includes('onOpenAccount'), `${rel} must wire onOpenAccount`);
    if (usesAvatar) {
      assert.ok(source.includes('<AccountAvatar'), `${rel} must render AccountAvatar`);
    }
    assert.ok(source.includes('min-h-[44px]'), `${rel} must preserve 44px touch targets`);
    assert.ok(
      !/bookId\s*:\s*['"]b5['"]/.test(source),
      `${rel} must not hardcode bookId: 'b5' in hrefs`
    );
    assert.ok(
      !/href\s*=\s*["'][^"']*bookId=b5/.test(source),
      `${rel} must not hardcode bookId=b5 in hrefs`
    );
  }

  const layout = read('src/components/Layout.tsx');
  assert.ok(
    (layout.match(/accountProfile=\{accountProfile\}/g) || []).length >= 3,
    'Layout must forward accountProfile to sidebar, mobile header, and more sheet'
  );
  assert.ok(
    (layout.match(/onOpenAccount=\{openAccountSection\}/g) || []).length >= 3,
    'Layout must forward onOpenAccount to sidebar, mobile header, and more sheet'
  );
  assert.ok(
    layout.includes("openSettingsAt('settings-section-sync')"),
    'Layout must open Account & Study Data at the sync anchor'
  );
});

test('BookSelectionPage: preserves volume CTA mode and non-blocking account shortcut', () => {
  const source = read('src/pages/BookSelectionPage.tsx');
  assertIncludes(
    source,
    [
      'ctaMode="volume"',
      'onOpenAccount?: () => void',
      'const handleOpenAccount = onOpenAccount ?? onOpenSettings;',
      '<AccountAvatar',
      '<GoogleMark',
      '<span>Sign in to sync</span>',
      'supabaseEnabled ?',
    ],
    'BookSelectionPage'
  );
  assert.ok(
    (source.match(/onClick=\{handleOpenAccount\}/g) || []).length >= 2,
    'BookSelectionPage signed-in and signed-out account shortcuts must open Account & Study Data'
  );
});

test('VERCEL_SUPABASE_SETUP.md: Google OAuth, ordered migrations, PKCE, secrets warning, and privacy boundary', () => {
  const doc = read('docs/VERCEL_SUPABASE_SETUP.md');

  assertIncludes(
    doc,
    [
      'https://xuexizhongwen-gilt.vercel.app',
      '001_init_sync.sql',
      '002_safe_incremental_sync.sql',
      '003_google_account_sync_hardening.sql',
      '/auth/callback',
      'Google Cloud Console',
      'Google Auth Platform',
      'Web application',
      'Authorized JavaScript origins',
      'Authorized redirect URI',
      'Manual Linking',
      'Allow manual linking',
      'PKCE',
      "flowType: 'pkce'",
      '## Privacy Boundary',
      'What Syncs vs. What Stays on Device',
      'Publisher textbook PDFs',
      'Microphone / shadowing recordings',
      'aiApiKey',
      'syncPassword',
      'activeBook',
    ],
    'docs/VERCEL_SUPABASE_SETUP.md'
  );

  const migrations = [
    '001_init_sync.sql',
    '002_safe_incremental_sync.sql',
    '003_google_account_sync_hardening.sql',
  ];
  const migrationIndexes = migrations.map((name) => doc.indexOf(name));
  assert.ok(
    migrationIndexes.every((index) => index !== -1),
    'all three migrations must be documented'
  );
  assert.ok(
    migrationIndexes[0] < migrationIndexes[1] && migrationIndexes[1] < migrationIndexes[2],
    'migrations must be documented in order 001 -> 002 -> 003'
  );

  const warningLine = doc.split(/\r?\n/).find((line) => line.includes('Security warning'));
  assert.ok(warningLine, 'docs must include a Security warning paragraph');
  for (const needle of ['Never', 'GOOGLE_CLIENT_SECRET', 'service_role', 'VITE_*']) {
    assert.ok(
      warningLine.includes(needle),
      `security warning must mention never exposing ${needle}`
    );
  }
});

test('P1.2: Layout initializes lastOpenAccountRequestRef to 0 so boot errors still open Account & Study Data', () => {
  const layout = read('src/components/Layout.tsx');
  assert.ok(
    layout.includes('const lastOpenAccountRequestRef = useRef(0);'),
    'Layout must initialize lastOpenAccountRequestRef to 0'
  );
  assert.ok(
    !layout.includes('useRef(openAccountRequestKey)'),
    'Layout must not seed lastOpenAccountRequestRef from the initial request key'
  );
  assert.ok(
    layout.includes(
      'openAccountRequestKey > 0 && openAccountRequestKey !== lastOpenAccountRequestRef.current'
    ),
    'Layout must keep the positive-key guard so normal boot (0) does not open Settings'
  );
});

test('P2.1 & P3.1: unlink confirmation is hoisted outside renderSectionContent and duplicate section panes are gated', () => {
  const source = read('src/components/shell/SettingsPanel.tsx');

  const renderStart = source.indexOf('const renderSectionContent =');
  assert.ok(renderStart !== -1, 'SettingsPanel must define renderSectionContent');
  const returnStart = source.indexOf('\n  return (', renderStart);
  assert.ok(returnStart !== -1, 'SettingsPanel must return JSX after renderSectionContent');
  const renderBody = source.slice(renderStart, returnStart);
  assert.ok(
    !renderBody.includes('<ConfirmAction'),
    'the unlink ConfirmAction must not be rendered inside renderSectionContent'
  );

  const confirmIdx = source.indexOf('<ConfirmAction');
  const sheetCloseIdx = source.lastIndexOf('</Sheet>');
  assert.ok(confirmIdx !== -1, 'SettingsPanel must still render the unlink ConfirmAction');
  assert.ok(
    sheetCloseIdx !== -1 && confirmIdx > sheetCloseIdx,
    'the unlink ConfirmAction must be mounted once alongside the Sheet, outside renderSectionContent'
  );
  assertIncludes(
    source.slice(confirmIdx, confirmIdx + 1400),
    [
      'title="Unlink Google account?"',
      'confirmLabel="Unlink Google"',
      'onConfirm={() => void handleConfirmUnlink()}',
      'unlinkBusy || Boolean(accountBusy && accountBusyAction === \'unlink-google\')',
    ],
    'hoisted unlink ConfirmAction'
  );

  assertIncludes(
    source,
    [
      "matchMedia('(min-width: 640px)')",
      '{isDesktop ? renderSectionContent(activeSection) : null}',
      '{!isDesktop && mobileSection !== null ? renderSectionContent(mobileSection) : null}',
    ],
    'SettingsPanel active-pane gating'
  );
  assert.ok(
    !source.includes('Syncing pauses until you sign in again'),
    'unlink modal copy must not claim syncing pauses after unlinking Google'
  );
  assert.ok(
    normalizeWhitespace(source).includes(
      'Your email sign-in and active cloud sync remain intact.'
    ),
    'unlink modal copy must explain email sign-in and cloud sync remain intact'
  );
});

test('P2.2: Dashboard sync footer button constrains long email overflow', () => {
  const source = read('src/pages/Dashboard.tsx');
  assertIncludes(
    source,
    [
      'max-w-full min-w-0 inline-flex items-center gap-2',
      'font-medium shrink-0 ${sync.textClass}',
      'hidden sm:inline truncate min-w-0 text-[var(--ink-muted)]',
      '· {cloudEmail}',
    ],
    'Dashboard sync footer'
  );
});

test('P3.3: vercel.json sets private, no-store caching on /auth/callback', () => {
  const config = JSON.parse(read('vercel.json'));
  const rule = (config.headers ?? []).find((entry) => entry.source === '/auth/callback');
  assert.ok(rule, 'vercel.json must declare an explicit /auth/callback header rule');
  assert.ok(
    rule.headers.some(
      (header) => header.key === 'Cache-Control' && header.value === 'private, no-store'
    ),
    '/auth/callback must set Cache-Control: private, no-store'
  );
});

test('UI hygiene: forbidden legacy utilities are absent from account components and modified shell/chooser files', () => {
  const accountDir = path.join(rootDir, 'src/components/account');
  const accountNames = readdirSync(accountDir).filter((name) =>
    /\.(?:ts|tsx)$/.test(name)
  );
  for (const required of [
    'GoogleMark.tsx',
    'AccountAvatar.tsx',
    'AccountProfileCard.tsx',
    'StudyDataSummaryCard.tsx',
    'index.ts',
  ]) {
    assert.ok(
      accountNames.includes(required),
      `component sweep must include account/${required}`
    );
  }

  const targets = [
    ...accountNames.map((name) => `src/components/account/${name}`),
    'src/components/shell/SettingsPanel.tsx',
    'src/components/shell/StudioSidebar.tsx',
    'src/components/shell/MobileHeader.tsx',
    'src/components/shell/MoreSheet.tsx',
    'src/components/Layout.tsx',
    'src/pages/BookSelectionPage.tsx',
  ];

  const forbidden = [
    'animate-pulse',
    'transition-all',
    'scale(0)',
    'scale-0',
    'text-[8px]',
    'text-[9px]',
    'text-[10px]',
  ];

  for (const rel of targets) {
    const source = read(rel);
    for (const pattern of forbidden) {
      assert.ok(
        !source.includes(pattern),
        `${rel} must not contain forbidden legacy utility ${JSON.stringify(pattern)}`
      );
    }
  }
});
