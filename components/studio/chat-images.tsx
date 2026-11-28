'use client';
import { useState } from 'react';
import { ChevronLeft, ChevronRight, LoaderCircle, X } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import type { ImageAttachment } from '@/lib/image-attachments';

export type PendingChatImage = ImageAttachment & { pending: true };

/** Composer thumbnails and a 4:3 sent-image grid, with private Irsal URLs. */
export function ChatImages({
  images,
  sent = false,
  disabled = false,
  onRemove,
}: {
  images: (ImageAttachment | PendingChatImage)[];
  sent?: boolean;
  disabled?: boolean;
  onRemove?: (url: string) => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [loadedUrls, setLoadedUrls] = useState(
    () =>
      new Set(
        images
          .filter((image) => !('pending' in image))
          .map((image) => image.url),
      ),
  );
  const markLoaded = (url: string) =>
    setLoadedUrls((current) =>
      current.has(url) ? current : new Set(current).add(url),
    );
  const index = images.findIndex((image) => image.url === selected);
  const image = images[index];
  const navigate = (direction: number) =>
    setSelected(
      images[(index + direction + images.length) % images.length].url,
    );
  if (!images.length) return null;
  return (
    <>
      <section
        className={sent ? 'chat-sent-images' : 'chat-composer-images'}
        aria-label={sent ? 'Sent images' : 'Attached images'}
      >
        {images.map((image, index) => {
          const pending = 'pending' in image;
          const loading = pending || !loadedUrls.has(image.url);
          return (
            <div
              className="chat-image-tile"
              // Uploads replace a pending thumbnail at the same position. Keep its
              // overlay mounted so it can fade off the finished preview.
              key={sent ? image.url : index}
              data-uploading={loading || undefined}
            >
              <button
                type="button"
                className="chat-image-preview"
                aria-label={'Preview ' + image.name}
                onClick={() => setSelected(image.url)}
              >
                {/* oxlint-disable-next-line next/no-img-element */}
                <img
                  src={image.url}
                  alt={image.name}
                  width={128}
                  height={96}
                  loading="lazy"
                  decoding="async"
                  draggable={false}
                  onLoad={() => markLoaded(image.url)}
                  onError={() => markLoaded(image.url)}
                />
              </button>
              {!sent && (
                <output className="chat-image-upload" aria-hidden={!loading}>
                  <LoaderCircle size={20} strokeWidth={2} aria-hidden="true" />
                  {loading && (
                    <span className="sr-only">
                      {pending ? 'Uploading' : 'Loading'} {image.name}
                    </span>
                  )}
                </output>
              )}
              {onRemove && !pending && (
                <Tooltip>
                  <TooltipTrigger
                    data-slot="button"
                    render={
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        className="chat-image-remove"
                        aria-label={'Remove ' + image.name}
                        disabled={disabled}
                        onClick={() => onRemove(image.url)}
                      />
                    }
                  >
                    <X size={16} />
                  </TooltipTrigger>
                  <TooltipContent role="tooltip">Remove image</TooltipContent>
                </Tooltip>
              )}
            </div>
          );
        })}
      </section>
      <Dialog
        open={!!image}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      >
        <DialogContent
          className="chat-image-dialog"
          showCloseButton={false}
          onKeyDown={(event) => {
            if (
              images.length < 2 ||
              !['ArrowLeft', 'ArrowRight'].includes(event.key)
            )
              return;
            event.preventDefault();
            navigate(event.key === 'ArrowLeft' ? -1 : 1);
          }}
        >
          <DialogTitle className="sr-only">
            {image?.name ?? 'Image preview'}
          </DialogTitle>
          {image && (
            // oxlint-disable-next-line next/no-img-element
            <img
              src={image.url}
              alt={image.name}
              width={1600}
              height={1200}
              loading="lazy"
              decoding="async"
              draggable={false}
            />
          )}
          <button
            type="button"
            className="chat-image-close"
            aria-label="Close image preview"
            onClick={() => setSelected(null)}
          >
            <X size={20} />
          </button>
          {images.length > 1 && (
            <>
              <button
                type="button"
                className="chat-image-previous"
                aria-label="Previous image"
                onClick={() => navigate(-1)}
              >
                <ChevronLeft size={24} />
              </button>
              <button
                type="button"
                className="chat-image-next"
                aria-label="Next image"
                onClick={() => navigate(1)}
              >
                <ChevronRight size={24} />
              </button>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
