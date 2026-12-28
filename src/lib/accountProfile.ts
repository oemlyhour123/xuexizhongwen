import { resolveCanonicalRoute } from './router.ts';

export type AccountProvider = 'google' | 'email';

export interface AccountUserLike {
  id: string;
  email?: string | null;
  user_metadata?: Record<string, unknown> | null;
  app_metadata?: Record<string, unknown> | null;
  identities?: Array<{
    id?: string;
    identity_id?: string;
    provider?: string;
    identity_data?: Record<string, unknown> | null;
  }> | null;
}

export interface AccountProfile {
  userId: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  initials: string;
  providers: AccountProvider[];
  hasGoogle: boolean;
  hasEmail: boolean;
  canLinkGoogle: boolean;
  canUnlinkGoogle: boolean;
  googleIdentityId: string | null;
  identitiesKnown: boolean;
}

export type AuthCallbackStatus =
  | 'none'
  | 'pkce-code'
  | 'error'
  | 'legacy-implicit';

export interface AuthCallbackParseResult {
  status: AuthCallbackStatus;
  isCallbackPath: boolean;
  hasCode: boolean;
  hasAccessTokenFragment: boolean;
  errorCode: string | null;
  errorDescription: string | null;
}

const AUTH_RETURN_PATH_KEY = 'zhongwen_studio_auth_return_v1';
const AUTH_RETURN_TTL_MS = 600_000;
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;
const DANGEROUS_SCHEME_RE = /(?:javascript|data|vbscript):/i;
const HAN_CHAR_RE = /\p{Script=Han}/u;

const AUTH_QUERY_PARAMS = ['code', 'error', 'error_code', 'error_description', 'state'] as const;
const AUTH_HASH_PARAMS = [
  'access_token',
  'refresh_token',
  'error',
  'error_code',
  'error_description',
  'expires_in',
  'provider_token',
  'provider_refresh_token',
  'token_type',
] as const;

let memoryReturnPayload: string | null = null;

function toAccountProvider(raw: unknown): AccountProvider | null {
  if (typeof raw !== 'string') return null;
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'google') return 'google';
  if (normalized === 'email') return 'email';
  return null;
}

function readTrimmedString(source: Record<string, unknown> | null | undefined, key: string): string {
  if (!source) return '';
  const value = source[key];
  return typeof value === 'string' ? value.trim() : '';
}

function pickFirstInitialChar(segment: string): string {
  for (const ch of segment) {
    if (/[\p{L}\p{N}]/u.test(ch)) {
      return ch.toUpperCase();
    }
  }
  return '';
}

