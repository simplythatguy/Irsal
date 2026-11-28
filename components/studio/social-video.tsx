'use client';
import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type CSSProperties,
} from 'react';
import { Maximize2, Minimize2, Pause, Play } from 'lucide-react';
import { toast } from '@/lib/notifications';

/** Keep the original video mounted through playback and browser fullscreen. */
export function SocialVideo({
  controls: _controls,
  className,
  onPlay,
  onPause,
  onEnded,
  onLoadedMetadata,
  ...props
}: ComponentProps<'video'>) {
  const player = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [ratio, setRatio] = useState(16 / 9);
  const [fullscreen, setFullscreen] = useState(false);
  const [viewportFullscreen, setViewportFullscreen] = useState(false);
  useEffect(() => {
    const changed = () =>
      setFullscreen(document.fullscreenElement === player.current);
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);
  useEffect(() => {
    if (!viewportFullscreen) return;
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setViewportFullscreen(false);
    };
    document.addEventListener('keydown', keydown);
    return () => document.removeEventListener('keydown', keydown);
  }, [viewportFullscreen]);
  async function togglePlay() {
    const node = video.current;
    if (!node) return;
    if (!node.paused) node.pause();
    else {
      try {
        if (node.ended) node.currentTime = 0;
        await node.play();
      } catch {
        toast.error('This video could not play. Try downloading the original.');
      }
    }
  }
  async function toggleFullscreen() {
    try {
      if (viewportFullscreen) setViewportFullscreen(false);
      else if (document.fullscreenElement === player.current)
        await document.exitFullscreen();
      else if (player.current?.requestFullscreen)
        await player.current.requestFullscreen();
      else {
        // Browsers without element fullscreen retain our controls in a
        // full-viewport player, using the same video and playback position.
        setViewportFullscreen(true);
      }
    } catch {
      toast.error('Fullscreen could not open. Try again.');
    }
  }
  return (
    <div
      ref={player}
      className="social-video-player"
      style={{ '--video-ratio': ratio } as CSSProperties}
      data-fullscreen={viewportFullscreen || undefined}
    >
      {/* Original user media may already contain captions; no transcript was supplied. */}
      {/* oxlint-disable-next-line jsx-a11y/media-has-caption */}
      <video
        {...props}
        className={className}
        ref={video}
        controls={false}
        playsInline
        onLoadedMetadata={(event) => {
          const node = event.currentTarget;
          if (node.videoWidth && node.videoHeight)
            setRatio(node.videoWidth / node.videoHeight);
          onLoadedMetadata?.(event);
        }}
        onPlay={(event) => {
          setPlaying(true);
          onPlay?.(event);
        }}
        onPause={(event) => {
          setPlaying(false);
          onPause?.(event);
        }}
        onEnded={(event) => {
          setPlaying(false);
          onEnded?.(event);
        }}
      />
      <div className="social-video-controls">
        <button
          type="button"
          aria-label={playing ? 'Pause video' : 'Play video'}
          onClick={() => void togglePlay()}
        >
          {playing ? <Pause size={17} /> : <Play size={17} />}
        </button>
        <button
          type="button"
          aria-label={
            fullscreen || viewportFullscreen
              ? 'Minimize video'
              : 'Fullscreen video'
          }
          onClick={() => void toggleFullscreen()}
        >
          {fullscreen || viewportFullscreen ? (
            <Minimize2 size={19} />
          ) : (
            <Maximize2 size={19} />
          )}
        </button>
      </div>
    </div>
  );
}
