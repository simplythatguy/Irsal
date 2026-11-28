'use client';
import { useRef, useState, type ReactNode } from 'react';
import { Image } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useTicketCamera } from './ticket-scanner';
import styles from './event-guests.module.css';

// The camera starts only from an explicit host action: choosing Scan, or Start
// camera when Scan was reached by a link, voice or redirect. It stops while a
// found ticket waits for its host action, on leaving Scan and when the page hides.
export default function GuestScan({
  progress,
  paused,
  covered,
  startCamera,
  onCode,
}: {
  progress: ReactNode;
  paused: boolean;
  /** A guest's card sits over the door: the viewfinder and its status step back behind it. */
  covered: boolean;
  startCamera: boolean;
  onCode: (code: string) => Promise<boolean>;
}) {
  const [found, setFound] = useState(false),
    [armed, setArmed] = useState(startCamera),
    [code, setCode] = useState('');
  const { video, active, busy, error, readImage } = useTicketCamera((value) => {
    setFound(true);
    void onCode(value).finally(() => setFound(false));
  }, armed && !paused);
  const image = useRef<HTMLInputElement>(null);
  return (
    <section className={styles.scan} aria-label="Scan tickets">
      {progress}
      <div className={styles.camera} data-active={active || undefined} data-covered={covered || undefined}>
        <video ref={video} muted playsInline aria-label="Live ticket camera" />
        {armed ? (
          <span className={styles.frame} aria-hidden="true" />
        ) : (
          <Button className={styles.startCamera} disabled={paused} onClick={() => setArmed(true)}>
            Start camera
          </Button>
        )}
        <output className={styles.cameraStatus}>
          {found || paused ? 'Ticket found' : armed && (error || (busy ? 'Opening camera' : 'Point at a ticket'))}
        </output>
      </div>
      <form
        className={styles.codeForm}
        onSubmit={(e) => {
          e.preventDefault();
          const value = code.trim().replace(/^irsal-ticket:/, '');
          if (value) void onCode(value).then((ok) => ok && setCode(''));
        }}
      >
        <Input
          aria-label="Ticket code"
          autoComplete="off"
          placeholder="Ticket code"
          value={code}
          disabled={paused}
          onChange={(e) => setCode(e.target.value)}
        />
        <Button type="submit" variant="outline" disabled={paused || !code.trim()}>
          Find ticket
        </Button>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button type="button" variant="outline" aria-label="Choose ticket image" disabled={paused} onClick={() => image.current?.click()} />
            }
          >
            <Image size={16} aria-hidden="true" />
            <span className={styles.photoLabel} aria-hidden="true">Photo</span>
          </TooltipTrigger>
          <TooltipContent>Choose ticket image</TooltipContent>
        </Tooltip>
        <input
          ref={image}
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
      </form>
    </section>
  );
}