function getDefaultSessionStorage(): Storage | null {
  try {
    if (typeof globalThis !== 'undefined' && 'sessionStorage' in globalThis) {
      return globalThis.sessionStorage ?? null;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Strictly validates an avatar URL against HTTPS Googleusercontent hosts only.
 */
export function validateAvatarUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  if (CONTROL_CHAR_RE.test(raw)) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;

  const hostname = parsed.hostname.toLowerCase();
  if (
    !hostname ||
    hostname.startsWith('.') ||
    hostname.includes('..') ||
    !(hostname === 'googleusercontent.com' || hostname.endsWith('.googleusercontent.com'))
  ) {
    return null;
  }

  return parsed.toString();
}

/**
 * Extracts 1-2 crisp uppercase characters (or a single CJK char) with a safe 'Z' fallback.
 */
export function extractInitials(displayName: string, email: string): string {
  const cleanName = typeof displayName === 'string' ? displayName.trim() : '';
  if (cleanName) {
    const firstChar = Array.from(cleanName)[0] ?? '';
    if (HAN_CHAR_RE.test(firstChar)) {
      return firstChar;
    }
    const parts = cleanName.split(/[\s._-]+/).filter(Boolean);
    if (parts.length >= 2) {
      const first = pickFirstInitialChar(parts[0]);
      const last = pickFirstInitialChar(parts[parts.length - 1]);
      if (first && last) return `${first}${last}`;
      if (first) return first;
      if (last) return last;
    } else if (parts.length === 1) {
      const single = pickFirstInitialChar(parts[0]);
      if (single) return single;
    }
  }

  const cleanEmail = typeof email === 'string' ? email.trim() : '';
  const localPart = cleanEmail.split('@')[0]?.trim() ?? '';
  if (localPart) {
    const firstChar = Array.from(localPart)[0] ?? '';
    if (HAN_CHAR_RE.test(firstChar)) {
      return firstChar;
    }
    const parts = localPart.split(/[\s._+-]+/).filter(Boolean);
    if (parts.length >= 2) {
      const first = pickFirstInitialChar(parts[0]);
      const last = pickFirstInitialChar(parts[parts.length - 1]);
      if (first && last) return `${first}${last}`;
      if (first) return first;
      if (last) return last;
    } else if (parts.length === 1) {
      const single = pickFirstInitialChar(parts[0]);
      if (single) return single;
    }
  }

  return 'Z';
}

/**
 * Normalizes a Supabase-like user object and optional explicit identities list
 * into a safe, UI-ready AccountProfile with conservative unlink gating.
 */
export function normalizeAccountProfile(
  user: AccountUserLike,
  explicitIdentities?: AccountUserLike['identities']
): AccountProfile {
  const identitiesKnown = Array.isArray(explicitIdentities) || Array.isArray(user.identities);
  const identities = Array.isArray(explicitIdentities)
    ? explicitIdentities
    : Array.isArray(user.identities)
      ? user.identities
      : [];

  let hasGoogle = false;
  let hasEmail = false;
  let googleIdentity: NonNullable<AccountUserLike['identities']>[number] | null = null;
  let googleIdentityId: string | null = null;

  for (const identity of identities) {
    const rawProvider = typeof identity?.provider === 'string' ? identity.provider.trim().toLowerCase() : '';
    const mapped = toAccountProvider(rawProvider);
    if (mapped === 'google') hasGoogle = true;
    if (mapped === 'email') hasEmail = true;
    if (rawProvider === 'google') {
      if (!googleIdentity) {
        googleIdentity = identity;
      }
      const candidateId =
        (typeof identity?.id === 'string' && identity.id.trim()) ||
        (typeof identity?.identity_id === 'string' && identity.identity_id.trim()) ||
        '';
      if (candidateId && !googleIdentityId) {
        googleIdentity = identity;
        googleIdentityId = candidateId;
      }
    }
  }

  if (!identitiesKnown) {
    const appMeta = user.app_metadata;
    if (Array.isArray(appMeta?.providers)) {
      for (const raw of appMeta.providers) {
        const mapped = toAccountProvider(raw);
        if (mapped === 'google') hasGoogle = true;
        if (mapped === 'email') hasEmail = true;
      }
    }
    const singleProvider = toAccountProvider(appMeta?.provider);
    if (singleProvider === 'google') hasGoogle = true;
    if (singleProvider === 'email') hasEmail = true;
  }

  const providers: AccountProvider[] = [];
  if (hasGoogle) providers.push('google');
  if (hasEmail) providers.push('email');

  const email = typeof user.email === 'string' ? user.email.trim() : '';

  const hasUsableEmailFallback = identities.some((item) => {
    const p = typeof item?.provider === 'string' ? item.provider.trim().toLowerCase() : '';
    if (p !== 'email') return false;
    const identityEmail = readTrimmedString(item?.identity_data, 'email');
    return Boolean(email || identityEmail);
  });

  const canLinkGoogle = !hasGoogle;
  const canUnlinkGoogle =
    identitiesKnown && hasGoogle && Boolean(googleIdentityId) && hasUsableEmailFallback;

  const userMeta = user.user_metadata;
  const googleData = googleIdentity?.identity_data;

  const displayName =
    readTrimmedString(userMeta, 'full_name') ||
    readTrimmedString(userMeta, 'name') ||
    readTrimmedString(googleData, 'full_name') ||
    readTrimmedString(googleData, 'name') ||
    (email.split('@')[0]?.trim() || '') ||
    'Learner';

  const avatarUrl =
    validateAvatarUrl(userMeta?.avatar_url) ??
    validateAvatarUrl(userMeta?.picture) ??
    validateAvatarUrl(googleData?.avatar_url) ??
    validateAvatarUrl(googleData?.picture) ??
    null;

  return {
    userId: user.id,
    email,
    displayName,
    avatarUrl,
    initials: extractInitials(displayName, email),
    providers,
    hasGoogle,
    hasEmail,
    canLinkGoogle,
    canUnlinkGoogle,
    googleIdentityId,
    identitiesKnown,
  };
}

/**
 * Validates and canonicalizes a same-origin app return path for post-OAuth navigation.
 */
export function validateSafeReturnPath(rawPath: unknown): string | null {
  if (typeof rawPath !== 'string') return null;
  if (CONTROL_CHAR_RE.test(rawPath)) return null;
  const trimmed = rawPath.trim();
  if (!trimmed) return null;
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return null;
  if (trimmed.includes('\\')) return null;
  if (DANGEROUS_SCHEME_RE.test(trimmed)) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed, 'https://zhongwen-return.invalid');
  } catch {
    return null;
  }

  if (parsed.origin !== 'https://zhongwen-return.invalid') return null;
  if (!parsed.pathname.startsWith('/') || parsed.pathname.startsWith('//')) return null;
  if (parsed.pathname.includes('\\') || CONTROL_CHAR_RE.test(parsed.pathname)) return null;

  const normalizedPathname = parsed.pathname.replace(/\/+$/, '') || '/';
  const lowerPathname = normalizedPathname.toLowerCase();
  if (lowerPathname === '/auth/callback' || lowerPathname.startsWith('/auth/callback/')) {
    return null;
  }

  const resolved = resolveCanonicalRoute(parsed.pathname, parsed.search);
  if (resolved.invalidRoute) return null;

  return resolved.isEntryRoot ? '/' : resolved.canonicalPath;
}

