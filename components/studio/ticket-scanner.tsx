'use client';
import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, ImagePlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

// Decoding stays on this device. A decoded value is a lookup, never an admission
// or a URL to navigate. The parent still requires the native check-in action.
function ticketCode(value: string) {
  const match =
    /^irsal-ticket:([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i.exec(
      value,
    );
  return match?.[1].toLowerCase() ?? null;
}
function decode(source: CanvasImageSource, width: number, height: number) {
  if (!width || !height) return null;
  const scale = Math.min(1, 1280 / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context)
    throw new Error(
      'This browser cannot read ticket images. Enter the printed code instead.',
    );
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const result = jsQR(image.data, image.width, image.height, {
    inversionAttempts: 'dontInvert',
  });
  return result ? { code: ticketCode(result.data) } : null;
}
export function useTicketCamera(onCode: (code: string) => void, running?: boolean) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);
  const generation = useRef(0);
  const locked = useRef(false);
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const codeCallback = useRef(onCode);
  useEffect(() => {
    codeCallback.current = onCode;
  }, [onCode]);
  function stop() {
    generation.current++;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
    locked.current = false;
    if (alive.current) {
      setActive(false);
      setBusy(false);
    }
  }
  useEffect(() => {
    alive.current = true;
    const hide = () => {
      if (document.hidden) stop();
    };
    document.addEventListener('visibilitychange', hide);
    return () => {
      alive.current = false;
      stop();
      document.removeEventListener('visibilitychange', hide);
    };
  }, []);
  async function start() {
    if (locked.current || active) return;
    locked.current = true;
    setBusy(true);
    setError('');
    const version = ++generation.current;
    try {
      if (!navigator.mediaDevices?.getUserMedia)
        throw new Error(
          'Camera access is unavailable. Choose a ticket image or enter its printed code.',
        );
      const camera = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      if (!alive.current || generation.current !== version) {
        camera.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = camera;
      if (!video.current) {
        stop();
        return;
      }
      video.current.srcObject = camera;
      await video.current.play();
      if (!alive.current || generation.current !== version) return;
      setActive(true);
      setBusy(false);
      locked.current = false;
      const scan = () => {
        if (!alive.current || generation.current !== version || !video.current)
          return;
        try {
          const result = decode(
            video.current,
            video.current.videoWidth,
            video.current.videoHeight,
          );
          if (result?.code) {
            stop();
            codeCallback.current(result.code);
            return;
          }
          if (result) setError('This is not an Irsal admission ticket.');
        } catch {
          stop();
          setError(
            'Couldn’t read the camera. Choose a ticket image or enter the code.',
          );
          return;
        }
        timer.current = setTimeout(scan, 250);
      };
      scan();
    } catch (cause) {
      if (alive.current && generation.current === version) {
        stop();
        setError(
          (cause as Error).name === 'NotAllowedError'
            ? 'Camera permission was denied. Choose a ticket image or enter its printed code.'
            : (cause as Error).message,
        );
      }
    }
  }
  async function readImage(file: File) {
    stop();
    setBusy(true);
    setError('');
    locked.current = true;
    const version = generation.current;
    try {
      if (
        file.size > 8_000_000 ||
        !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)
      )
        throw new Error('Choose a JPG, PNG or WebP ticket image under 8 MB.');
      const bitmap = await createImageBitmap(file, {
        resizeWidth: 1280,
        resizeQuality: 'high',
      });
      let result;
      try {
        result = decode(bitmap, bitmap.width, bitmap.height);
      } finally {
        bitmap.close();
      }
      if (!alive.current || version !== generation.current) return;
      if (!result?.code)
        throw new Error(
          'No Irsal ticket code found. Choose a clear image of the QR code or enter the printed code.',
        );
      stop();
      codeCallback.current(result.code);
    } catch (cause) {
      if (alive.current && version === generation.current) {
        stop();
        setError((cause as Error).message);
      }
    }
  }
  const controls = useRef({ start, stop });
  useEffect(() => {
    controls.current = { start, stop };
  });
  useEffect(() => {
    if (running === undefined) return;
    if (running) void controls.current.start();
    else controls.current.stop();
  }, [running]);
  return { video, active, busy, error, start, stop, readImage };
}

export function TicketScanner({
  onCode,
  onClose,
}: {
  onCode: (code: string) => void;
  onClose: () => void;
}) {
  const { video, active, busy, error, start, stop, readImage } =
    useTicketCamera(onCode);
  const upload = useRef<HTMLInputElement>(null);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          stop();
          onClose();
        }
      }}
    >
      <DialogContent className="event-scanner-dialog">
        <DialogHeader>
          <DialogTitle>Scan an admission ticket</DialogTitle>
          <DialogDescription>
            Point your camera at the ticket QR, or choose a ticket image.
          </DialogDescription>
        </DialogHeader>
        <video
          ref={video}
          muted
          playsInline
          className="event-scanner-video"
          aria-label="Live ticket camera"
          hidden={!active && !busy}
        />
        <div className="event-inline-actions">
          {active ? (
            <Button variant="outline" onClick={stop}>
              Stop camera
            </Button>
          ) : (
            <Button disabled={busy} onClick={() => void start()}>
              <Camera size={16} />
              {busy ? 'Opening…' : 'Start camera'}
            </Button>
          )}
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => upload.current?.click()}
          >
            <ImagePlus size={16} />
            Choose image
          </Button>
          <input
            ref={upload}
            type="file"
            hidden
            aria-label="Ticket image"
            accept="image/jpeg,image/png,image/webp"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void readImage(file);
            }}
          />
        </div>
        {error && (
          <p role="alert" className="event-product-error">
            {error}
          </p>
        )}
        <p className="event-muted">
          Images stay on this device. The camera stops when you close this
          window.
        </p>
      </DialogContent>
    </Dialog>
  );
}
