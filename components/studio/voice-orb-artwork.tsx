'use client';

import { useEffect, useRef } from 'react';
import { createVoiceOrbRenderer } from './voice-orb-renderer';

export function VoiceOrbArtwork({ level, moving }: { level: number; moving: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<ReturnType<typeof createVoiceOrbRenderer>>(null);
  useEffect(() => {
    if (!canvas.current) return;
    renderer.current = createVoiceOrbRenderer(canvas.current);
    return () => {
      renderer.current?.dispose();
      renderer.current = null;
    };
  }, []);
  useEffect(() => {
    renderer.current?.setLevel(level);
    renderer.current?.setMoving(moving);
  }, [level, moving]);
  return (
    <span className="voice-orb-artwork" aria-hidden="true">
      <canvas ref={canvas} width={192} height={192} />
    </span>
  );
}
