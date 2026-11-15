import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { AppShell, useThemeSync } from './layout/AppShell';
import HomePage from './pages/Home';
import SearchPage from './pages/Search';
import LibraryPage from './pages/Library';
import StatsPage from './pages/Stats';
import SimilarPage from './pages/Similar';
import ImportPage from './pages/Import';
import SettingsPage from './pages/Settings';
import NowPlayingPage from './pages/NowPlaying';
import WelcomePage from './pages/Welcome';

export default function App() {
  useThemeSync();
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/welcome" element={<WelcomePage />} />
        <Route path="/now-playing" element={<NowPlayingPage />} />
        <Route element={<AppShell />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="/library" element={<LibraryPage />} />
          <Route path="/stats" element={<StatsPage />} />
          <Route path="/similar" element={<SimilarPage />} />
          <Route path="/import" element={<ImportPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
