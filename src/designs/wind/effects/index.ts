import type { WindEffect } from '../types';
import home from './home';
import search from './search';
import library from './library';
import stats from './stats';
import similar from './similar';
import nowplaying from './nowplaying';
import other from './other';

/** Which wind effect a route uses. */
export function effectFor(route: string): WindEffect {
  if (route === '/') return home;
  if (route.startsWith('/search')) return search;
  if (route.startsWith('/library')) return library;
  if (route.startsWith('/stats')) return stats;
  if (route.startsWith('/similar')) return similar;
  if (route.startsWith('/now-playing')) return nowplaying;
  return other;
}
