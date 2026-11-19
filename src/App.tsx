import { lazy, useEffect } from 'react';
import { BrowserRouter, Route } from 'react-router-dom';
import { AppShell, useThemeSync } from './layout/AppShell';
import { DialogHost } from './components/Dialog';
import { YouTubePanel } from './components/YouTubePanel';
import { NotFound } from './pages/NotFound';
import { DesignHost, useDesign } from './designs/DesignHost';
import { designById } from './designs/registry';
import { ScreenTransition } from './designs/ScreenTransition';
const loadHomePage = () => import('./pages/Home');
const HomePage = lazy(loadHomePage);
const loadSearchPage = () => import('./pages/Search');
const SearchPage = lazy(loadSearchPage);
const loadLibraryPage = () => import('./pages/Library');
const LibraryPage = lazy(loadLibraryPage);
const loadStatsPage = () => import('./pages/Stats');
const StatsPage = lazy(loadStatsPage);
const loadSimilarPage = () => import('./pages/Similar');
const SimilarPage = lazy(loadSimilarPage);
const loadImportPage = () => import('./pages/Import');
const ImportPage = lazy(loadImportPage);
const loadSettingsPage = () => import('./pages/Settings');
const SettingsPage = lazy(loadSettingsPage);
const loadNowPlayingPage = () => import('./pages/NowPlaying');
const NowPlayingPage = lazy(loadNowPlayingPage);
const loadWelcomePage = () => import('./pages/Welcome');
const WelcomePage = lazy(loadWelcomePage);
const loadSpotifyCallbackPage = () => import('./pages/SpotifyCallback');
const SpotifyCallbackPage = lazy(loadSpotifyCallbackPage);
const loadAccountPage = () => import('./pages/Account');
const AccountPage = lazy(loadAccountPage);
const loadArtistPage = () => import('./pages/Artist');
const ArtistPage = lazy(loadArtistPage);
const loadAlbumPage = () => import('./pages/Album');
const AlbumPage = lazy(loadAlbumPage);

/** Every lazy page module, so they can be fetched in the background once the app has painted. */
const PAGE_LOADERS = [loadHomePage, loadSearchPage, loadLibraryPage, loadStatsPage, loadSimilarPage, loadImportPage, loadSettingsPage, loadNowPlayingPage, loadWelcomePage, loadSpotifyCallbackPage, loadAccountPage, loadArtistPage, loadAlbumPage];

/** After first paint, quietly fetch the active design and every page chunk so later page swaps never wait on the network. */
function usePrefetch() {
  useEffect(() => {
    let cancelled = false;
    const run = () => {
      if (cancelled) return;
      void designById(useDesign.getState().id).load?.().catch(() => { /* DesignHost reports load errors */ });
      // One chunk per idle slot keeps parsing off the critical path.
      const queue = [...PAGE_LOADERS];
      const next = () => {
        const load = queue.shift();
        if (!load || cancelled) return;
        load().catch(() => { /* retried on navigation */ }).finally(() => schedule(next));
      };
      next();
    };
    const schedule = (fn: () => void) => {
      if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(fn, { timeout: 2000 });
      else window.setTimeout(fn, 50);
    };
    // Wait for the first paint, then for an idle moment.
    const t = window.setTimeout(() => schedule(run), 300);
    return () => { cancelled = true; window.clearTimeout(t); };
  }, []);
}

export default function App() {
  useThemeSync();
  usePrefetch();
  return (
    <BrowserRouter>
      {/* Animates switches between the app frame and full screen (Gale wind, fades elsewhere); renders <Routes> per layer. */}
      <ScreenTransition>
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
      </ScreenTransition>
      {/* Lives outside the page frame so YouTube playback carries on in full screen and on every page. */}
      <YouTubePanel />
      <DialogHost />
      <DesignHost />
    </BrowserRouter>
  );
}