/**
 * Persists a validated return path with a 10-minute TTL and optional owner scope.
 */
export function saveAuthReturnPath(
  rawPath: string,
  ownerScope?: string,
  storage?: Pick<Storage, 'setItem'> | null
): string | null {
  const safePath = validateSafeReturnPath(rawPath);
  if (!safePath) return null;

  const normalizedOwner =
    typeof ownerScope === 'string' && ownerScope.trim() ? ownerScope.trim() : undefined;

  const serialized = JSON.stringify({
    path: safePath,
    ...(normalizedOwner ? { ownerScope: normalizedOwner } : {}),
    savedAt: Date.now(),
  });

  const targetStorage = storage === undefined ? getDefaultSessionStorage() : storage;
  if (targetStorage) {
    try {
      targetStorage.setItem(AUTH_RETURN_PATH_KEY, serialized);
      if (storage === undefined) {
        memoryReturnPayload = null;
      }
      return safePath;
    } catch {
      memoryReturnPayload = serialized;
      return safePath;
    }
  }

  memoryReturnPayload = serialized;
  return safePath;
}

/**
 * Reads, validates, enforces TTL & owner scope, and clears the saved post-auth return path.
 */
export function consumeAuthReturnPath(
  ownerScope?: string,
  storage?: Pick<Storage, 'getItem' | 'removeItem'> | null
): string | null {
  const explicitStorage = storage !== undefined && storage !== null;
  const targetStorage = storage === undefined ? getDefaultSessionStorage() : storage;

  let raw: string | null = null;
  let usedMemoryFallback = false;

  if (targetStorage) {
    try {
      raw = targetStorage.getItem(AUTH_RETURN_PATH_KEY);
      targetStorage.removeItem(AUTH_RETURN_PATH_KEY);
    } catch {
      if (!explicitStorage) {
        raw = memoryReturnPayload;
        memoryReturnPayload = null;
        usedMemoryFallback = true;
      } else {
        return null;
      }
    }
  }

  if (raw === null && !explicitStorage && !usedMemoryFallback && memoryReturnPayload !== null) {
    raw = memoryReturnPayload;
    memoryReturnPayload = null;
  }

  if (!raw) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  if (typeof record.path !== 'string' || typeof record.savedAt !== 'number' || !Number.isFinite(record.savedAt)) {
    return null;
  }

  const ageMs = Date.now() - record.savedAt;
  if (ageMs < 0 || ageMs > AUTH_RETURN_TTL_MS) return null;

  const recordedOwner =
    typeof record.ownerScope === 'string' && record.ownerScope.trim()
      ? record.ownerScope.trim()
      : undefined;
  const currentOwner =
    typeof ownerScope === 'string' && ownerScope.trim()
      ? ownerScope.trim()
      : undefined;

  if (recordedOwner && currentOwner && recordedOwner !== 'guest' && recordedOwner !== currentOwner) {
    return null;
  }

  return validateSafeReturnPath(record.path);
}

