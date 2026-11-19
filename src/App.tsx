import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { AppShell, useThemeSync } from './layout/AppShell';
import { DialogHost } from './components/Dialog';
import { YouTubePanel } from './components/YouTubePanel';
import { NotFound } from './pages/NotFound';
const HomePage = lazy(() => import('./pages/Home'));
const SearchPage = lazy(() => import('./pages/Search'));
const LibraryPage = lazy(() => import('./pages/Library'));
const StatsPage = lazy(() => import('./pages/Stats'));
const SimilarPage = lazy(() => import('./pages/Similar'));
const ImportPage = lazy(() => import('./pages/Import'));
const SettingsPage = lazy(() => import('./pages/Settings'));
const NowPlayingPage = lazy(() => import('./pages/NowPlaying'));
const WelcomePage = lazy(() => import('./pages/Welcome'));
const SpotifyCallbackPage = lazy(() => import('./pages/SpotifyCallback'));
const AccountPage = lazy(() => import('./pages/Account'));
const ArtistPage = lazy(() => import('./pages/Artist'));
const AlbumPage = lazy(() => import('./pages/Album'));

export default function App() {
  useThemeSync();
  return (
    <BrowserRouter>
      <Suspense fallback={<div className="page muted">Loading…</div>}>
      <Routes>
        <Route path="/welcome" element={<WelcomePage />} />
        <Route path="/callback" element={<SpotifyCallbackPage />} />
        <Route path="/now-playing" element={<NowPlayingPage />} />
        <Route element={<AppShell />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="/library" element={<LibraryPage />} />
          <Route path="/stats" element={<StatsPage />} />
          <Route path="/similar" element={<SimilarPage />} />
          <Route path="/import" element={<ImportPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/account" element={<AccountPage />} />
          <Route path="/artist" element={<ArtistPage />} />
          <Route path="/artist/:id" element={<ArtistPage />} />
          <Route path="/album/:id" element={<AlbumPage />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
      </Suspense>
      {/* Lives outside the page frame so YouTube playback carries on in full screen and on every page. */}
      <YouTubePanel />
      <DialogHost />
    </BrowserRouter>
  );
}
