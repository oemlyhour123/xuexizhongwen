# Zhongwen Studio · 中文书房 (Books 1–5) — Vercel + Supabase + Vercel Blob Setup

**Production app:** `https://xuexizhongwen-gilt.vercel.app`

Zhongwen Studio works out of the box in **Guest Local-First Mode** (offline PWA + IndexedDB + Web Speech fallback) with no cloud setup. Follow the steps below only if you want optional Google / Email account sign-in and multi-device sync of your study data, plus optional pre-rendered neural Mandarin audio. All steps are free-tier friendly.

---

## Public Legal Pages & Google Auth Platform URLs

The static, crawlable legal pages live at `/privacy` and `/terms` (`public/privacy.html` and `public/terms.html`, generated from [`src/content/legal.ts`](../src/content/legal.ts) with `npm run generate:legal`). They are linked from the book chooser, dashboard footer, and Settings panel, and are excluded from the PWA navigation fallback.

Use these exact values in **Google Cloud Console → Google Auth Platform**:

| Google Auth Platform field | Value |
|---|---|
| Application home page | `https://xuexizhongwen-gilt.vercel.app` |
| Application privacy policy link | `https://xuexizhongwen-gilt.vercel.app/privacy` |
| Application terms of service link | `https://xuexizhongwen-gilt.vercel.app/terms` |
| Authorized domain (Branding) | `xuexizhongwen-gilt.vercel.app` |
| Authorized JavaScript origins (Clients) | `https://xuexizhongwen-gilt.vercel.app` (plus `http://localhost:5173` for local dev only) |
| Authorized redirect URI (Clients) | `https://<project-ref>.supabase.co/auth/v1/callback` — copy the **Callback URL** from Supabase → Authentication → Sign In / Providers → Google |

`vercel.app` is on the Public Suffix List, so `xuexizhongwen-gilt.vercel.app` is a top private domain that Google accepts as an authorized domain. Do **not** add `https://xuexizhongwen-gilt.vercel.app/auth/callback` as the Google redirect URI — Supabase handles the Google handshake and then redirects to that app route. When the app is in External / Testing mode, add each Google account that should be able to sign in under **Audience → Test users**, or publish the app.

If you edit the policy or terms text, update `src/content/legal.ts` and run `npm run generate:legal` (the test suite fails if `public/privacy.html` or `public/terms.html` is out of sync).

---

## Step 1: Run SQL Migrations in Supabase (Exact Order)

