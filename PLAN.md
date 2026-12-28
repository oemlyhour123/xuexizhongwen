# Zhongwen Studio — Google Account Linking & Synced Study Data Plan (Neon)

**Repository:** `D:\01_PERSONNEL\01_GITHUB\03_PROJECTS\zhongwen5-studio` (`main`, baseline `f7970c9`)
**Stage 1 Audit Input:** `[Stage 1: Google Account \& Study Data Audit (Astra 6.3 High)](t3-thread://v2/b1bc7d02-24c0-4725-9d6b-20a3eb904511/thread:delegated-task:command%3Amcp%3A1451f9d7-d79a-4066-9de8-2ff175f9dffc%3Adelegate-task%3Azw-google-stage1-astra-review)`
**Decision:** Extend the existing optional Supabase Auth + 7-table RLS Postgres sync (`001_init_sync.sql`, `002_safe_incremental_sync.sql`, plus additive `003_google_account_sync_hardening.sql`). Keep Guest Local-First mode intact, publisher PDFs / mic recordings / secrets / credential-bearing endpoints strictly device-local, and owner-scoped `activeBook` local and honestly labeled in this release.

---

## 1. Security & Integrity Findings Addressed

| ID | Priority | Finding | Remediation |
|---|---|---|---|
| **P0.1** | P0 | `App.tsx` / `getLocalLearnerSummary()` miss review-log-only data, item flags, tombstones, and non-seed enrollments during account adoption | Expand `getLocalLearnerSummary()` with `itemFlags`, `totalZaojuEntries`, `nonSeedStudyRecords`, and `hasTransferableData`. Immediately suspend sync on UID change, use monotonic `authActivationGenRef`, and require explicit adoption whenever another owner has transferable data. |
| **P0.2** | P0 | Discard clears local tables before verifying cloud retrieval, and leaves prior settings/timestamps | Add `pullCloudSnapshotForUser(userId, opts)` and atomic `replaceLocalAccountSnapshotFromCloud(userId, remote, opts)` (single Dexie `'rw'` transaction clearing 6 learner tables, applying validated rows + merged device-local-secret settings, setting owner, deleting `preRestoreSnapshot`). Keep local data untouched on pull failure! |
| **P0.3** | P0 | `backupFormat.ts` leaves `aiEndpoint`, `syncEndpoint`, `syncUsername` transferable while preserving local secrets | Blank and preserve all 5 credential/endpoint fields (`aiApiKey`, `aiEndpoint`, `syncPassword`, `syncEndpoint`, `syncUsername`) in `sanitizeSettingsForBackup` and `mergeImportedSettings`. |
| **P1.1** | P1 | `syncCoordinator.ts` shares `inFlight` across generations and retains stale `lastSyncedAt` / `dirtyCount` on sign-out | Track `inFlightGen`; reset `lastSyncedAt`, `dirtyCount`, `dirtyVersion`, `syncedVersion`, `lastError` on UID change/sign-out; run new generation independently when switching A→B mid-flight; re-check `isCurrentSession()` in `applyMergedSyncSnapshot` after async reads. |
| **P1.2** | P1 | Implicit OAuth default, origin-only redirect, no `/auth/callback` route or error recovery | Set `flowType: 'pkce'`, fixed `${window.location.origin}/auth/callback`, single SDK code-exchange owner (`detectSessionInUrl: true`), validated `sessionStorage` return route (10m TTL, same-origin canonical routes only), error/legacy fragment handling, and URL cleanup via `history.replaceState`. |
| **P1.3** | P1 | No profile normalization, `linkIdentity`/`unlinkIdentity`, or awaited local-scope sign-out | Add `accountProfile.ts` (strict HTTPS Googleusercontent avatar allowlist, `canLinkGoogle`/`canUnlinkGoogle` safety), `getSupabaseAccountProfile()`, `linkGoogleAccount()`, `unlinkGoogleAccount()`, and awaited `signOut({ scope: 'local' })` surfacing errors without prematurely clearing UI. |
| **P1.4** | P1 | Remote JSON cast without runtime checks, fixed 1,000-row pagination assumption, missing UI refresh on partial push | Validate pulled remote records safely, step `fetchAllPaginated` by `page.length` until `0`, guard every upsert chunk with `checkSession()`, and invoke `onLocalMerged` after local commit. |
| **P2** | P2 | `preserve_newer_updated_at()` lacks pinned `search_path`, `zaoju_entries` index mismatch, explicit grants missing | Additive `supabase/migrations/003_google_account_sync_hardening.sql`: pin `set search_path = ''`, add `idx_zaoju_entries_user_created`, `revoke all ... from anon`, `grant select, insert, update ... to authenticated`. |
| **P3** | P3 | Global `preRestoreSnapshot` across accounts, `recordStudyLocation` dirty tracking, raw auth errors | Clear `preRestoreSnapshot` on owner switch/reset, mark sync dirty on `recordStudyLocation`, map auth errors through `formatFriendlyAuthError`. |

