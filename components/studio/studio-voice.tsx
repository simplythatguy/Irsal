'use client';

import { useEffect, useRef, useSyncExternalStore, type RefObject } from 'react';
import { ImagePlus, Pause, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { useStudioVoice } from '@/hooks/use-studio-voice';
import { ChatImages, type PendingChatImage } from './chat-images';
import { imageFileDrag, type ImageAttachment } from '@/lib/image-attachments';
import { VoiceOrbArtwork } from './voice-orb-artwork';

type Props = {
  voice: ReturnType<typeof useStudioVoice>;
  onAttach: () => void;
  attachmentsDisabled?: boolean;
  images?: (ImageAttachment | PendingChatImage)[];
  imageError?: string | null;
  uploading?: boolean;
  onFiles: (files: File[]) => void;
  onSendImages: () => void;
  onRemoveImage: (url: string) => void;
  onClose?: () => void;
};
function VoiceOrb({ voice, orb }: { voice: Props['voice']; orb: RefObject<HTMLButtonElement | null> }) {
  const level = useSyncExternalStore(voice.subscribeLevel, voice.getLevel, () => 0);
  return (
    <Button
      ref={orb}
      type="button"
      variant="ghost"
      size="icon"
      className="studio-voice-orb"
      disabled={voice.status === 'connecting' || voice.status === 'error'}
      aria-label={voice.muted ? 'Unmute microphone' : 'Mute microphone'}
      aria-pressed={voice.muted}
      title={voice.muted ? 'Unmute microphone' : 'Mute microphone'}
      data-muted={voice.muted}
      onClick={voice.toggleMute}
    >
      <VoiceOrbArtwork
        level={level}
        moving={voice.status !== 'muted' && voice.status !== 'error'}
      />
      {voice.muted && <Pause className="studio-voice-muted" aria-hidden="true" />}
    </Button>
  );
}
export function StudioVoice({
  voice,
  onAttach,
  attachmentsDisabled,
  images = [],
  imageError,
  uploading = false,
  onFiles,
  onSendImages,
  onRemoveImage,
  onClose,
}: Props) {
  const orb = useRef<HTMLButtonElement>(null);
  const controls = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (voice.active) {
      if (orb.current?.disabled) controls.current?.focus();
      else orb.current?.focus();
    }
  }, [voice.active]);
  if (!voice.active) return null;
  const label =
    voice.status === 'connecting'
      ? 'Connecting voice'
      : voice.status === 'thinking'
        ? 'Thinking'
        : voice.status === 'speaking'
          ? voice.muted ? 'Speaking · microphone muted' : 'Speaking'
          : voice.status === 'error'
            ? 'Voice paused'
            : voice.muted
              ? 'Microphone muted'
              : 'Listening';
  const close = () => {
    voice.close();
    onClose?.();
  };
  return (
    <div
      ref={controls}
      role="toolbar"
      tabIndex={-1}
      aria-label="Voice conversation"
      className="studio-voice"
      data-state={voice.status}
      onPaste={(event) => {
        const files = Array.from(event.clipboardData.files);
        if (files.length && !attachmentsDisabled) {
          event.preventDefault();
          onFiles(files);
        }
      }}
      onDragOver={(event) => {
        if (imageFileDrag(event.dataTransfer) && !attachmentsDisabled)
          event.preventDefault();
      }}
      onDrop={(event) => {
        if (!imageFileDrag(event.dataTransfer) || attachmentsDisabled) return;
        event.preventDefault();
        onFiles(Array.from(event.dataTransfer.files));
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          close();
        }
      }}
    >
      {!!images.length && (
        <div className="studio-voice-images">
          <ChatImages
            images={images}
            disabled={voice.imageBusy}
            onRemove={onRemoveImage}
          />
          <Button
            type="button"
            onClick={onSendImages}
            disabled={
              uploading ||
              voice.imageBusy ||
              voice.status === 'connecting' ||
              voice.status === 'error'
            }
          >
            {voice.imageBusy
              ? 'Understanding images'
              : uploading
                ? 'Uploading images'
                : 'Send images'}
          </Button>
        </div>
      )}
      <div className="studio-voice-controls">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="studio-voice-utility"
          onClick={onAttach}
          disabled={attachmentsDisabled}
          aria-label="Attach an image"
          title="Attach an image"
        >
          <ImagePlus aria-hidden="true" />
        </Button>
        <VoiceOrb voice={voice} orb={orb} />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="studio-voice-utility"
          onClick={close}
          aria-label="Close voice and return to typing"
          title="Close voice"
        >
          <X aria-hidden="true" />
        </Button>
      </div>
      <output className="studio-voice-status" aria-live="polite">
        {voice.imageBusy ? 'Understanding images' : label}
      </output>
      {voice.pendingTasks > 0 && (
        <output className="studio-voice-status">
          {voice.pendingTasks}{' '}
          {voice.pendingTasks === 1 ? 'task in progress' : 'tasks in progress'}
        </output>
      )}
      {imageError && (
        <p className="studio-voice-error" role="alert">
          {imageError}
        </p>
      )}
      {voice.error && (
        <div className="studio-voice-error" role="alert">
          <span>{voice.error}</span>
          {voice.status === 'error' && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                void voice.start();
              }}
            >
              Try again
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
