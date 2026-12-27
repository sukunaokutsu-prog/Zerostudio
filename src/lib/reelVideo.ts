/**
 * On-device Reel media engine.
 *
 * Seed / synthetic reels are rendered as real monochrome video entirely
 * on-device: a canvas animation is captured with `canvas.captureStream()` and
 * encoded to WebM by MediaRecorder (VP9/VP8). Uploaded reels play straight from
 * their object URL after the WebCodecs AV1/VP9 + Opus pipeline runs.
 */

import type { ZeroReel } from '../types/zero';

const RECORD_SECONDS = 4;
const WIDTH = 540;
const HEIGHT = 960;

const pending = new Map<string, Promise<string>>();

export function getReelVideo(reel: ZeroReel): Promise<string> {
  if (reel.videoUrl) return Promise.resolve(reel.videoUrl);
  const hit = pending.get(reel.id);
  if (hit) return hit;
  const task = recordReel(reel).catch(() => '');
  pending.set(reel.id, task);
  return task;
}

export function clearReelVideoCache(): void {
  pending.clear();
}

async function recordReel(reel: ZeroReel): Promise<string> {
  if (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement.prototype.captureStream !== 'function') {
    return '';
  }
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const stream = canvas.captureStream(30);
  const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
    ? 'video/webm;codecs=vp9'
    : MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
      ? 'video/webm;codecs=vp8'
      : 'video/webm';
  const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 1_200_000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };

  const done = new Promise<string>((resolve) => {
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: 'video/webm' });
      resolve(blob.size > 0 ? URL.createObjectURL(blob) : '');
    };
  });

  recorder.start(200);
  const start = performance.now();
  await new Promise<void>((resolve) => {
    const tick = () => {
      const t = (performance.now() - start) / 1000;
      drawReelFrame(ctx, WIDTH, HEIGHT, t, reel);
      if (t < RECORD_SECONDS) requestAnimationFrame(tick);
      else resolve();
    };
    tick();
  });
  recorder.stop();
  stream.getTracks().forEach((track) => track.stop());
  return done;
}

/** Renders a single monochrome animation frame for a reel accent pattern. */
export function drawReelFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  t: number,
  reel: Pick<ZeroReel, 'accentPattern' | 'caption' | 'authorDisplayName' | 'id'>
): void {
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, width, height);
  const pattern = reel.accentPattern ?? 'mono-grid';
  ctx.strokeStyle = '#ffffff';
  ctx.fillStyle = '#ffffff';

  if (pattern === 'mono-grid') {
    const cells = 9;
    const gap = width / (cells + 1);
    for (let y = 0; y < cells; y++) {
      for (let x = 0; x < cells; x++) {
        const phase = (Math.sin(t * 1.6 + x * 0.7 + y * 0.5) + 1) / 2;
        const size = gap * (0.28 + phase * 0.42);
        ctx.globalAlpha = 0.25 + phase * 0.75;
        ctx.fillRect(gap * (x + 1) - size / 2, gap * (y + 1) - size / 2, size, size);
      }
    }
    ctx.globalAlpha = 1;
  } else if (pattern === 'kinetic-wave') {
    ctx.lineWidth = 2;
    for (let row = 0; row < 9; row++) {
      ctx.beginPath();
      const baseY = height * (0.12 + row * 0.09);
      for (let x = 0; x <= width; x += 6) {
        const y = baseY + Math.sin(x * 0.012 + t * 2 + row * 0.6) * 26 * Math.sin(t + row);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.globalAlpha = 0.35 + row * 0.07;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  } else if (pattern === 'orbital') {
    const cx = width / 2;
    const cy = height / 2;
    ctx.lineWidth = 1.5;
    for (let ring = 0; ring < 5; ring++) {
      const radius = 90 + ring * 62;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.globalAlpha = 0.2 + ring * 0.12;
      ctx.stroke();
      const angle = t * (0.5 + ring * 0.22) + ring;
      const px = cx + Math.cos(angle) * radius;
      const py = cy + Math.sin(angle) * radius;
      ctx.beginPath();
      ctx.arc(px, py, 8 + ring * 2, 0, Math.PI * 2);
      ctx.globalAlpha = 1;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.font = `800 ${Math.round(width * 0.34)}px Syne, Inter, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('0', cx, cy + 6);
  } else {
    // type-pulse
    const pulse = (Math.sin(t * 2.2) + 1) / 2;
    const size = Math.round(width * (0.5 + pulse * 0.12));
    ctx.font = `800 ${size}px Syne, Inter, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.globalAlpha = 0.85 + pulse * 0.15;
    ctx.fillText('0', width / 2, height / 2);
    ctx.globalAlpha = 0.5;
    ctx.font = `700 ${Math.round(width * 0.07)}px "Space Grotesk", Inter, sans-serif`;
    ctx.fillText(reel.authorDisplayName.toUpperCase(), width / 2, height * 0.82);
    ctx.globalAlpha = 1;
  }

  // Hairline frame + zero watermark
  ctx.globalAlpha = 0.28;
  ctx.lineWidth = 1;
  ctx.strokeRect(14, 14, width - 28, height - 28);
  ctx.globalAlpha = 0.55;
  ctx.font = `800 ${Math.round(width * 0.1)}px Syne, Inter, sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('0', 26, height - 58);
  ctx.globalAlpha = 1;
}

/** Synchronous poster frame for <video poster>. */
export function renderReelPoster(reel: ZeroReel): string {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  drawReelFrame(ctx, WIDTH, HEIGHT, 1.2, reel);
  return canvas.toDataURL('image/webp', 0.7);
}

export const REEL_VIDEO_WIDTH = WIDTH;
export const REEL_VIDEO_HEIGHT = HEIGHT;
