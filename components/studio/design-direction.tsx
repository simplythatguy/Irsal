'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUp,
  ChevronDown,
  ImagePlus,
  LoaderCircle,
  Maximize2,
  MessageCirclePlus,
  Minimize2,
  Mic,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import type { Campaign, DesignCanvas } from '@/lib/document';
import { canSendImageRequest, type ImageComment } from '@/lib/image-comments';
import { clipboardImageFile } from '@/lib/clipboard-image';
import { CommentCrop } from './image-comments';
import { ChatImages, type PendingChatImage } from './chat-images';
import type {
  BrandQuestionKey,
  companyLogoOptions,
} from '@/lib/campaign-brand';

export type BrandClarification = {
  part: BrandQuestionKey;
  logoOptions?: ReturnType<typeof companyLogoOptions>;
  index: number;
  total: number;
  onAnswer: (logoUrl: string) => void;
  onBack?: () => void;
  onCancel: () => void;
};

type Props = {
  campaign: Campaign;
  canvas: DesignCanvas;
  brief: string;
  comments: ImageComment[];
  onBrief: (text: string) => void;
  onSubmit: () => void;
  onAttach: () => void;
  onPasteImage: (file: File) => void;
  pendingImages: PendingChatImage[];
  onRemoveAttachment: (url: string) => void;
  onRemoveComment: (id?: string) => void;
  busy: boolean;
  generating: boolean;
  interpreting?: boolean;
  connected: boolean;
  serviceLoaded: boolean;
  hasCanvas: boolean;
  clarification?: BrandClarification;
  chatActive?: boolean;
  unread?: boolean;
  onChat?: () => void;
  onVoice?: () => void;
  voiceAvailable?: boolean;
  voiceUnavailableReason?: string | null;
  agentWorking?: boolean;
  onStop?: () => void;
  needsReview?: boolean;
};