/**
 * Inspects a URL location for PKCE code, OAuth error, or legacy implicit-flow tokens.
 */
export function parseAuthCallbackLocation(
  pathname: string,
  search = '',
  hash = ''
): AuthCallbackParseResult {
  const normalizedPath = (pathname || '/').replace(/\/+$/, '') || '/';
  const isCallbackPath = normalizedPath === '/auth/callback';

  const queryParams = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const hashBody = hash.startsWith('#') ? hash.slice(1) : hash;
  const hashParams = new URLSearchParams(hashBody);

  const hasCode = Boolean(queryParams.get('code')?.trim());
  const errorCode =
    queryParams.get('error')?.trim() ||
    queryParams.get('error_code')?.trim() ||
    hashParams.get('error')?.trim() ||
    hashParams.get('error_code')?.trim() ||
    null;
  const errorDescription =
    queryParams.get('error_description')?.trim() ||
    hashParams.get('error_description')?.trim() ||
    null;
  const hasAccessTokenFragment =
    hashParams.has('access_token') || hashParams.has('refresh_token');

  let status: AuthCallbackStatus = 'none';
  if (errorCode || errorDescription) {
    status = 'error';
  } else if (hasCode) {
    status = 'pkce-code';
  } else if (hasAccessTokenFragment) {
    status = 'legacy-implicit';
  }

  return {
    status,
    isCallbackPath,
    hasCode,
    hasAccessTokenFragment,
    errorCode,
    errorDescription,
  };
}

/**
 * Strips OAuth query parameters and token fragments while preserving unrelated app params.
 */
export function stripAuthCallbackParams(urlLike: {
  pathname: string;
  search: string;
  hash: string;
}): string {
  const rawPathname = urlLike.pathname || '/';
  const normalizedPath = rawPathname.replace(/\/+$/, '') || '/';
  const cleanPathname = normalizedPath === '/auth/callback' ? '/' : rawPathname;

  const queryParams = new URLSearchParams(
    urlLike.search.startsWith('?') ? urlLike.search.slice(1) : urlLike.search
  );
  for (const key of AUTH_QUERY_PARAMS) {
    queryParams.delete(key);
  }
  const qs = queryParams.toString();

  const rawHash = urlLike.hash || '';
  const hashBody = rawHash.startsWith('#') ? rawHash.slice(1) : rawHash;
  const hashParams = new URLSearchParams(hashBody);
  const hasAuthFragment = AUTH_HASH_PARAMS.some((key) => hashParams.has(key));
  const cleanHash = hasAuthFragment ? '' : rawHash;

  return `${cleanPathname}${qs ? `?${qs}` : ''}${cleanHash}`;
}

function extractErrorText(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    const parts: string[] = [];
    for (const key of ['code', 'error_code', 'error', 'error_description', 'message']) {
      const value = obj[key];
      if (typeof value === 'string' && value.trim()) {
        parts.push(value.trim());
      }
    }
    return parts.join(' ');
  }
  return '';
}

export type AuthErrorContext = 'sign-in' | 'sign-out' | 'link' | 'unlink' | 'magic-link';

const AUTH_ERROR_FALLBACKS: Record<AuthErrorContext, string> = {
  'sign-in':
    'Could not complete sign-in right now. Your local study data is safe — please try again.',
  'sign-out':
    'Could not sign out right now. Your local study data is safe — please try again.',
  link:
    'Could not link your Google account right now. Your local study data is safe — please try again.',
  unlink:
    'Could not disconnect your Google account right now. Your local study data is safe — please try again.',
  'magic-link':
    'Could not send the sign-in link right now. Your local study data is safe — please try again.',
};

