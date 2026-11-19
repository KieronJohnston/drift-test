// Gale overlay: decorative only. A giant outlined, slanted page word and a few angular wind slashes.
const NAMES: Record<string, string> = {
  '/': 'Home', '/search': 'Search', '/library': 'Library', '/stats': 'Stats', '/similar': 'Similar',
  '/import': 'Connect', '/settings': 'Config', '/account': 'Account', '/now-playing': 'Now Playing',
  '/artist': 'Artist', '/welcome': 'Drift',
};

export default function GaleOverlay({ route }: { route: string }) {
  const key = Object.keys(NAMES).find((k) => k !== '/' && route.startsWith(k)) ?? (route === '/' ? '/' : '');
  const word = key ? NAMES[key] : 'Drift';
  return (
    <div className="gale-overlay">
      <div className="gale-word" key={word}>{word}</div>
      <div className="gale-drift">DRIFT</div>
      <div className="gale-slash s1" />
      <div className="gale-slash s2" />
      <div className="gale-slash s3" />
    </div>
  );
}
