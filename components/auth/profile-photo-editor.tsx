'use client';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export function ProfilePhotoEditor({
  file,
  onClose,
  onSave,
}: {
  file: File;
  onClose: () => void;
  onSave: (photo: Blob) => Promise<void>;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null);
  const [zoom, setZoom] = useState(1);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const drag = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    let active = true;
    let decoded: ImageBitmap | undefined;
    void createImageBitmap(file)
      .then((image) => {
        decoded = image;
        if (!active) {
          image.close();
          return;
        }
        if (image.width < 64 || image.height < 64) {
          setError('Choose a photo that is at least 64 × 64 pixels.');
          return;
        }
        setBitmap(image);
      })
      .catch(() => {
        if (active)
          setError(
            'That photo could not be opened. Choose a PNG, JPG, or WebP image.',
          );
      });
    return () => {
      active = false;
      decoded?.close();
    };
  }, [file]);
  useEffect(() => {
    if (!bitmap || !canvas.current) return;
    const context = canvas.current.getContext('2d');
    if (!context) return;
    const scale = (512 / Math.min(bitmap.width, bitmap.height)) * zoom;
    const width = bitmap.width * scale,
      height = bitmap.height * scale;
    const x =
      (512 - width) / 2 +
      Math.max(-(width - 512) / 2, Math.min((width - 512) / 2, position.x));
    const y =
      (512 - height) / 2 +
      Math.max(-(height - 512) / 2, Math.min((height - 512) / 2, position.y));
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, 512, 512);
    context.drawImage(bitmap, x, y, width, height);
  }, [bitmap, position, zoom]);
  function move(dx: number, dy: number) {
    if (!bitmap) return;
    const scale = (512 / Math.min(bitmap.width, bitmap.height)) * zoom;
    const limitX = (bitmap.width * scale - 512) / 2;
    const limitY = (bitmap.height * scale - 512) / 2;
    setPosition((previous) => ({
      x: Math.max(-limitX, Math.min(limitX, previous.x + dx)),
      y: Math.max(-limitY, Math.min(limitY, previous.y + dy)),
    }));
  }
  async function save() {
    if (!bitmap || !canvas.current || busy) return;
    setBusy(true);
    setError('');
    try {
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.current!.toBlob(
          (value) =>
            value
              ? resolve(value)
              : reject(new Error('The photo could not be prepared.')),
          'image/jpeg',
          0.9,
        ),
      );
      await onSave(blob);
      onClose();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent
        className="account-dialog photo-dialog"
        showCloseButton={!busy}
      >
        <DialogHeader>
          <DialogTitle>Adjust your photo</DialogTitle>
          <DialogDescription>
            Drag to reposition and zoom to get the right crop.
          </DialogDescription>
        </DialogHeader>
        <div className="photo-crop-stage">
          <canvas
            ref={canvas}
            width={512}
            height={512}
            className="photo-crop-preview"
            aria-label="Profile photo crop. Use arrow keys to reposition."
            tabIndex={0}
            onKeyDown={(event) => {
              const movement = {
                ArrowLeft: [-12, 0],
                ArrowRight: [12, 0],
                ArrowUp: [0, -12],
                ArrowDown: [0, 12],
              }[event.key];
              if (movement && !busy) {
                event.preventDefault();
                move(movement[0], movement[1]);
              }
            }}
            onPointerDown={(event) => {
              if (busy) return;
              drag.current = { x: event.clientX, y: event.clientY };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (!drag.current || busy) return;
              const ratio =
                512 / event.currentTarget.getBoundingClientRect().width;
              const dx = (event.clientX - drag.current.x) * ratio,
                dy = (event.clientY - drag.current.y) * ratio;
              drag.current = { x: event.clientX, y: event.clientY };
              move(dx, dy);
            }}
            onPointerUp={() => {
              drag.current = null;
            }}
            onPointerCancel={() => {
              drag.current = null;
            }}
          />
        </div>
        <label className="photo-zoom-label" htmlFor="photo-zoom">
          Zoom
          <input
            id="photo-zoom"
            type="range"
            min="1"
            max="3"
            step="0.01"
            value={zoom}
            disabled={!bitmap || busy}
            onChange={(event) => setZoom(Number(event.target.value))}
          />
        </label>
        {error && (
          <p className="account-error" role="alert">
            {error}
          </p>
        )}
        <div className="account-dialog-actions">
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!bitmap || busy} onClick={() => void save()}>
            {busy ? 'Saving…' : 'Save photo'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
