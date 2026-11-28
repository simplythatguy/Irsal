'use client';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Check,
  LoaderCircle,
  Maximize2,
  MessageCirclePlus,
  SquareDashedMousePointer,
} from 'lucide-react';
import { dimensions, type DesignCanvas } from '@/lib/document';
import type { GenerationPreview } from '@/lib/generation-stream';
import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { EditableTitle } from './editable-title';
import { PosterFullscreen, type FullscreenPoster } from './poster-fullscreen';
import { posterImageSource } from '@/lib/image-design';
import { useReadCache } from './read-cache';
import { Poster, PosterImageRecovery } from './poster';
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from '@/components/ui/popover';

type Props = {
  designId: string;
  canvases: DesignCanvas[];
  activeId: string;
  annotationTool: 'comment' | 'lasso' | 'pan';
  onAnnotationTool: (tool: 'comment' | 'lasso' | 'pan') => void;
  work?: {
    canvasId: string;
    progress: string;
    image?: GenerationPreview;
    ready: boolean;
  };
  reduceMotion: boolean;
  onActivate: (id: string) => void;
  onRename: (id: string, name: string) => void;
  renderPoster: (canvas: DesignCanvas, interactive: boolean) => ReactNode;
  actions: ReactNode;
};

/** A sequential exit/enter keeps exactly one poster in the scene, even during motion. */
export function CenteredCanvas(props: Props) {
  const cache = useReadCache();
  const currentId = props.canvases.some((item) => item.id === props.activeId)
    ? props.activeId
    : props.canvases[0]?.id;
  const [shownId, setShownId] = useState(currentId);
  const [turn, setTurn] = useState(0);
  const frame = useRef<HTMLDivElement>(null);
  const scene = useRef<HTMLDivElement>(null);
  const fullscreenRoot = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState<FullscreenPoster | null>(null);
  const [chooserOpen, setChooserOpen] = useState(false);
  const closeFullscreen = useCallback(() => setFullscreen(null), []);
  const [available, setAvailable] = useState({ width: 600, height: 600 });
  const entering = useRef(0);
  const displayed =
    props.canvases.find((item) => item.id === shownId) ??
    props.canvases.find((item) => item.id === currentId) ??
    props.canvases[0];
  const selectedIndex = Math.max(
    0,
    props.canvases.findIndex((item) => item.id === currentId),
  );
  const shownIndex = Math.max(
    0,
    props.canvases.findIndex((item) => item.id === displayed?.id),
  );
  const target = props.canvases.find((item) => item.id === currentId);
  const targetImage = target
    ? posterImageSource(target.document, target.format)
    : undefined;
  const reduced = props.reduceMotion;

  useLayoutEffect(() => {
    const node = scene.current;
    if (!node) return;
    const bounds = node.getBoundingClientRect();
    setAvailable({ width: bounds.width, height: bounds.height });
    const observer = new ResizeObserver(([entry]) => {
      setAvailable({
        width: entry.contentRect.width,
        height: entry.contentRect.height,
      });
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (currentId === shownId) return;
    const node = frame.current;
    let live = true;
    let animation: Animation | undefined;
    const direction = selectedIndex >= shownIndex ? 1 : -1;
    void (async () => {
      if (targetImage) await cache.images.prefetch(targetImage);
      if (!live) return;
      if (
        !node ||
        reduced ||
        matchMedia('(prefers-reduced-motion: reduce)').matches
      ) {
        setShownId(currentId);
        return;
      }
      node.getAnimations().forEach((current) => current.cancel());
      animation = node.animate(
        [
          { opacity: 1, transform: 'translate3d(0,0,0) rotate(0deg) scale(1)' },
          {
            opacity: 0,
            transform: `translate3d(${-direction * 36}px,20px,0) rotate(${-direction * 5}deg) scale(.96)`,
          },
        ],
        { duration: 130, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' },
      );
      await animation.finished;
      if (!live) return;
      entering.current = direction;
      setShownId(currentId);
      setTurn((value) => value + 1);
    })().catch(() => {});
    return () => {
      live = false;
      animation?.cancel();
    };
  }, [
    cache,
    currentId,
    shownId,
    selectedIndex,
    shownIndex,
    targetImage,
    reduced,
  ]);
  useLayoutEffect(() => {
    const direction = entering.current;
    const node = frame.current;
    if (!direction || !node) return;
    entering.current = 0;
    const animation = node.animate(
      [
        {
          opacity: 0,
          transform: `translate3d(${direction * 36}px,20px,0) rotate(${direction * 5}deg) scale(.96)`,
        },
        { opacity: 1, transform: 'translate3d(0,0,0) rotate(0deg) scale(1)' },
      ],
      { duration: 170, easing: 'cubic-bezier(.16,1,.3,1)' },
    );
    return () => animation.cancel();
  }, [turn]);
  if (!displayed) return null;
  const size = dimensions(displayed.document, displayed.format);
  const ratio = size.width / size.height;
  // On phones the poster takes the whole column between the 20px gutters; wider screens keep room around it.
  const sideRoom = available.width <= 640 ? 40 : 112;
  const width = Math.max(
    44,
    // The tool row and its 24px gap under the poster, plus breathing room, stay out of the poster's height.
    Math.min(available.width - sideRoom, (available.height - 124) * ratio, 900),
  );
  const posterStyle: CSSProperties & { '--event-poster-height': string } = {
    width,
    '--event-poster-height': `${width / ratio}px`,
  };
  const working = props.work?.canvasId === displayed.id && !props.work.ready;
  const hasImage = displayed.document.layers.length > 0;
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  const divisor = gcd(size.width, size.height);
  return (
    <div className="event-canvas board-viewport" data-event={props.designId}>
      <div className="event-canvas-topline">
        <div className="event-poster-title">
          <EditableTitle
            value={displayed.name}
            label="Rename poster"
            maxLength={100}
            onCommit={(name) => props.onRename(displayed.id, name)}
          />
          <span>
            {size.width / divisor}:{size.height / divisor}
          </span>
        </div>
        {props.canvases.length > 1 && (
          <fieldset className="event-canvas-pager" aria-label="Posters">
            <Tooltip>
              <TooltipTrigger
                data-slot="button"
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Previous poster"
                    disabled={selectedIndex === 0}
                    onClick={() =>
                      props.onActivate(props.canvases[selectedIndex - 1].id)
                    }
                  />
                }
              >
                <ChevronLeft size={17} />
              </TooltipTrigger>
              <TooltipContent role="tooltip">Previous poster</TooltipContent>
            </Tooltip>
            <Popover open={chooserOpen} onOpenChange={setChooserOpen}>
              <PopoverTrigger
                render={
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Choose poster, ${shownIndex + 1} of ${props.canvases.length}`}
                  />
                }
              >
                <span aria-live="polite">
                  {shownIndex + 1} / {props.canvases.length}
                </span>
              </PopoverTrigger>
              <PopoverContent
                className="event-poster-chooser"
                align="start"
                collisionPadding={12}
              >
                <PopoverTitle>Posters</PopoverTitle>
                <div className="event-poster-choices">
                  {props.canvases.map((canvas, index) => {
                    const bounds = dimensions(canvas.document, canvas.format);
                    return (
                      <Button
                        key={canvas.id}
                        variant="ghost"
                        className="event-poster-choice"
                        aria-current={
                          canvas.id === currentId ? 'true' : undefined
                        }
                        onClick={() => {
                          props.onActivate(canvas.id);
                          setChooserOpen(false);
                        }}
                      >
                        <span
                          className="event-poster-choice-image"
                          aria-hidden="true"
                        >
                          <Poster
                            document={canvas.document}
                            format={canvas.format}
                          />
                        </span>
                        <span className="event-poster-choice-text">
                          <strong>{canvas.name || `Poster ${index + 1}`}</strong>
                          <small>
                            {bounds.width} × {bounds.height}
                          </small>
                        </span>
                        {canvas.id === currentId && (
                          <Check size={16} aria-hidden="true" />
                        )}
                      </Button>
                    );
                  })}
                </div>
              </PopoverContent>
            </Popover>
            <Tooltip>
              <TooltipTrigger
                data-slot="button"
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Next poster"
                    disabled={selectedIndex >= props.canvases.length - 1}
                    onClick={() =>
                      props.onActivate(props.canvases[selectedIndex + 1].id)
                    }
                  />
                }
              >
                <ChevronRight size={17} />
              </TooltipTrigger>
              <TooltipContent role="tooltip">Next poster</TooltipContent>
            </Tooltip>
          </fieldset>
        )}
      </div>
      {props.work && !props.work.ready && !working && (
        <Button
          variant="ghost"
          className="event-canvas-work"
          onClick={() => props.onActivate(props.work!.canvasId)}
        >
          <LoaderCircle size={14} className="animate-spin" />
          {props.work.progress}
        </Button>
      )}
      <div className="event-canvas-scene" ref={scene}>
        <div
          className="event-poster-card"
          ref={frame}
          style={posterStyle}
          inert={displayed.id !== currentId || undefined}
        >
          <div className="event-poster-image" style={{ aspectRatio: ratio }}>
            {hasImage ? (
              <PosterImageRecovery value>
                {props.renderPoster(
                  displayed,
                  !working && displayed.id === currentId,
                )}
              </PosterImageRecovery>
            ) : (
              <div className="event-poster-empty" />
            )}
            {working && (
              <output className="event-poster-progress">
                <LoaderCircle size={21} className="animate-spin" />
                <span>{props.work?.progress}</span>
              </output>
            )}
          </div>
          <div className="event-poster-tools">
            <Tooltip>
              <TooltipTrigger
                data-slot="button"
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Add comment point"
                    aria-pressed={props.annotationTool === 'comment'}
                    disabled={!hasImage || working}
                    onClick={() => props.onAnnotationTool('comment')}
                  />
                }
              >
                <MessageCirclePlus size={17} />
              </TooltipTrigger>
              <TooltipContent role="tooltip">Add comment point</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger
                data-slot="button"
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Select rectangle to comment"
                    aria-pressed={props.annotationTool === 'lasso'}
                    disabled={!hasImage || working}
                    onClick={() => props.onAnnotationTool('lasso')}
                  />
                }
              >
                <SquareDashedMousePointer size={17} />
              </TooltipTrigger>
              <TooltipContent role="tooltip">
                Select rectangle to comment
              </TooltipContent>
            </Tooltip>
            <div className="event-poster-utilities">
              <Tooltip>
                <TooltipTrigger
                  data-slot="button"
                  render={
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="event-poster-fullscreen"
                      aria-label="View poster full screen"
                      disabled={!hasImage}
                      onClick={(event) => {
                        const source =
                          frame.current?.querySelector<HTMLElement>(
                            '.event-poster-image',
                          );
                        if (!source) return;
                        const rect = source.getBoundingClientRect();
                        setFullscreen({
                          canvas: displayed,
                          source,
                          frame: {
                            left: rect.left,
                            top: rect.top,
                            width: rect.width,
                            height: rect.height,
                          },
                          trigger: event.currentTarget,
                        });
                      }}
                    />
                  }
                >
                  <Maximize2 size={17} />
                </TooltipTrigger>
                <TooltipContent role="tooltip">
                  View poster full screen
                </TooltipContent>
              </Tooltip>
              <div className="event-poster-actions">{props.actions}</div>
            </div>
          </div>
        </div>
      </div>
      {fullscreen && (
        <PosterFullscreen
          poster={fullscreen}
          container={fullscreenRoot}
          reduceMotion={reduced}
          onClose={closeFullscreen}
        />
      )}
    </div>
  );
}
