import { Link } from '@tanstack/react-router';
import type { ZeroPost, ZeroReel } from '../types/zero';
import { Icon } from './Icon';
import { formatCompact } from '../lib/format';
import { useMediaUrl } from '../lib/media';

/**
 * Media surfaces resolve content-addressed refs (`m-…`) through the media
 * registry — from the durable local cache or the retained mesh tier.
 */
export function MediaPreview({ reel }: { reel: ZeroReel }) {
  const videoUrl = useMediaUrl(reel.videoUrl);
  const posterUrl = useMediaUrl(reel.posterUrl);
  const hasVideo = !!reel.videoUrl;
  const poster = posterUrl ?? (hasVideo ? undefined : renderReelPoster(reel));

  return (
    <div className="relative mt-3 overflow-hidden rounded-2xl border border-hairline bg-black">
      {videoUrl ? (
        <video
          src={videoUrl}
          poster={poster}
          className="aspect-[9/14] w-full object-cover"
          muted
          loop
          playsInline
          preload="metadata"
        />
      ) : poster ? (
        <img src={poster} alt="" className="aspect-[9/14] w-full object-cover" />
      ) : (
        <div className="flex aspect-[9/14] w-full items-center justify-center text-ash">
          <Icon name={hasVideo ? 'film' : 'film'} size={34} />
        </div>
      )}
      <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/90 to-transparent px-3 pb-2 pt-8">
        <span className="text-[11px] font-bold text-white/90">
          {reel.codec} · {reel.compressedSizeMB.toFixed(2)} MB
        </span>
        <span className="flex items-center gap-1 text-[11px] font-bold tabular-nums text-white/80">
          <Icon name="play" size={11} /> {formatCompact(reel.views)}
        </span>
      </div>
    </div>
  );
}

function renderReelPoster(reel: ZeroReel): string {
  // Deterministic monochrome poster derived from the reel identity.
  const h = Array.from(reel.id).reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7);
  const seed = Math.abs(h);
  const bars: string[] = [];
  for (let i = 0; i < 5; i++) {
    const v = (seed >> (i * 3)) & 0x7;
    const y = 20 + ((v * 37) % 60);
    const w = 6 + ((v * 13) % 20);
    bars.push(`<rect x="${8 + i * 20}" y="${y}" width="${w}" height="${100 - y - 10}" fill="#2a2a2a" rx="1"/>`);
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#0c0c0c"/>${bars.join('')}<ellipse cx="60" cy="60" rx="26" ry="30" fill="none" stroke="#4a4a4a" stroke-width="2.4"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function PostMedia({ post }: { post: ZeroPost }) {
  if (post.quotedReel) {
    return (
      <Link to="/reels" className="block">
        <MediaPreview reel={post.quotedReel} />
      </Link>
    );
  }
  return <PostImage url={post.imageUrl} />;
}

function PostImage({ url }: { url?: string }) {
  const resolved = useMediaUrl(url);
  if (!url) return null;
  if (!resolved) {
    return (
      <div className="mt-3 flex aspect-video max-h-96 w-full items-center justify-center rounded-2xl border border-hairline bg-charcoal text-muted">
        <Icon name="film" size={28} />
      </div>
    );
  }
  return (
    <div className="mt-3 overflow-hidden rounded-2xl border border-hairline bg-charcoal">
      <img src={resolved} alt="" className="max-h-96 w-full object-cover" loading="lazy" />
    </div>
  );
}
