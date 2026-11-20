// Floating, always-visible YouTube player for songs that play from YouTube.
// YouTube's terms don't allow hiding the player or playing audio only, so while a YouTube song is
// playing this panel stays on screen (min 200×200); users can only switch between sizes.
import { useEffect, useRef, useState } from 'react';
import { useCurrentTrack, useDrift } from '../store/useDrift';
import { activeSource } from '../player/engine';
import { attachHost, onError, type YTErrorKind } from '../player/youtubePlayer';
import { findVideoId, getCachedVideoId, hasApiKey, setManualVideo, clearMatch } from '../lib/youtube/match';
import { Icon } from './Icon';

type Size = 'normal' | 'large' | 'mini';
const SIZES: Record<Size, { w: number; h: number }> = {
  normal: { w: 320, h: 180 },
  large: { w: 480, h: 270 },
  mini: { w: 200, h: 200 },
};

/** Fired after the user pastes a link, so the engine can (re)load the video. */
export const YT_MANUAL_EVENT = 'drift-yt-manual';

type Status = 'searching' | 'found' | 'none' | 'error';

export function YouTubePanel() {
  const track = useCurrentTrack();
  // Re-evaluate when the user's source settings change.
  useDrift((s) => s.settings.sourceOrder);
  useDrift((s) => s.settings.enabledSources);
  const isYouTube = !!track && activeSource(track) === 'youtube';

  const [size, setSize] = useState<Size>('normal');
  const [status, setStatus] = useState<Status>('searching');
  const [errorKind, setErrorKind] = useState<YTErrorKind | null>(null);
  const [link, setLink] = useState('');
  const [linkError, setLinkError] = useState('');
  const hostRef = useRef<HTMLDivElement>(null);

  // Give the iframe player its host element while the panel is shown.
  useEffect(() => {
    if (!isYouTube) return;
    attachHost(hostRef.current);
    return () => attachHost(null);
  }, [isYouTube]);

  // Work out whether this track has a video.
  useEffect(() => {
    if (!track || !isYouTube) return;
    let cancelled = false;
    setErrorKind(null);
    setLinkError('');
    setLink('');
    const cached = getCachedVideoId(track.id);
    if (track.youtubeId || cached) { setStatus('found'); return; }
    if (cached === null || !hasApiKey()) { setStatus('none'); return; }
    setStatus('searching');
    findVideoId(track).then((id) => { if (!cancelled) setStatus(id ? 'found' : 'none'); });
    return () => { cancelled = true; };
  }, [track, isYouTube]);

  useEffect(() => onError((kind) => { setErrorKind(kind); setStatus('error'); }), []);

  if (!track || !isYouTube) return null;

  const { w, h } = SIZES[size];
  const showVideo = status === 'found';

  const submitLink = (e: React.FormEvent) => {
    e.preventDefault();
    const id = setManualVideo(track.id, link);
    if (!id) { setLinkError("That doesn't look like a YouTube link."); return; }
    setLinkError('');
    setErrorKind(null);
    setStatus('found');
    window.dispatchEvent(new CustomEvent(YT_MANUAL_EVENT, { detail: { trackId: track.id, videoId: id } }));
  };

  const errorText = errorKind === 'embed-disabled'
    ? "This video can't be played outside YouTube."
    : errorKind === 'not-found'
      ? 'That video is no longer available.'
      : "This video couldn't be played.";

  return (
    <section
      aria-label="YouTube player"
      style={{
        position: 'fixed', right: 16, bottom: 76 + 16, zIndex: 50,
        width: w, background: 'var(--bg-raised)', border: '1px solid var(--border)',
        borderRadius: 16, overflow: 'hidden', boxShadow: '0 16px 40px rgba(0,0,0,0.35)',
        transition: 'width 160ms ease',
      }}
    >
      <div className="row" style={{ justifyContent: 'space-between', padding: '6px 6px 6px 12px', gap: 6 }}>
        <span className="truncate" style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)' }}>
          {size === 'mini' ? 'YouTube' : 'Playing from YouTube'}
        </span>
        <div className="row" style={{ gap: 2 }}>
          {size !== 'mini' && (
            <button type="button" className="icon-btn sm" onClick={() => setSize('mini')} aria-label="Make video smaller" title="Smaller">
              <Icon name="shrink" size={14} />
            </button>
          )}
          {size !== 'normal' && (
            <button type="button" className="icon-btn sm" onClick={() => setSize('normal')} aria-label="Normal video size" title="Normal size">
              <Icon name="panel" size={14} />
            </button>
          )}
          {size !== 'large' && (
            <button type="button" className="icon-btn sm" onClick={() => setSize('large')} aria-label="Make video larger" title="Larger">
              <Icon name="expand" size={14} />
            </button>
          )}
        </div>
      </div>

      {/* The iframe host stays mounted (and visible) the whole time this song plays from YouTube. */}
      <div
        ref={hostRef}
        style={{ width: w, height: h, background: '#000', display: showVideo ? 'block' : 'none' }}
      />

      {!showVideo && (
        <div style={{ height: h, minHeight: 180, padding: 14, display: 'flex', flexDirection: 'column', gap: 8, justifyContent: 'center' }}>
          {status === 'searching' ? (
            <div className="muted" style={{ fontSize: 13 }}>Finding this song on YouTube…</div>
          ) : (
            <>
              <div style={{ fontSize: 13, fontWeight: 600 }}>
                {status === 'error' ? errorText : "Couldn't find this song on YouTube"}
              </div>
              <form onSubmit={submitLink} autoComplete="off" className="row" style={{ gap: 6 }}>
                <label className="sr-only" htmlFor="yt-link">YouTube link</label>
                <input
                  id="yt-link" className="input" autoComplete="off" autoCorrect="off" spellCheck={false} value={link} onChange={(e) => setLink(e.target.value)}
                  placeholder="Paste a YouTube link" style={{ minHeight: 36, fontSize: 12, padding: '0 12px' }}
                />
                <button type="submit" className="pill sm primary">Use</button>
              </form>
              {linkError && <div style={{ fontSize: 11, color: 'var(--danger)' }}>{linkError}</div>}
              {status === 'error' && (
                <button type="button" className="link" style={{ background: 'none', border: 'none', padding: 0, textAlign: 'left', cursor: 'pointer', fontSize: 11 }}
                  onClick={() => { clearMatch(track.id); setStatus(hasApiKey() ? 'searching' : 'none'); setErrorKind(null); if (hasApiKey()) findVideoId(track).then((id) => setStatus(id ? 'found' : 'none')); }}>
                  Search again
                </button>
              )}
              {!hasApiKey() && size !== 'mini' && (
                <div className="faint" style={{ fontSize: 11, lineHeight: 1.5 }}>
                  Tip: add <code>VITE_YOUTUBE_API_KEY</code> to <code>.env.local</code> and Drift will find songs automatically.
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