function fitMessage(field: HTMLTextAreaElement, fromHeight?: number) {
  const previousHeight = fromHeight ?? field.getBoundingClientRect().height;
  const fitted = !!field.style.height;
  const scrollTop = field.scrollTop;
  field.getAnimations().forEach((animation) => animation.cancel());
  field.style.height = 'auto';
  const limit = Number.parseFloat(getComputedStyle(field).maxHeight);
  field.style.height = Math.min(field.scrollHeight, limit || 230) + 'px';
  // Expand is offered once the message no longer fits the field.
  field.parentElement?.toggleAttribute('data-overflow', field.scrollHeight > field.clientHeight + 1);
  const height = field.getBoundingClientRect().height;
  // Writing at the end keeps the line being written in view.
  field.scrollTop = field.selectionEnd === field.value.length ? field.scrollHeight : scrollTop;
  if (
    !fitted ||
    Math.abs(height - previousHeight) < 1 ||
    document.documentElement.dataset.reduceMotion === 'true' ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
    return;
  // Measure the final size before paint, then animate all three constraints so
  // expanded/collapsed minimums cannot snap the composer to its destination.
  field.animate(
    [
      {
        height: previousHeight + 'px',
        minHeight: previousHeight + 'px',
        maxHeight: previousHeight + 'px',
      },
      {
        height: height + 'px',
        minHeight: height + 'px',
        maxHeight: height + 'px',
      },
    ],
    { duration: 180, easing: 'cubic-bezier(.2,.8,.2,1)' },
  );
}

export function BrandQuestion({ value }: { value: BrandClarification }) {
  const firstChoice = useRef<HTMLButtonElement>(null);
  useEffect(() => firstChoice.current?.focus(), []);
  return (
    <section
      className="image-chat-brand-question"
      aria-label="Project branding question"
    >
      <div className="brand-question-panel">
        <header>
          <div className="brand-question-heading">
            <span>
              {value.index + 1} of {value.total}
            </span>
            <h2>Which logo should I use?</h2>
          </div>
          <div className="brand-question-actions">
            {value.onBack && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Previous branding question"
                onClick={value.onBack}
              >
                <ArrowLeft size={17} />
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Cancel branding questions"
              onClick={value.onCancel}
            >
              <X size={17} />
            </Button>
          </div>
        </header>
        <div className="brand-question-options">
          {(value.logoOptions ?? []).map((logo, index) => (
            <button
              key={logo.url}
              ref={index === 0 ? firstChoice : undefined}
              type="button"
              className="brand-question-choice"
              onClick={() => value.onAnswer(logo.url)}
            >
              {logo.name}
              {logo.usage && <small>{logo.usage}</small>}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

export function DesignDirection(props: Props) {
  const [expanded, setExpanded] = useState(false);
  if (expanded && !props.brief) setExpanded(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const expansionHeight = useRef<number | undefined>(undefined);
  const latestUserMessage = props.campaign.messages?.findLast(
    (message) => message.role === 'user',
  );
  const sentUrls = new Set(
    props.generating
      ? latestUserMessage?.attachments?.map((image) => image.url)
      : [],
  );
  const attachedImages = [
    ...(props.campaign.attachments ?? []).filter(
      (image) => !sentUrls.has(image.url),
    ),
    ...props.pendingImages,
  ];
  const canSubmit =
    !props.busy &&
    (props.chatActive || !props.clarification) &&
    props.connected &&
    (canSendImageRequest(props.brief, props.comments) ||
      !!props.campaign.attachments?.length);
  useLayoutEffect(() => {
    const field = textarea.current;
    if (!field) return;
    fitMessage(field, expansionHeight.current);
    expansionHeight.current = undefined;
  }, [props.brief, expanded]);
  useEffect(() => {
    const field = textarea.current;
    if (!field) return;
    let width = field.clientWidth;
    let frame = 0;
    const resize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        // Voice temporarily hides the text bar. Fit only visible text, outside
        // ResizeObserver delivery so changing its height cannot reenter layout.
        if (field.clientWidth > 0) fitMessage(field);
      });
    };
    const observer = new ResizeObserver(() => {
      if (field.clientWidth === width) return;
      width = field.clientWidth;
      resize();
    });
    observer.observe(field);
    window.addEventListener('resize', resize);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', resize);
    };
  }, []);
  return (
    <div
      className="image-chat-dock event-composer"
      data-expanded={expanded || undefined}
      data-empty={!props.hasCanvas || undefined}
      data-clarifying={!!props.clarification || undefined}
    >
      {/* An unread reply alone shows only as the Conversation dot. */}
      {!props.chatActive &&
        (props.busy ||
          props.generating ||
          props.needsReview ||
          props.clarification) && (
          <div className="event-composer-notice">
            <span>
              {props.needsReview || props.clarification
                ? 'Irsal needs your input'
                : 'Irsal is working'}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={props.onChat}
            >
              View chat
            </Button>
          </div>
        )}
      {props.chatActive && props.clarification && (
        <BrandQuestion
          key={`${props.clarification.index}-${props.clarification.part}`}
          value={props.clarification}
        />
      )}
      <form
        hidden={props.chatActive && !!props.clarification}
        className="image-chat-composer"
        onPaste={(event) => {
          const image = clipboardImageFile(event.clipboardData);
          if (!image) return;
          event.preventDefault();
          props.onPasteImage(image);
        }}
        onSubmit={(event) => {
          event.preventDefault();
          if (canSubmit) {
            props.onSubmit();
            if (window.matchMedia('(pointer: coarse)').matches)
              textarea.current?.blur();
          }
        }}
      >
        {!!props.comments.length && (
          <>
            <div className="image-chat-comment-strip">
              <button
                type="button"
                onClick={() => setCommentsOpen((value) => !value)}
                aria-expanded={commentsOpen}
              >
                <MessageCirclePlus size={16} />
                <span>
                  {props.comments.length}{' '}
                  {props.comments.length === 1 ? 'comment' : 'comments'}
                </span>
                <ChevronDown size={14} className="image-chat-comment-chevron" />
              </button>
              <button
                type="button"
                aria-label="Remove all queued comments"
                onClick={() => props.onRemoveComment()}
              >
                <X size={16} />
              </button>
            </div>
            {commentsOpen && (
              <div
                className="queued-image-comments"
                aria-label="Comments waiting to send"
              >
                {props.comments.map((comment, index) => (
                  <div key={comment.id} className="queued-image-comment">
                    <span className="queued-comment-number">{index + 1}</span>
                    <CommentCrop canvas={props.canvas} comment={comment} />
                    <p>{comment.text || 'Selected area'}</p>
                    <button
                      type="button"
                      aria-label={'Remove comment ' + (index + 1)}
                      onClick={() => props.onRemoveComment(comment.id)}
                    >
                      <X size={16} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
        <ChatImages
          images={attachedImages}
          disabled={props.busy}
          onRemove={props.onRemoveAttachment}
        />
        <div className="image-chat-input">
          <Textarea
            id="direction-prompt"
            ref={textarea}
            aria-label="Message Irsal"
            placeholder={
              props.comments.length
                ? '(Optional) Add additional edits'
                : 'Ask Irsal…'
            }
            rows={1}
            maxLength={10000}
            value={props.brief}
            enterKeyHint="send"
            onChange={(event) => props.onBrief(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.key !== 'Enter' ||
                event.shiftKey ||
                event.nativeEvent.isComposing
              )
                return;
              event.preventDefault();
              if (!event.repeat && canSubmit)
                event.currentTarget.form?.requestSubmit();
            }}
          />
          {(!!props.brief || expanded) && (
            <button
              type="button"
              className="image-chat-expand"
              aria-label={expanded ? 'Collapse message' : 'Expand message'}
              title={expanded ? 'Collapse message' : 'Expand message'}
              onClick={() => {
                expansionHeight.current =
                  textarea.current?.getBoundingClientRect().height;
                setExpanded((value) => !value);
              }}
            >
              {expanded ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
            </button>
          )}
        </div>
        <div className="image-chat-actions">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="image-chat-add"
            aria-label="Attach image"
            title="Attach image"
            disabled={
              props.busy || (props.campaign.attachments?.length ?? 0) >= 8
            }
            onClick={props.onAttach}
          >
            <ImagePlus size={19} />
          </Button>
          {props.onVoice && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="event-composer-voice"
              aria-label="Start voice conversation"
              title={
                props.voiceAvailable
                  ? 'Talk to Irsal'
                  : props.voiceUnavailableReason || 'Voice is unavailable'
              }
              disabled={!props.voiceAvailable || props.busy}
              onClick={props.onVoice}
            >
              <Mic size={18} />
            </Button>
          )}
          {props.agentWorking && props.onStop ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="image-chat-send event-agent-stop"
              onClick={props.onStop}
              aria-label="Stop assistant"
              title="Stop assistant"
            >
              <span aria-hidden="true" />
            </Button>
          ) : (
            <Button
              type="submit"
              size="icon"
              className="image-chat-send"
              disabled={!canSubmit}
              aria-label={
                props.interpreting ? 'Understanding request' : 'Send message'
              }
              aria-busy={props.interpreting}
            >
              {props.interpreting ? (
                <span className="image-chat-spinner" aria-hidden="true">
                  <LoaderCircle size={18} />
                </span>
              ) : (
                <ArrowUp size={20} />
              )}
            </Button>
          )}
        </div>
      </form>
      {props.serviceLoaded && !props.connected && (
        <p className="image-chat-note">
          The assistant is unavailable right now.
        </p>
      )}
      <span className="sr-only">
        Comments are queued until you send. Enter sends; Shift+Enter adds a
        line.
      </span>
    </div>
  );
}