Create a project in [Supabase](https://supabase.com/), open **SQL Editor → New Query**, and run each migration **in full and in this exact order**:

1. [`supabase/migrations/001_init_sync.sql`](../supabase/migrations/001_init_sync.sql) — creates the 7 sync tables (`study_records`, `prereq_status`, `review_logs`, `zaoju_entries`, `quiz_attempts`, `item_flags`, `user_settings`) and enables Row-Level Security with owner-only policies (`auth.uid() = user_id` for both `using` and `with check`).
2. [`supabase/migrations/002_safe_incremental_sync.sql`](../supabase/migrations/002_safe_incremental_sync.sql) — adds `updated_at` on `zaoju_entries`, deterministic pagination indexes, and the `preserve_newer_updated_at()` last-write-wins trigger guards so a stale client cannot overwrite newer server rows.
3. [`supabase/migrations/003_google_account_sync_hardening.sql`](../supabase/migrations/003_google_account_sync_hardening.sql) — hardening pass: pins `search_path` on `preserve_newer_updated_at()`, adds the `idx_zaoju_entries_user_created` index, **revokes all privileges from `anon`**, and grants the least-privilege `select, insert, update` operations on the 7 tables to `authenticated` only.

Do not skip or reorder these migrations. After running all three, every table has RLS enabled, `anon` has no table access, and only signed-in `authenticated` users can read or write rows where `user_id = auth.uid()`.

---

## Step 2: Create a Google Cloud OAuth 2.0 Client

1. Open [Google Cloud Console](https://console.cloud.google.com/) → create or select a project.
2. Go to **Google Auth Platform**:
   - **Branding:** set the app name, support email, and developer contact email.
   - **Audience:** choose **External**. While the app is in **Testing** mode, add every Google account that should be able to sign in under **Test users** (or publish the app for public use).
   - **Data Access:** keep only the basic scopes `openid`, `email`, and `profile`. Zhongwen Studio does not request Drive, Classroom, or any other Google API scope.
3. Go to **Clients → Create client**:
   - **Application type:** `Web application`.
   - **Authorized JavaScript origins:**
     - `https://xuexizhongwen-gilt.vercel.app`
     - `http://localhost:5173` (local development only)
   - **Authorized redirect URI** — copy the **Callback URL** directly from the Supabase Dashboard (**Authentication → Sign In / Providers → Google**, or the provider's callback URL shown there). It has the form:
     - `https://<project-ref>.supabase.co/auth/v1/callback`
     
     Use that Supabase callback URL here — **not** the Vercel `/auth/callback` URL. Supabase completes the Google OAuth handshake and then redirects back to the app's `/auth/callback` route.
4. Save the client and copy the **Client ID** and **Client Secret** — they go into the Supabase Dashboard in Step 3, never into Vercel `VITE_*` variables.

---

## Step 3: Configure Supabase Authentication & Redirect URLs

1. **Enable Google provider:** **Authentication → Sign In / Providers → Google** → enable it, paste the **Client ID** and **Client Secret** from Step 2, and save.
2. **Enable Email / Magic Link:** **Authentication → Sign In / Providers → Email** → enable Email (Magic Link / OTP). Users can sign in with a one-time email link even without a Google account.
3. **Enable Manual Linking:** turn on **Allow manual linking** in Authentication settings (**Authentication → Sign In / Providers** or **Authentication → Settings**, depending on your Dashboard version). This lets an existing Email user link their Google identity from inside the app without creating a new auth user — so their study UID and synced data stay intact.
4. **URL Configuration** (**Authentication → URL Configuration**):
   - **Site URL:** `https://xuexizhongwen-gilt.vercel.app`
   - **Redirect URLs** (add both exactly — no wildcards needed):
     - `https://xuexizhongwen-gilt.vercel.app/auth/callback`
     - `http://localhost:5173/auth/callback`

### PKCE flow notes

The app uses Supabase Auth's **PKCE** flow (`flowType: 'pkce'`) and always redirects to the fixed same-origin route `${window.location.origin}/auth/callback`, which is the single owner of the `detectSessionInUrl` code exchange. Because the PKCE code verifier is stored in the browser that started the sign-in, the redirect back to `/auth/callback` must happen in that **same browser**. Both redirect URLs above must be allow-listed in Supabase, and `/auth/callback` must never be cached by a CDN (the app's `vercel.json`/headers handle this). The app stores a short-lived, same-origin validated return route in `sessionStorage` so users land back where they started after sign-in.

### Magic Link email template notes

If you customize the Magic Link email template under **Authentication → Email Templates**, keep `{{ .ConfirmationURL }}` intact. It carries the PKCE callback redirect to the allow-listed `/auth/callback` URL. Do not replace it with a bare link to the Site URL root or another domain, or the code exchange will fail. If you use a custom domain for email links, add that redirect URL to the allow-list as well. Magic Link codes are single-use and expire; opening the link in a different browser than the one that requested it will fail the PKCE verifier check (the app shows a friendly error and lets the user retry).

---

## Step 4: Set Vercel Environment Variables & Redeploy

In **Vercel → Project → Settings → Environment Variables** (and optionally in a local `.env.local` file — see [`.env.example`](../.env.example)), add:

| Variable | Where to find it | Notes |
|---|---|---|
| `VITE_SUPABASE_URL` | Supabase **Project Settings → API → Project URL** | Required to enable account sign-in and cloud sync |
| `VITE_SUPABASE_ANON_KEY` | Supabase **Project Settings → API → anon / publishable key** | Browser-safe public key; protected by RLS |
| `VITE_AUDIO_BASE_URL` | Output of `npm run upload:audio` (Step 5) | Optional; pre-rendered neural audio CDN base URL |
| `AZURE_SPEECH_KEY` | Azure Portal → Speech resource → Keys | Optional server-side; enables Azure Speech for `/api/tts` and `npm run generate:audio` |
| `AZURE_SPEECH_REGION` | Azure Portal → Speech resource → Region | Optional server-side; required with `AZURE_SPEECH_KEY` |

Then trigger a **Redeploy** in Vercel so Vite bundles the `VITE_*` values into the client build.

> **iOS/iPadOS silent-mode audio:** Safari runs Web Speech (`speechSynthesis`) on a system audio session that the hardware Ring/Silent switch mutes, even when the page sets `navigator.audioSession.type = 'playback'`. On iPhone/iPad, the app therefore plays real MP3 media through `HTMLAudioElement`: first via the same-origin serverless function `/api/tts?text=…&voice=female|male` (chunks ≤ 180 characters, cached immutably by the CDN and PWA), then via bundled `/mandarin/{codePoint}.mp3` character clips if synthesis is unavailable, and only uses Web Speech as a last resort. `/api/tts` uses Azure Speech when `AZURE_SPEECH_KEY` + `AZURE_SPEECH_REGION` are set on the Vercel project; otherwise it uses the `msedge-tts` dependency at runtime (no extra credentials). Other browsers keep their existing clip/Web Speech behavior. The endpoint rejects unknown/duplicate query parameters and stale cache versions, but it is intentionally unauthenticated (the browser audio element sends no credentials). If you connect a paid Azure Speech key, consider adding a Vercel Firewall rate-limit rule for `/api/tts` to cap synthesis spend.

> **Security warning:** Vite inlines every `VITE_*` variable into the public browser bundle. **Never** put `GOOGLE_CLIENT_SECRET`, the Supabase `service_role` key, `BLOB_READ_WRITE_TOKEN`, `AZURE_SPEECH_KEY`, or any other secret in a `VITE_*` variable. The Google Client Secret belongs only in the Supabase Dashboard; service-role and storage/TTS secrets belong only in server-side or local CLI environments.

---

## Neural Audio on Vercel Blob (Optional)

Book 5 ships 266 sentences (`532` MP3s + `532` timing JSONs for female + male voices). Hosting them on Vercel Blob keeps Git clean and gives 1-year edge caching.

1. In your Vercel project, open **Storage → Create → Blob Store** (free tier includes 1 GB).
2. Copy the store's **Read/Write Token** (`BLOB_READ_WRITE_TOKEN`) into `.env.local` only — never commit it and never prefix it with `VITE_`.
3. Generate the neural MP3s and word-boundary manifests:
   - **Option A — Official Azure Speech free tier** (500k neural characters/month free): set `AZURE_SPEECH_KEY` and `AZURE_SPEECH_REGION` in `.env.local`.
   - **Option B — Free `msedge-tts`:** already installed as a runtime dependency for `/api/tts`; the generator uses it when Azure keys are absent.
   - Run `npm run generate:audio`.
4. Upload `public/audio/` to Vercel Blob:

   ```bash
   npm run upload:audio
   ```

   The script prints the exact `VITE_AUDIO_BASE_URL` (for example `https://<store-id>.public.blob.vercel-storage.com/audio`). Add it to Vercel Environment Variables and redeploy. Without it, the app serves `/audio` if present or falls back to browser `zh-CN` Web Speech.

---

## Privacy Boundary — What Syncs vs. What Stays on Device

**Synced to your private, RLS-isolated Supabase account (7 tables):**

- FSRS study cards — recognition and writing FSRS cards (`study_records`)
- Prerequisite character status (`prereq_status`)
- Review activity logs (`review_logs`)
- 造句 / sentence-writing entries, including deleted tombstones (`zaoju_entries`)
- Quiz attempts (`quiz_attempts`)
- Flagged quiz items (`item_flags`)
- Non-secret app settings (`user_settings`)

Each row is keyed to your auth user and protected by `auth.uid() = user_id` Row-Level Security; `authenticated` has least-privilege access and `anon` has none.

**Stays strictly device-local (never uploaded):**

- Publisher textbook PDFs and other copyrighted source material
- Microphone / shadowing recordings (`shadowingClips`)
- Secret or credential-bearing settings: `aiApiKey`, `aiEndpoint`, `syncPassword`, `syncEndpoint`, `syncUsername` — stripped from synced `user_settings` and backups
- Your owner-scoped `activeBook` / navigation preference in this release (bookmarking is local per device and is not synced)

Guest mode never contacts Supabase at all.
