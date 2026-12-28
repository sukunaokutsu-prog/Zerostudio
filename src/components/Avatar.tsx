import { useMemo } from 'react';
import { useMediaUrl } from '../lib/media';

const PALETTE = ['#1a1a1a', '#262626', '#141414', '#0c0c0c'];

function hashString(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i++) h = (h * 31 + input.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function Avatar({
  src,
  username,
  size = 40,
  ring = false,
  className = '',
}: {
  src?: string | null;
  username: string;
  size?: number;
  ring?: boolean;
  className?: string;
}) {
  const fallback = useMemo(() => {
    const h = hashString(username || 'zero');
    const bg = PALETTE[h % PALETTE.length];
    const letter = (username || '0').replace(/^@/, '').slice(0, 1).toUpperCase();
    return { bg, letter };
  }, [username]);

  const resolved = useMediaUrl(src ?? null);

  if (src && resolved) {
    return (
      <img
        src={resolved}
        alt={`@${username}`}
        width={size}
        height={size}
        draggable={false}
        className={`rounded-full object-cover bg-charcoal ${ring ? 'ring-1 ring-white/25' : ''} ${className}`}
        style={{ width: size, height: size }}
      />
    );
  }

  return (
    <span
      className={`flex items-center justify-center rounded-full bg-charcoal font-display font-extrabold text-white ${ring ? 'ring-1 ring-white/25' : ''} ${className}`}
      style={{ width: size, height: size, fontSize: size * 0.44, backgroundColor: fallback.bg }}
      aria-label={`@${username}`}
    >
      {fallback.letter || '0'}
    </span>
  );
}
