import { Link, useLocation } from 'react-router-dom';
import { EmptyState } from '../components/ui';

/** Shown for any address Drift doesn't have a page for. */
export function NotFound() {
  const loc = useLocation();
  return (
    <div className="page">
      <EmptyState
        title="Page not found"
        body={`There's no page at ${loc.pathname}. It may have moved, or the link is mistyped.`}
        action={<Link to="/" className="pill primary">Go to Home</Link>}
      />
    </div>
  );
}