const EXPLICIT_SAFE_AUTH_MESSAGES = new Set<string>([
  'Supabase environment variables are not configured.',
  'Enter a valid email address.',
  'Sign in before linking a Google account.',
  'Sign in before managing linked sign-in methods.',
  'Could not verify your linked sign-in methods right now. Please try again.',
  'No Google account is linked to this profile.',
  'Add another sign-in method before disconnecting Google so you cannot lock yourself out.',
  'Could not locate your Google sign-in method to disconnect.',
  'Sign-in was canceled. Your local study data is safe.',
  'That sign-in link or code expired. Please try signing in again.',
  'This sign-in started in another tab or expired. Please start Google sign-in again here.',
  'Sign-in redirect is not configured for this address yet. You can keep studying locally for now.',
  'Too many sign-in attempts right now. Please wait a minute and try again.',
  'Linking Google to an existing account is currently turned off in the server settings.',
  'That Google account is already linked to another Zhongwen Studio account.',
  'Could not reach the sign-in service. Check your connection and try again.',
  ...Object.values(AUTH_ERROR_FALLBACKS),
]);

function extractDirectErrorMessage(raw: unknown): string {
  if (typeof raw === 'string') return raw.trim();
  if (raw && typeof raw === 'object') {
    const message = (raw as Record<string, unknown>).message;
    if (typeof message === 'string') return message.trim();
  }
  return '';
}

/**
 * Maps common OAuth / Supabase errors to calm, non-technical learner-facing messages.
 * Preserves explicit safe guard/validation messages verbatim.
 */
export function formatFriendlyAuthError(
  raw: unknown,
  context: AuthErrorContext = 'sign-in'
): string {
  const fallback = AUTH_ERROR_FALLBACKS[context] ?? AUTH_ERROR_FALLBACKS['sign-in'];
  const directMessage = extractDirectErrorMessage(raw);
  if (directMessage && EXPLICIT_SAFE_AUTH_MESSAGES.has(directMessage)) {
    return directMessage;
  }

  const text = extractErrorText(raw).toLowerCase();
  if (!text) {
    return fallback;
  }

  if (text.includes('access_denied') || text.includes('cancel')) {
    return 'Sign-in was canceled. Your local study data is safe.';
  }

  if (
    (text.includes('expired') && text.includes('code')) ||
    text.includes('invalid_grant') ||
    text.includes('invalid grant') ||
    text.includes('otp_expired')
  ) {
    return 'That sign-in link or code expired. Please try signing in again.';
  }

  if (
    text.includes('code verifier') ||
    text.includes('code_verifier') ||
    text.includes('pkce')
  ) {
    return 'This sign-in started in another tab or expired. Please start Google sign-in again here.';
  }

  if (
    text.includes('redirect') &&
    (text.includes('invalid') || text.includes('not allowed') || text.includes('mismatch') || text.includes('uri'))
  ) {
    return 'Sign-in redirect is not configured for this address yet. You can keep studying locally for now.';
  }

  if (
    text.includes('rate limit') ||
    text.includes('rate_limit') ||
    text.includes('too many requests') ||
    text.includes('429')
  ) {
    return 'Too many sign-in attempts right now. Please wait a minute and try again.';
  }

  if (text.includes('manual linking')) {
    return 'Linking Google to an existing account is currently turned off in the server settings.';
  }

  if (
    text.includes('already linked') ||
    text.includes('already associated') ||
    (text.includes('identity') && (text.includes('already') || text.includes('conflict')))
  ) {
    return 'That Google account is already linked to another Zhongwen Studio account.';
  }

  if (
    text.includes('network') ||
    text.includes('failed to fetch') ||
    text.includes('load failed') ||
    text.includes('offline') ||
    text.includes('timeout') ||
    text.includes('econnrefused')
  ) {
    return 'Could not reach the sign-in service. Check your connection and try again.';
  }

  return fallback;
}
