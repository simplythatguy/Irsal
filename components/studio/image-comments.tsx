'use client';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { Check, X } from 'lucide-react';
import { useIsMobile } from '@/hooks/use-mobile';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import type { DesignCanvas } from '@/lib/document';
import { toast } from '@/lib/notifications';
import {
  canvasImageKey,
  normalizedPoint,
  regionBounds,
  MAX_IMAGE_COMMENTS,
  type ImageComment,
  type ImagePoint,
} from '@/lib/image-comments';

export function CommentCrop({
  canvas,
  comment,
}: {
  canvas: DesignCanvas;
  comment: ImageComment;
}) {
  const [source, setSource] = useState<string>();
  useEffect(() => {
    let active = true;
    if (comment.points)
      void import('@/lib/image-context')
        .then((module) => module.commentCrop(canvas, comment))
        .then((value) => {
          if (active) setSource(value);
        })
        .catch(() => {});
    return () => {
      active = false;
    };
  }, [canvas, comment]);
  // This locally generated preview is a crop, never an independently fetched image URL.
  return source ? (
    // oxlint-disable-next-line next/no-img-element
    <img
      src={source}
      alt="Selected area"
      width={47}
      height={40}
      loading="lazy"
      decoding="async"
      className="comment-crop"
    />
  ) : null;
}

