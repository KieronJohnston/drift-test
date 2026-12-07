# Drift

**Live site: [drift-wind.netlify.app](https://drift-wind.netlify.app)**

A personal music player with **Smart Flow** and **listening stats**. Smart Flow is an Up next that keeps following the song you're playing, and adding songs to a playlist steers it. The stats are in the style of stats.fm.

Drift plays songs from Spotify (Premium), your own music files, or YouTube. It keeps a full history of what you listen to, and comes with several animated designs (Gale, Cirrus, Vortex and the original Classic look).

## Run it locally

To use Drift, just open the live site. To work on the code, you need [Node.js](https://nodejs.org) (LTS version).

```bash
npm install
npm run dev      # opens at http://127.0.0.1:5173
npm run build    # production build in dist/
npm run lint     # code checks
```

Open Drift at **http://127.0.0.1:5173**, not `localhost`. Spotify only accepts that address for sign-in.

On the first visit you get the welcome screen. You can start fresh, import your Spotify stats, or explore with sample data. Next you pick a design, then you can take a short guided tour of the app. Sample data is added alongside your own library and can be removed at any time from Stats or Import & Connect.

### Keys (`.env.local`)

Copy `.env.example` to `.env.local` and fill in the values you want. `.env.local` is never committed.

| Setting | What it's for | Needed? |
|---|---|---|
| `VITE_SPOTIFY_CLIENT_ID` | Spotify sign-in and playback. Create an app at developer.spotify.com and add the redirect URI `http://127.0.0.1:5173/callback` | For Spotify |
| `VITE_LASTFM_API_KEY` | Genre tags for songs (last.fm/api) | Recommended |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Drift accounts and sync between devices. See [docs/ACCOUNTS.md](docs/ACCOUNTS.md) | Optional |
| `VITE_YOUTUBE_API_KEY` | Automatic YouTube matching. Without it, you can paste a YouTube link for a song | Optional |

Only use the public **Client ID** and the **publishable/anon** key. Never put the Spotify Client Secret or the Supabase service-role key in Drift.

## Deploy to Netlify

Drift is live at **https://drift-wind.netlify.app**, deployed from the `main` branch. The repo includes `netlify.toml` (build command, publish folder, and a note telling Netlify's secrets scan that the four `VITE_` keys are public) and `public/_redirects` (so refreshing any page works).

1. In Netlify, import the GitHub repo and deploy the **main** branch.
2. Under **Project configuration → Environment variables**, add the same keys as `.env.local`, then trigger a new deploy (keys are built into the site).
3. Add `https://drift-wind.netlify.app/callback` as a Redirect URI in the Spotify developer dashboard (keep the 127.0.0.1 one for local use).
4. In Supabase → Authentication → URL Configuration, set the Site URL to your Netlify address and add `https://drift-wind.netlify.app/account` to the Redirect URLs.

Pushing to `main` redeploys the site automatically.

## Features

| Area | What it does |
|---|---|
| **Designs** | Classic (flat, with accent colours), Gale and Gale · Flow (slanted menus and wind-streak page transitions), Cirrus (glass panels over a 3D cloudscape) and Vortex (a music-reactive particle whirlwind). Pick one on first run or in Settings → Appearance |
| **Home** | Greeting, your go-to playlists (pinned and most played), jump into a playlist, recently played, and Smart Flow moods suggested for the time of day |
| **Smart Flow** | Picks what plays next using tempo, energy, mood (valence), loudness, genre, artist and your listening habits. Songs you add to a playlist steer it (`src/lib/smartflow.ts`) |
| **Search** | Full Spotify catalogue search with paging, recent searches, your top artists and genres, and more than 25 mood shortcuts |
| **Artist and album pages** | An artist's songs and albums, and album track lists, all playable |
| **Similar Songs** | Pick a starting song and get a list of similar ones to play or add to playlists |
| **Library** | Playlists (create, edit, reorder, pin, delete), artists, albums, songs, local files |
| **Your Stats** | Minutes, streams, top artists, tracks and albums with trends and See all, genre mix, day × hour heatmap, habits, recently played. Choose 4 weeks, 6 months or lifetime, and all history or Drift only |
| **Playback** | Spotify Web Playback SDK (Premium), local files, or a YouTube player as a fallback. You can set the order Drift tries them in. Crossfade, volume normalising (quiet, normal, loud), shuffle, repeat, and keyboard media keys |
| **Lyrics** | Synced lyrics from LRCLIB in the Now Playing panel and full screen |
| **Import & Connect** | Spotify data export (.zip or .json) read on your device, Spotify playlists and liked songs, local music folders |
| **Accounts** | Optional Drift account (email and password) that syncs your library, playlists, settings and history between devices |
| **Settings** | Profile, connected accounts with live status, appearance (design picker, 7 accent colours, light and dark), playback, Smart Flow options, data tools, a guide for testers |
| **Guided tour** | An optional walkthrough of the main features for new users, offered after the welcome screen |

### How plays are counted

- A song counts as a play once you've listened for 30 seconds. You can change this under Settings, then Stats. Stats update while the song is still playing.
- Replays (Previous, Repeat one, or pressing Play again) each count as a new play.
- History is saved in the browser (IndexedDB). It's safe with several Drift tabs open and is merged when it syncs to your account.
- Each browser keeps its own copy, unless you're signed in to a Drift account.

## Limits to know about

- **Spotify playback needs Premium** and a normal browser such as Chrome or Edge. VS Code's built-in browser can't play Spotify.
- **Spotify app in development mode:** up to 5 people can use Spotify in Drift (on the live site too), and their Spotify accounts must be added in the developer dashboard. Everything else works for anyone. Spotify has also removed audio features, recommendations and related artists for new apps, so Drift uses ReccoBeats (tempo, energy, mood) and Last.fm (genres) instead.
- **Lyrics** come from LRCLIB, a free community service. It's fine for personal use but unlicensed, so turn lyrics off or use a licensed provider before making Drift public.
- **Animated designs** use WebGL (three.js). They need a reasonably modern computer; Classic is the lightest option.

## Project layout

```
src/
  layout/AppShell.tsx      sidebar, Now Playing panel, player bar, tab icon
  pages/                   one file per screen (Home, Search, Library, Stats, Similar, Import, Settings, Account, Artist, Album, NowPlaying, Welcome)
  components/              shared UI (covers, sliders, dialogs and toasts, logo, icons, design step, tour)
  designs/                 the animated designs (gale, cirrus, vortex, wind), page and screen transitions, design registry
  store/useDrift.ts        app state, play recording, saving to IndexedDB
  player/                  playback engine, Spotify SDK, YouTube player, volume curve
  lib/smartflow.ts         Smart Flow ranking
  lib/stats.ts             stats calculations
  lib/plays.ts             listening-history helpers (de-duplicating and merging)
  lib/enrich.ts            ReccoBeats and Last.fm song details
  lib/lyrics.ts            LRCLIB lyrics
  lib/spotify/             Spotify sign-in (PKCE), API calls, library sync
  lib/account/             Supabase accounts and sync
  lib/spotifyImport.ts     Spotify export parser
  lib/localImport.ts       local music import (tags, artwork, analysis)
  data/sample.ts           clearly labelled sample data
supabase/schema.sql        database tables and security rules for accounts
docs/ACCOUNTS.md           setting up accounts
netlify.toml               Netlify build settings
public/_redirects          single-page-app routing for Netlify
```

Built with Vite, React 19, TypeScript, zustand and three.js.
