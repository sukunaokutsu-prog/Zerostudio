import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import type { ZeroPost, ZeroReel } from '../types/zero';
import { Icon } from './Icon';
import { formatCompact } from '../lib/format';
import { getReelVideo, renderReelPoster } from '../lib/reelVideo';

export function MediaPreview({ reel }: { reel: ZeroReel }) {
  const [videoUrl, setVideoUrl] = useState(reel.videoUrl);
  const [poster] = useState(() => reel.posterUrl ?? (reel.videoUrl ? undefined : renderReelPoster(reel)));

  useEffect(() => {
    let alive = true;
    if (!reel.videoUrl) {
      void getReelVideo(reel).then((url) => {
        if (alive && url) setVideoUrl(url);
      });
    }
    return () => {
      alive = false;
    };
  }, [reel]);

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
          <Icon name="film" size={34} />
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

export function PostMedia({ post }: { post: ZeroPost }) {
  if (post.quotedReel) {
    return (
      <Link to="/reels" className="block">
        <MediaPreview reel={post.quotedReel} />
      </Link>
    );
  }
  if (post.imageUrl) {
    return (
      <div className="mt-3 overflow-hidden rounded-2xl border border-hairline bg-charcoal">
        <img src={post.imageUrl} alt="" className="max-h-96 w-full object-cover" loading="lazy" />
      </div>
    );
  }
  return null;
}