export function ImageComments({
  canvas,
  comments,
  tool,
  interactive,
  children,
  onActivate,
  onSave,
}: {
  canvas: DesignCanvas;
  comments: ImageComment[];
  tool: 'comment' | 'lasso';
  interactive: boolean;
  children: ReactNode;
  onActivate: () => void;
  onSave: (comment: ImageComment) => void;
}) {
  const isMobile = useIsMobile(1024);
  const surface = useRef<HTMLDivElement>(null);
  const lassoLine = useRef<SVGPolylineElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const editor = useRef<HTMLFormElement>(null);
  const drawing = useRef<{
    id: number;
    points: ImagePoint[];
    start: { x: number; y: number };
    moved: boolean;
  } | null>(null);
  const [drawingVisible, setDrawingVisible] = useState(false);
  const [draft, setDraft] = useState<ImageComment | null>(null);
  const draftKey = draft?.id;
  useEffect(() => {
    if (draftKey) input.current?.focus({ preventScroll: true });
  }, [draftKey]);
  useLayoutEffect(() => {
    const node = editor.current;
    const poster = surface.current;
    if (!draft || !node || !poster || !interactive || isMobile) return;
    const position = () => {
      const bounds = poster.getBoundingClientRect();
      const viewport = poster
        .closest('.board-viewport')!
        .getBoundingClientRect();
      const x = bounds.left + draft.point.x * bounds.width;
      const width = Math.min(
        window.innerWidth <= 767 ? 255 : 310,
        viewport.width - 24,
      );
      const preferred =
        x + 23 + width <= viewport.right - 12 ? x + 23 : x - 23 - width;
      const left = Math.max(
        viewport.left + 12,
        Math.min(preferred, viewport.right - width - 12),
      );
      node.style.width = width + 'px';
      node.style.setProperty('--comment-shift', left - x + 'px');
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(poster.closest('.board-viewport')!);
    return () => observer.disconnect();
  }, [draftKey, draft, interactive, isMobile]);
  function start(event: PointerEvent<HTMLDivElement>) {
    if (
      !interactive ||
      event.button !== 0 ||
      (event.target as Element).closest('[data-comment-controls]')
    )
      return;
    if (comments.length >= MAX_IMAGE_COMMENTS && !draft) {
      toast.error('Send or remove a comment before adding another.');
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    onActivate();
    const point = normalizedPoint(
      event.clientX,
      event.clientY,
      event.currentTarget.getBoundingClientRect(),
    );
    drawing.current = {
      id: event.pointerId,
      points: [point],
      start: { x: event.clientX, y: event.clientY },
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDraft(null);
    if (tool === 'lasso') setDrawingVisible(true);
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const active = drawing.current;
    if (!active || active.id !== event.pointerId) return;
    event.stopPropagation();
    active.moved ||=
      Math.hypot(
        event.clientX - active.start.x,
        event.clientY - active.start.y,
      ) > 5;
    if (tool !== 'lasso') return;
    const origin = active.points[0];
    const end = normalizedPoint(
      event.clientX,
      event.clientY,
      event.currentTarget.getBoundingClientRect(),
    );
    // Keep the historical polygon storage contract; the new tool draws an
    // axis-aligned rectangle from the pointer's start to its current position.
    active.points = [
      origin,
      { x: end.x, y: origin.y },
      end,
      { x: origin.x, y: end.y },
      origin,
    ];
    const coordinates = active.points
      .map((point) => `${point.x * 1000},${point.y * 1000}`)
      .join(' ');
    lassoLine.current?.setAttribute('points', coordinates);
  }
  function finish(event: PointerEvent<HTMLDivElement>) {
    const active = drawing.current;
    if (!active || active.id !== event.pointerId) return;
    drawing.current = null;
    setDrawingVisible(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
    event.stopPropagation();
    if (event.type !== 'pointerup') return;
    if (tool === 'comment' && active.moved) return;
    let points: ImagePoint[] | undefined;
    let point = active.points[0];
    if (tool === 'lasso') {
      if (active.points.length < 3) return;
      const box = regionBounds(active.points);
      if (box.width < 0.01 || box.height < 0.01) return;
      const step = Math.max(1, Math.ceil(active.points.length / 96));
      points = active.points.filter((_, i) => i % step === 0);
      point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    }
    setDraft({
      id: crypto.randomUUID(),
      canvasId: canvas.id,
      sourceKey: canvasImageKey(canvas),
      point,
      points,
      text: '',
    });
  }
  function save() {
    if (!draft || (!draft.text.trim() && !draft.points)) return;
    onSave({ ...draft, text: draft.text.trim() });
    setDraft(null);
    if (!isMobile)
      requestAnimationFrame(() =>
        document
          .getElementById('direction-prompt')
          ?.focus({ preventScroll: true }),
      );
  }
  const visible =
    interactive && draft && !comments.some((comment) => comment.id === draft.id)
      ? [...comments, draft]
      : comments;
  const commentEditor =
    interactive && draft ? (
      <form
        ref={editor}
        className="image-comment-editor"
        data-comment-controls
        data-board-controls
        style={{
          left: `${draft.point.x * 100}%`,
          top: `${draft.point.y * 100}%`,
        }}
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
          save();
        }}
      >
        <textarea
          ref={input}
          aria-label="Describe changes for this comment"
          placeholder="Describe your changes…"
          rows={1}
          maxLength={1000}
          value={draft.text}
          onChange={(event) => setDraft({ ...draft, text: event.target.value })}
          onKeyDown={(event) => {
            if (
              event.key === 'Enter' &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              event.stopPropagation();
              if (!event.repeat) save();
            }
          }}
        />
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="submit"
                aria-label={
                  comments.some((comment) => comment.id === draft.id)
                    ? 'Update comment'
                    : 'Add comment'
                }
                disabled={!draft.text.trim() && !draft.points}
              />
            }
          >
            <Check size={16} />
          </TooltipTrigger>
          <TooltipContent role="tooltip">
            {comments.some((comment) => comment.id === draft.id)
              ? 'Update comment'
              : 'Add comment to chat'}
          </TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-label="Cancel comment"
                onClick={() => setDraft(null)}
              />
            }
          >
            <X size={16} />
          </TooltipTrigger>
          <TooltipContent role="tooltip">Cancel comment</TooltipContent>
        </Tooltip>
      </form>
    ) : null;
  return (
    <div className="annotated-poster">
      {children}
      {/* The application surface supports pointer drawing and keyboard comment placement. */}
      {/* oxlint-disable jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-noninteractive-tabindex */}
      <div
        ref={surface}
        className="image-comment-layer"
        data-interactive={interactive || undefined}
        data-tool={tool}
        role="application"
        aria-label={
          tool === 'lasso'
            ? 'Drag a rectangular selection on ' + canvas.name
            : 'Add a comment to ' + canvas.name
        }
        tabIndex={interactive ? 0 : -1}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            setDraft(null);
            drawing.current = null;
            setDrawingVisible(false);
            event.stopPropagation();
          }
          if (
            event.target === event.currentTarget &&
            event.key === 'Enter' &&
            interactive &&
            comments.length < MAX_IMAGE_COMMENTS
          ) {
            event.preventDefault();
            onActivate();
            setDraft({
              id: crypto.randomUUID(),
              canvasId: canvas.id,
              sourceKey: canvasImageKey(canvas),
              point: { x: 0.5, y: 0.5 },
              text: '',
            });
          }
        }}
      >
        <svg
          className="comment-regions"
          viewBox="0 0 1000 1000"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {visible.map((comment) => {
            if (!comment.points) return null;
            const coordinates = comment.points
              .map((point) => `${point.x * 1000},${point.y * 1000}`)
              .join(' ');
            return (
              <polyline
                key={comment.id}
                className="comment-region-shape"
                points={coordinates}
                vectorEffect="non-scaling-stroke"
              />
            );
          })}
          {drawingVisible && (
            <polyline
              ref={lassoLine}
              className="comment-region-shape"
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>
        {visible.map((comment, index) => (
          <button
            key={comment.id}
            type="button"
            data-comment-controls
            data-board-controls
            className="image-comment-pin"
            style={{
              left: `${comment.point.x * 100}%`,
              top: `${comment.point.y * 100}%`,
            }}
            aria-label={`Comment ${index + 1}${comment.text ? ': ' + comment.text : ''}`}
            onClick={() => {
              onActivate();
              setDraft({ ...comment });
            }}
          >
            {index + 1}
          </button>
        ))}
        {!isMobile && commentEditor}
      </div>
      {/* oxlint-enable jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-noninteractive-tabindex */}
      {isMobile && (
        <Dialog
          open={!!draft && interactive}
          onOpenChange={(open) => {
            if (!open) setDraft(null);
          }}
        >
          <DialogContent
            className="image-comment-sheet"
            showCloseButton={false}
          >
            <DialogTitle>
              {draft && comments.some((comment) => comment.id === draft.id)
                ? 'Edit comment'
                : 'Add a comment'}
            </DialogTitle>
            {commentEditor}
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
