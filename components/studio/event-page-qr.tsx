'use client';
import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { Download, QrCode } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { LoadingIndicator } from '@/components/loading-indicator';
import { createEventPageQr, downloadEventPageQr } from '@/lib/event-page-qr';
import { LinkField } from './link-field';

/** View QR code: a quiet icon utility that opens the scannable preview of the public link. */
export function EventPageQr({ slug }: { slug: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger render={<DialogTrigger render={<Button variant="ghost" size="icon" aria-label="View QR code" />} />}>
          <QrCode size={18} />
        </TooltipTrigger>
        <TooltipContent>View QR code</TooltipContent>
      </Tooltip>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain sm:max-w-sm">
        <DialogHeader className="pr-12">
          <DialogTitle>Event QR code</DialogTitle>
          <DialogDescription>
            Scan to open the RSVP page. Place the downloaded code on a plain
            white background.
          </DialogDescription>
        </DialogHeader>
        {open && <EventPageQrPreview key={slug} slug={slug} />}
      </DialogContent>
    </Dialog>
  );
}

type Preview =
  | { status: 'loading' }
  | { status: 'ready'; src: string }
  | { status: 'failed' };

function EventPageQrPreview({ slug }: { slug: string }) {
  const [preview, setPreview] = useState<Preview>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState('');
  const [preparing, setPreparing] = useState(false);
  const pending = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(() => {
    let current = true;
    void createEventPageQr(slug)
      .then((canvas) => {
        const src = canvas.toDataURL('image/png');
        if (current) setPreview({ status: 'ready', src });
      })
      .catch(() => {
        if (current) setPreview({ status: 'failed' });
      });
    return () => {
      current = false;
    };
  }, [slug, attempt]);

  async function download() {
    if (pending.current) return;
    pending.current = true;
    setPreparing(true);
    setError('');
    try {
      await downloadEventPageQr(slug);
    } catch {
      if (active.current)
        setError('The QR code could not be downloaded. Try again.');
    } finally {
      pending.current = false;
      if (active.current) setPreparing(false);
    }
  }
  return (
    <div className="grid min-w-0 gap-4">
      {preview.status === 'loading' && (
        <LoadingIndicator label="Preparing QR code" />
      )}
      {preview.status === 'ready' && (
        <Image
          src={preview.src}
          alt="QR code for the public RSVP page"
          width={1024}
          height={1024}
          unoptimized
          className="mx-auto block aspect-square w-full max-w-64 bg-white"
        />
      )}
      {preview.status === 'failed' && (
        <div>
          <p role="alert" className="event-product-error">
            The QR code could not be displayed.
          </p>
          <Button
            variant="outline"
            onClick={() => {
              setPreview({ status: 'loading' });
              setAttempt((value) => value + 1);
            }}
          >
            Retry QR code
          </Button>
        </div>
      )}
      <LinkField url={location.origin + '/e/' + slug} />
      {error && (
        <p role="alert" className="event-product-error">
          {error}
        </p>
      )}
      <Button
        variant="ghost"
        disabled={preparing}
        onClick={() => void download()}
      >
        <Download size={15} />
        {preparing ? 'Preparing download…' : 'Download QR code'}
      </Button>
    </div>
  );
}
