import { useEffect, useRef } from 'react';
import type { ZeroReel } from '../types/zero';
import { drawReelFrame } from '../lib/reelVideo';

/**
 * Live on-device monochrome Reel renderer — the zero-bandwidth fallback when a
 * recorded WebM shard is not yet available.
 */
export function ReelCanvas({ reel, playing = true }: { reel: ZeroReel; playing?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const playingRef = useRef(playing);
  playingRef.current = playing;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let raf = 0;
    const start = performance.now();
    const loop = () => {
      if (playingRef.current) {
        const t = (performance.now() - start) / 1000;
        drawReelFrame(ctx, canvas.width, canvas.height, t, reel);
      }
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [reel]);

  return <canvas ref={ref} width={540} height={960} className="h-full w-full object-cover" />;
}
