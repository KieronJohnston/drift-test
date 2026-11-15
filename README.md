# Drift

A music player with **Smart Flow** (Up next keeps following the song you're playing) and **listening stats**, built from the Drift wireframes.

## Run it

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # production build in dist/
```

First visit shows the welcome flow. Choose **Start fresh** (nothing required), **Import Spotify stats**, or **Explore with sample data** to see every page filled in.

## What works today

| Area | Status |
|---|---|
| Home, Search, Library, Stats, Similar Songs, Import & Connect, Settings, full-screen player, Welcome | Built and wired together |
| Smart Flow | Working: ranks songs by tempo/energy/mood, genre, artist, your habits, and songs you add to playlists (`src/lib/smartflow.ts`) |
| Spotify history import | Working: reads the Spotify data export (.zip or .json, extended or account-data format) on your device; nothing is uploaded |
| Stats | Working: totals, top artists/tracks/albums with trends, genre mix, day × hour heatmap, habits |
| Local music | Working: folder picker (Chrome/Edge) or file picker (Firefox/Safari), reads tags, plays the files, estimates tempo and energy |
| Playlists | Create, edit, reorder, pin, delete; adding a song steers Smart Flow and puts it in Up next |
| Themes | 7 accent colours + light mode |
| Spotify / YouTube playback | **Preview mode**: the player timer runs so everything else behaves normally; real playback needs a Spotify developer app / YouTube setup |
| Spotify, Last.fm, ListenBrainz login | Not built yet (needs developer keys) |
| Lyrics | Placeholder until a licensed lyrics provider is chosen |

## Project layout

```
src/
  layout/AppShell.tsx   sidebar, Now Playing panel, player bar
  pages/                one file per screen
  store/useDrift.ts     app state (saved in IndexedDB)
  player/engine.ts      playback (local files + preview mode)
  lib/smartflow.ts      Smart Flow ranking
  lib/stats.ts          stats calculations
  lib/spotifyImport.ts  Spotify export parser
  lib/localImport.ts    local music import
  lib/analyse.ts        tempo / energy estimation
  data/sample.ts        clearly-labelled sample data
```
