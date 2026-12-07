# Setting up Drift accounts (Supabase)

Accounts let Drift save your playlists, listening history, library and settings online, so they follow you to any device. It's free and takes about 10 minutes. Until you do this, Drift keeps working on this device only.

## 1. Create a Supabase project
1. Go to **supabase.com** and sign up (signing in with GitHub is easiest).
2. Click **New project**.
3. Name it `drift`, choose a strong **database password** (save it somewhere; you won't need it in Drift), and pick the region closest to you (e.g. *West EU (London)*).
4. Click **Create new project** and wait a minute or two while it sets up.

## 2. Create the tables
1. In your project, open **SQL Editor** in the left sidebar → **New query**.
2. Open `supabase/schema.sql` from the Drift folder in VS Code, copy everything, paste it into the editor and click **Run**.
3. You should see "Success. No rows returned". This creates two tables (`drift_state`, `drift_plays`) with security rules so each person can only see their own data.

## 3. Copy your keys into `.env.local`
1. Go to **Project Settings** (gear icon) → **API** (or **Data API**).
2. Copy the **Project URL** and the **anon public** key. (Never use the `service_role` key in Drift.)
3. Add two lines to `.env.local` in the Drift folder:
   ```
   VITE_SUPABASE_URL=https://your-project-id.supabase.co
   VITE_SUPABASE_ANON_KEY=your-anon-public-key
   ```
   The anon key is designed to be used in the browser; the security rules from step 2 protect the data. `.env.local` is ignored by Git, so it won't be uploaded.

## 4. Auth settings
1. Go to **Authentication** → **URL Configuration**.
2. Set **Site URL** to `https://drift-wind.netlify.app` (the live site).
3. Under **Redirect URLs**, add `https://drift-wind.netlify.app/account` and, for running Drift on your computer, `http://127.0.0.1:5173/account`.

**Optional, for testing:** in **Authentication** → **Providers** → **Email**, turn off **Confirm email** so new accounts can sign in straight away without clicking a link. Turn it back on before inviting other people.

## 5. Try it
1. Restart the dev server (`Ctrl+C`, then `npm run dev`).
2. Open https://drift-wind.netlify.app/account (or http://127.0.0.1:5173/account locally), choose **Create account**, and sign up.
3. If this device already has music data, Drift asks whether to save it to your account or replace it with the account's data.

## What's saved, and what isn't
- **Saved:** playlists, listening history and stats, your library, settings.
- **Not saved:** your Spotify connection (connect it again on each device) and local music files (they stay on the device they were added on).

Later option: signing in with Spotify could be added as a Supabase login provider.
