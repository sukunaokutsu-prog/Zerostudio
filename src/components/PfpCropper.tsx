import { useCallback, useEffect, useRef, useState } from 'react';
import { Modal } from './Sheet';
import { cropToCircularWebP } from '../fabric/fabric-blobs';
import { Icon } from './Icon';

export function PfpCropper({
  open,
  onClose,
  imageUrl,
  onCropped,
}: {
  open: boolean;
  onClose: () => void;
  imageUrl: string | null;
  onCropped: (dataUrl: string, sizeKB: number) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number } | null>(null);
  const [loaded, setLoaded] = useState(false);

  const SIZE = 280;

  useEffect(() => {
    if (!open || !imageUrl) return;
    const img = new Image();
    img.onload = () => {
      imgRef.current = img;
      setLoaded(true);
      setZoom(1);
      setOffset({ x: 0, y: 0 });
    };
    img.src = imageUrl;
  }, [open, imageUrl]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const base = SIZE / Math.min(img.width, img.height);
    const scale = base * zoom;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.save();
    ctx.beginPath();
    ctx.arc(SIZE / 2, SIZE / 2, SIZE / 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(img, offset.x, offset.y, img.width * scale, img.height * scale);
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(SIZE / 2, SIZE / 2, SIZE / 2, 0, Math.PI * 2);
    ctx.stroke();
  }, [zoom, offset]);

  useEffect(() => {
    if (loaded) draw();
  }, [loaded, draw]);

  const save = async () => {
    const img = imgRef.current;
    if (!img || !imageUrl) return;
    const base = SIZE / Math.min(img.width, img.height);
    const scale = base * zoom;
    const sideCanvas = SIZE;
    const cx = img.width / 2 - offset.x / scale;
    const cy = img.height / 2 - offset.y / scale;
    const sizeSrc = sideCanvas / scale;
    const result = await cropToCircularWebP(imageUrl, cx, cy, sizeSrc, 256);
    onCropped(result.dataUrl, result.sizeKB);
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title="Crop profile picture">
      <div className="flex flex-col items-center gap-4">
        <canvas
          ref={canvasRef}
          width={SIZE}
          height={SIZE}
          className="rounded-full border border-hairline"
          onPointerDown={(e) => {
            drag.current = { x: e.clientX - offset.x, y: e.clientY - offset.y };
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (!drag.current) return;
            setOffset({ x: e.clientX - drag.current.x, y: e.clientY - drag.current.y });
          }}
          onPointerUp={() => {
            drag.current = null;
          }}
        />
        <div className="flex w-full items-center gap-3">
          <Icon name="search" size={16} className="text-ash" />
          <input
            type="range"
            min={1}
            max={3}
            step={0.01}
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="w-full accent-white"
            aria-label="Zoom"
          />
        </div>
        <button
          onClick={() => void save()}
          disabled={!loaded}
          className="w-full rounded-full bg-white py-2.5 text-sm font-extrabold text-black transition active:scale-95 disabled:opacity-40"
        >
          Save circular PFP
        </button>
      </div>
    </Modal>
  );
}