---

## 2. Frozen TypeScript Contracts

### 2.1 `src/lib/accountProfile.ts` (Helium `G-H1`)
```ts
export type AccountProvider = 'google' | 'email';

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
```
Exports: `validateAvatarUrl`, `extractInitials`, `normalizeAccountProfile`, `validateSafeReturnPath`, `saveAuthReturnPath`, `consumeAuthReturnPath`, `parseAuthCallbackLocation`, `stripAuthCallbackParams`, `formatFriendlyAuthError`.

### 2.2 `src/lib/studyDataSummary.ts` (DeepSeek `G-M1`)
```ts
export interface StudyDataSummary {
  currentBookLabel: string;
  currentLessonLabel: string;
  hasChosenBook: boolean;
  fsrsEnrolledCount: number;
  quarantinedCount: number;
  recognitionMasteredCount: number;
  writingMasteredCount: number;
  prereqsCheckedCount: number;
  prereqsKnownCount: number;
  quizAttemptsCount: number;
  activeZaojuCount: number;
  activityLogCount: number;
}
```
Export: `computeStudyDataSummary(...)`.

---

## 3. Workstream Split & Waves (Zero File Overlap Within Each Wave)

| Wave | Owner | ID | Exact Files |
|---|---|---|---|
| **1** | Helium (`high`) | `G-H1` | Create `src/lib/accountProfile.ts`, modify `src/lib/backupFormat.ts`, create `supabase/migrations/003_google_account_sync_hardening.sql` |
| **1** | DeepSeek (`t3:default`) | `G-M1` | Create `src/lib/studyDataSummary.ts`, `src/components/account/GoogleMark.tsx`, `src/components/account/AccountAvatar.tsx`, modify `docs/VERCEL_SUPABASE_SETUP.md` |
| **2** | Helium (`high`) | `G-H2` | Modify `src/lib/syncCoordinator.ts`, `src/lib/db.ts` (schema v4 untouched), `src/lib/supabaseSync.ts`, `src/lib/router.ts` |
| **2** | DeepSeek (`t3:default`) | `G-M2` | Create `src/components/account/AccountProfileCard.tsx`, `src/components/account/StudyDataSummaryCard.tsx`, `src/components/account/index.ts` |
| **3A** | DeepSeek (`t3:default`) | `G-M3` | Modify `src/components/shell/SettingsPanel.tsx`, `StudioSidebar.tsx`, `MobileHeader.tsx`, `MoreSheet.tsx`, `src/components/Layout.tsx`, `src/pages/BookSelectionPage.tsx` (all new props optional) |
| **3B** | Helium (`high`) | `G-H3` | Modify `src/App.tsx` (+ verify `QuizPage.tsx` flag mutation calls `onRefreshData`) |
| **4** | Helium (`high`) | `G-H4` | Create `tests/google-account-sync.test.mjs` |
| **4** | DeepSeek (`t3:default`) | `G-M4` | Create `tests/account-ui.test.mjs` |
| **4C** | Coordinator | Gate | Register both suites in `package.json`; run `verify`, `test`, `build`, `audit --omit=dev` |
| **5** | Astra 6.3 (`high`) | Review | Full security/diff audit + live mocked Playwright Chrome verification across 5 viewports (`320×568`, `390×844`, `926×428`, `768×1024`, `1440×900`) × Paper & Ink |

---

## 4. Protected Invariants & Guardrails
- Keep `src/components/ConfirmAction.tsx`, `src/lib/fsrs.ts`, `src/lib/backupCrypto.ts`, `src/lib/examPolicy.ts`, `src/lib/quizSession.ts`, `src/components/StrokeQuizCanvas.tsx`, `src/lib/originalReading.ts`, `src/components/OriginalReading.tsx`, `001_init_sync.sql`, `002_safe_incremental_sync.sql`, and authored curriculum/quiz banks untouched.
- Keep Dexie schema v4 versions/tables/migrations untouched.
- Keep `tests/neon-persistence.test.mjs` (6/6), `tests/redesign-ui.test.mjs` (10/10), and `tests/book-navigation.integration.test.mjs` (10/10) green.
- Never expose `GOOGLE_CLIENT_SECRET` or Supabase `service_role` in `VITE_*` variables.
- Never render unvalidated avatar URLs, never cache `/auth/callback` responses, never commit or push until Astra's Stage 5 final review passes and the user approves.
