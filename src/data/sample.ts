// Clearly-fake sample data so every page works before anything is imported.
// It is only loaded when the user chooses "Load sample data" (or in dev), never mixed with real imports silently.
import type { Play, Playlist, Track, Source } from '../types';

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const GENRES = ['hip hop', 'rap', 'indie', 'electronic', 'r&b', 'pop', 'jazz', 'lo-fi', 'rock', 'soul'];
const ARTISTS = Array.from({ length: 12 }, (_, i) => `Sample Artist ${String.fromCharCode(65 + i)}`);

export function makeSampleLibrary(): { tracks: Track[]; playlists: Playlist[]; plays: Play[] } {
  const r = rng(42);
  const tracks: Track[] = [];
  for (let i = 0; i < 72; i++) {
    const artistIdx = Math.floor(r() * ARTISTS.length);
    const g1 = GENRES[artistIdx % GENRES.length];
    const g2 = GENRES[(artistIdx + 3) % GENRES.length];
    const sources: Source[] = r() < 0.7 ? ['spotify'] : r() < 0.5 ? ['local'] : ['youtube'];
    if (sources[0] === 'spotify' && r() < 0.15) sources.push('local');
    const id = `sample-${i + 1}`;
    tracks.push({
      id,
      title: `Sample Song ${String(i + 1).padStart(2, '0')}`,
      artist: ARTISTS[artistIdx],
      album: `Sample Album ${String.fromCharCode(65 + artistIdx)}${1 + (i % 3)}`,
      durationMs: Math.round((150 + r() * 120) * 1000),
      sources,
      spotifyUri: sources.includes('spotify') ? `spotify:track:sample${i + 1}` : undefined,
      genres: [g1, g2],
      features: {
        tempo: Math.round(70 + r() * 90),
        energy: Math.round(r() * 100) / 100,
        valence: Math.round(r() * 100) / 100,
        danceability: Math.round(r() * 100) / 100,
      },
      explicit: r() < 0.2,
      hue: Math.floor(r() * 360),
      addedAt: new Date(Date.now() - Math.floor(r() * 300) * 86400000).toISOString(),
    });
  }

  const now = new Date().toISOString();
  const pick = (n: number, offset: number) => tracks.filter((_, i) => (i + offset) % n === 0).map((t) => t.id);
  const playlists: Playlist[] = [
    { id: 'liked', name: 'Liked Songs', trackIds: pick(4, 0), pinned: true, createdAt: now, updatedAt: now, origin: 'drift', hue: 220 },
    { id: 'pl-1', name: 'Sample Playlist: Late Nights', trackIds: pick(5, 1), pinned: true, createdAt: now, updatedAt: now, origin: 'spotify', hue: 260 },
    { id: 'pl-2', name: 'Sample Playlist: Gym', trackIds: pick(6, 2), pinned: true, createdAt: now, updatedAt: now, origin: 'spotify', hue: 15 },
    { id: 'pl-3', name: 'Sample Playlist: Focus', trackIds: pick(7, 3), createdAt: now, updatedAt: now, origin: 'drift', hue: 180 },
    { id: 'pl-4', name: 'Sample Playlist: Throwbacks', trackIds: pick(8, 4), createdAt: now, updatedAt: now, origin: 'spotify', hue: 40 },
  ];

  // Listening history: weighted towards a few favourite tracks, evenings, recent months.
  const plays: Play[] = [];
  const weights = tracks.map((_, i) => 1 / (1 + (i % 17)));
  const total = weights.reduce((a, b) => a + b, 0);
  const pickTrack = () => {
    let x = r() * total;
    for (let i = 0; i < tracks.length; i++) {
      x -= weights[i];
      if (x <= 0) return tracks[i];
    }
    return tracks[0];
  };
  for (let i = 0; i < 2400; i++) {
    const t = pickTrack();
    const daysAgo = Math.floor(Math.pow(r(), 1.6) * 420);
    const hour = Math.floor((r() < 0.6 ? 17 + r() * 7 : r() * 24)) % 24;
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - daysAgo);
    d.setUTCHours(hour, Math.floor(r() * 60), Math.floor(r() * 60), 0);
    const skipped = r() < 0.18;
    const ms = skipped ? Math.round(r() * 25000) : Math.round(t.durationMs * (0.8 + r() * 0.2));
    plays.push({
      ts: d.toISOString(),
      ms_played: ms,
      master_metadata_track_name: t.title,
      master_metadata_album_artist_name: t.artist,
      master_metadata_album_album_name: t.album,
      spotify_track_uri: t.spotifyUri ?? null,
      reason_start: r() < 0.7 ? 'trackdone' : 'clickrow',
      reason_end: skipped ? 'fwdbtn' : 'trackdone',
      shuffle: r() < 0.4,
      skipped,
      source: t.sources[0],
      trackId: t.id,
    });
  }
  plays.sort((a, b) => a.ts.localeCompare(b.ts));
  return { tracks, playlists, plays };
}
