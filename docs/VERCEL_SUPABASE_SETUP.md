# Vercel + Supabase + Vercel Blob Setup Guide (Phase 3A)

Your Vercel app works out of the box in **Guest Local-Only Mode** (offline PWA + IndexedDB + Web Speech fallback). Follow these 3 optional steps whenever you want multi-device FSRS/quiz sync and pre-rendered neural Mandarin audio across iOS and desktop.

---

## Step 1: Supabase Free-Tier Cloud Sync (Optional)

1. Create a free project in [Supabase](https://supabase.com/).
2. Open **SQL Editor → New Query** and run [supabase/migrations/001_init_sync.sql](../supabase/migrations/001_init_sync.sql) in full. This creates the 7 tables (`study_records`, `prereq_status`, `review_logs`, `zaoju_entries`, `quiz_attempts`, `item_flags`, `user_settings`) with strict `auth.uid() = user_id` Row-Level Security.
3. In **Authentication → URL Configuration**:
   - Set **Site URL** to your Vercel domain (e.g. `https://xuexizhongwen.vercel.app`).
   - Add Redirect URLs for `https://xuexizhongwen.vercel.app/**` (and `http://localhost:5173/**` if testing locally).
   - Enable Email OTP / Magic Link and/or Google OAuth under **Authentication → Sign In / Providers**.
4. In **Project Settings → API**, copy **Project URL** and **anon public key** into Vercel Environment Variables:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`

---

## Step 2: Neural MP3s + Word-Boundary Manifests on Vercel Blob (Optional)

Book 5 has 266 sentences (`532` MP3s + `532` timing JSONs for female + male voices). Storing them on Vercel Blob keeps Git clean and gives 1-year edge caching.

1. In your Vercel Project (`test11-27a1/xuexizhongwen`), open **Storage → Create → Blob Store** (Free tier includes 1 GB).
2. Copy the store's **Read/Write Token** (`BLOB_READ_WRITE_TOKEN`) into a local `.env.local` file (never commit it and never prefix it with `VITE_`).
3. Generate Book 5 neural MP3s & word-boundary manifests:
   - Option A (Official Azure Free Tier — 500k neural chars/mo free): set `AZURE_SPEECH_KEY` and `AZURE_SPEECH_REGION` in `.env.local`.
   - Option B (Free `msedge-tts`): `npm install -D msedge-tts`
   - Run `npm run generate:audio`
4. Upload `public/audio/` to Vercel Blob:
   ```bash
   npm run upload:audio
   ```
   The script prints the exact `VITE_AUDIO_BASE_URL` (e.g. `https://<store-id>.public.blob.vercel-storage.com/audio`).

---

## Step 3: Add Env Vars & Redeploy on Vercel

In **Vercel → Project Settings → Environment Variables**, add whichever features you enabled:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`
- `VITE_AUDIO_BASE_URL`

Then trigger **Redeploy** in Vercel so Vite bundles the `VITE_*` variables into the client app.
