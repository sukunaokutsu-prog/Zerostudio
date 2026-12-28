import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import type { ZeroReel } from '../types/zero';
import { Avatar } from '../components/Avatar';
import { Icon } from '../components/Icon';
import { CommentSheet } from '../components/CommentSheet';
import { ShareSheet } from '../components/ShareSheet';
import { EmptyState } from '../components/EmptyState';
import { ReelCanvas } from '../components/ReelCanvas';
import {
  useMesh,
  useSession,
  currentUsername,
  toggleReelLike,
  toggleReelDislike,
  registerReelShare,
  createReel,
  followState,
  toggleFollow,
  getProfile,
} from '../store/zeroStore';
import { rankReels, recordReelSignal, loadWeights, type ReelSignal } from '../fabric/ZeroRank';
import { persistMedia, useMediaUrl, resolveMedia } from '../lib/media';
import { prepareReelBlob } from '../fabric/fabric-blobs';
import { getReelVideo, renderReelPoster } from '../lib/reelVideo';
import { formatCompact, safeHaptic, clamp } from '../lib/format';
import { followingOf } from '../store/zeroStore';

export const Route = createFileRoute('/reels')({
  component: ReelsRoute,
});

function ReelsRoute() {
  const reels = useMesh((m) => m.reels);
  const profiles = useMesh((m) => m.profiles);
  const session = useSession();
  const navigate = useNavigate();
  const me = currentUsername();
  const following = useMemo(() => new Set(followingOf(me)), [me, profiles, reels]);
  const [ordered, setOrdered] = useState<ZeroReel[]>(reels);
  const [active, setActive] = useState(0);
  const [commentTarget, setCommentTarget] = useState<ZeroReel | null>(null);
  const [shareTarget, setShareTarget] = useState<ZeroReel | null>(null);
  const [hearts, setHearts] = useState<Array<{ id: number; x: number; y: number }>>([]);
  const [uploading, setUploading] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const containerRef = useRef<HTMLDivElement>(null);
  const watchStart = useRef<number>(Date.now());
  const watchedSec = useRef<number>(0);
  const fileRef = useRef<HTMLInputElement>(null);

  // ZeroRank re-ranking (runs locally, < 5 ms).
  useEffect(() => {
    const ranked = rankReels(reels, following, loadWeights());
    setOrdered(ranked);
  }, [reels, following]);

  const recordSwipe = useCallback(
    (index: number, watched: number) => {
      const reel = ordered[index];
      if (!reel) return;
      const completion = clamp(watched / Math.max(1, reel.durationSec), 0, 1);
      const signal: Partial<ReelSignal> & { reelId: string } = {
        reelId: reel.id,
        watchCompletion: completion,
        quickSkip: watched < 1.5,
      };
      recordReelSignal(signal);
      setOrdered((prev) => rankReels(prev, following, loadWeights()));
    },
    [ordered, following]
  );

  const onScroll = useCallback(() => {
    const node = containerRef.current;
    if (!node) return;
    const height = node.clientHeight || 1;
    const next = Math.round(node.scrollTop / height);
    if (next !== active) {
      recordSwipe(active, (Date.now() - watchStart.current) / 1000);
      watchStart.current = Date.now();
      setActive(next);
    }
  }, [active, recordSwipe]);

  useEffect(() => {
    watchStart.current = Date.now();
  }, [active]);

  // Warm the media registry for the next 2 Reels (resolves refs from cache/mesh).
  useEffect(() => {
    for (let i = active + 1; i <= Math.min(ordered.length - 1, active + 2); i++) {
      const reel = ordered[i];
      if (reel?.videoUrl) void resolveMedia(reel.videoUrl);
    }
  }, [active, ordered]);

  const like = (reel: ZeroReel, x?: number, y?: number) => {
    if (!reel.likedByMe) {
      toggleReelLike(reel.id);
      recordReelSignal({ reelId: reel.id, liked: true });
      void safeHaptic('heavy');
      if (x !== undefined && y !== undefined) {
        const id = Date.now() + Math.random();
        setHearts((prev) => [...prev, { id, x, y }]);
        setTimeout(() => setHearts((prev) => prev.filter((h) => h.id !== id)), 750);
      }
    }
  };

  const upload = async (file: File) => {
    setUploading(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const prepared = prepareReelBlob(file, bytes);
      const durationSec = await probeDuration(prepared.videoUrl);
      // Durable, content-addressed storage: the video survives restarts and
      // replicates to the mesh as retained chunks. No blob: URLs in state.
      const ref = await persistMedia(bytes, 'video');
      const reel = createReel({
        caption: 'Shot on-device · compressed with WebCodecs AV1/VP9 + Opus · RS(6+4) shards',
        videoUrl: ref,
        durationSec,
        codec: prepared.codec,
        originalSizeMB: prepared.originalSizeMB,
        compressedSizeMB: prepared.compressedSizeMB,
        chunksCount: prepared.chunksCount,
        tags: ['zero', 'upload'],
      });
      setOrdered((prev) => [reel, ...prev]);
      setActive(0);
      containerRef.current?.scrollTo({ top: 0, behavior: 'auto' });
      void safeHaptic('heavy');
    } finally {
      setUploading(false);
    }
  };

  if (ordered.length === 0) {
    return (
      <div className="flex h-dvh flex-col items-center justify-center bg-black">
        <EmptyState
          icon="reels"
          title="No Reels on the mesh yet"
          body="Be the first to publish a vertical Reel. It chunks into 64 KB BLAKE3 shards with RS(6+4) erasure coding."
        />
        <button
          onClick={() => fileRef.current?.click()}
          className="rounded-full bg-white px-6 py-3 font-display text-sm font-extrabold text-black"
        >
          Upload the first Reel
        </button>
      </div>
    );
  }

  return (
    <div className="relative h-dvh w-full bg-black">
      <div
        ref={containerRef}
        onScroll={onScroll}
        className="reels-container no-scrollbar h-dvh overflow-y-auto"
      >
        {ordered.map((reel, index) => (
          <ReelItem
            key={reel.id}
            reel={reel}
            index={index}
            active={index === active}
            me={me}
            expanded={!!expanded[reel.id]}
            onToggleExpand={() => setExpanded((prev) => ({ ...prev, [reel.id]: !prev[reel.id] }))}
            onLike={(x, y) => like(reel, x, y)}
            onDislike={() => {
              toggleReelDislike(reel.id);
              recordReelSignal({ reelId: reel.id, disliked: true });
              void safeHaptic('light');
            }}
            onComment={() => setCommentTarget(reel)}
            onShare={() => {
              registerReelShare(reel.id);
              recordReelSignal({ reelId: reel.id, shared: true });
              setShareTarget(reel);
            }}
            onFollow={() => {
              void safeHaptic('medium');
              toggleFollow(reel.author);
            }}
          />
        ))}
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void upload(file);
          e.target.value = '';
        }}
      />

      <button
        onClick={() => fileRef.current?.click()}
        disabled={uploading}
        className="safe-top absolute right-4 top-16 z-30 flex items-center gap-2 rounded-full border border-white/30 bg-black/70 px-4 py-2.5 text-xs font-extrabold text-white backdrop-blur-md transition hover:bg-white hover:text-black disabled:opacity-50"
      >
        <Icon name="camera" size={16} />
        {uploading ? 'Encoding…' : 'Upload Reel'}
      </button>

      {hearts.map((heart) => (
        <span
          key={heart.id}
          className="pointer-events-none absolute z-40 animate-heart-pop text-white"
          style={{ left: heart.x, top: heart.y }}
        >
          <Icon name="heartSolid" size={88} strokeWidth={1.4} />
        </span>
      ))}

      <CommentSheet open={!!commentTarget} onClose={() => setCommentTarget(null)} target={commentTarget} />
      <ShareSheet
        open={!!shareTarget}
        onClose={() => setShareTarget(null)}
        target={shareTarget ? { kind: 'reel', reel: shareTarget } : null}
      />
      <button
        onClick={() => navigate({ to: '/home' })}
        aria-label="Back to home"
        className="safe-top absolute left-4 top-16 z-30 rounded-full border border-white/30 bg-black/70 p-2.5 text-white backdrop-blur-md"
      >
        <Icon name="home" size={18} />
      </button>
    </div>
  );
}

function ReelItem({
  reel,
  index,
  active,
  me,
  expanded,
  onToggleExpand,
  onLike,
  onDislike,
  onComment,
  onShare,
  onFollow,
}: {
  reel: ZeroReel;
  index: number;
  active: boolean;
  me: string;
  expanded: boolean;
  onToggleExpand: () => void;
  onLike: (x?: number, y?: number) => void;
  onDislike: () => void;
  onComment: () => void;
  onShare: () => void;
  onFollow: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const resolved = useMediaUrl(reel.videoUrl);
  const [videoUrl, setVideoUrl] = useState<string>('');
  const [poster] = useState(() => reel.posterUrl ?? (reel.videoUrl ? undefined : renderReelPoster(reel)));

  useEffect(() => {
    setVideoUrl(resolved ?? '');
  }, [resolved]);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const lastTap = useRef(0);
  const profile = getProfile(reel.author);
  const follow = followState(me, reel.author);
  const isMe = me === reel.author;

  useEffect(() => {
    if (active && !reel.videoUrl) {
      let alive = true;
      void getReelVideo(reel).then((url) => {
        if (alive && url) setVideoUrl(url);
      });
      return () => {
        alive = false;
      };
    }
  }, [active, reel]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !active) {
      video?.pause();
      return;
    }
    video.currentTime = 0;
    setProgress(0);
    video.play().then(() => setPaused(false)).catch(() => setPaused(true));
    return () => {
      video.pause();
    };
  }, [active, videoUrl]);

  useEffect(() => {
    if (!active || videoUrl) return;
    let raf = 0;
    const start = performance.now();
    const loop = () => {
      const t = (performance.now() - start) / 1000;
      setProgress(clamp(t / Math.max(1, reel.durationSec), 0, 1));
      if (t < reel.durationSec) raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [active, videoUrl, reel.durationSec]);

  const handleTap = (event: React.PointerEvent<HTMLDivElement>) => {
    const now = Date.now();
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    if (now - lastTap.current < 280) {
      onLike(x, y);
      lastTap.current = 0;
    } else {
      lastTap.current = now;
      setTimeout(() => {
        if (lastTap.current && Date.now() - lastTap.current >= 270) {
          setPaused((p) => {
            const next = !p;
            const video = videoRef.current;
            if (video) {
              if (next) video.pause();
              else video.play().catch(() => {});
            }
            return next;
          });
        }
      }, 280);
    }
  };

  return (
    <section className="reel-item relative h-dvh w-full overflow-hidden bg-black">
      <div className="absolute inset-0" onPointerDown={handleTap}>
        {active && videoUrl ? (
          <video
            ref={videoRef}
            src={videoUrl}
            poster={poster}
            className="reel-video h-full w-full object-cover"
            loop
            muted
            playsInline
            onTimeUpdate={(e) => {
              const v = e.currentTarget;
              if (v.duration) setProgress(clamp(v.currentTime / v.duration, 0, 1));
            }}
          />
        ) : (
          <div className="h-full w-full">
            <ReelCanvas reel={reel} playing={active} />
          </div>
        )}
      </div>

      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/60 via-transparent to-black/80" />

      <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-4 pb-6">
        <div className="min-w-0 flex-1">
          <button
            onClick={() => {}}
            className="flex items-center gap-2"
          >
            <Avatar src={reel.authorAvatar} username={reel.author} size={38} ring />
            <span className="font-display text-[15px] font-extrabold text-white">@{reel.author}</span>
            {profile?.privacy === 'private' ? <Icon name="lock" size={12} className="text-white/70" /> : null}
          </button>
          <p
            onClick={onToggleExpand}
            className={`mt-2 whitespace-pre-wrap text-[13px] leading-snug text-white/85 ${
              expanded ? '' : 'line-clamp-2'
            }`}
          >
            {reel.caption}
          </p>
          <div className="mt-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-white/60">
            <Icon name="film" size={12} />
            {reel.codec} · {reel.compressedSizeMB.toFixed(2)} MB · {reel.chunksCount} shards · {reel.erasureScheme}
          </div>
          <div className="mt-3 h-0.5 w-full overflow-hidden rounded-full bg-white/15">
            <div className="h-full bg-white transition-[width] duration-100" style={{ width: `${progress * 100}%` }} />
          </div>
        </div>

        <div className="flex w-16 shrink-0 flex-col items-center gap-4 pb-1">
          <div className="relative">
            <Avatar src={reel.authorAvatar} username={reel.author} size={44} ring />
            {!isMe ? (
              <button
                onClick={onFollow}
                aria-label={follow === 'following' ? 'Following' : 'Follow'}
                className={`absolute -bottom-2 left-1/2 flex h-5 w-5 -translate-x-1/2 items-center justify-center rounded-full transition ${
                  follow === 'following' ? 'bg-strong text-white' : 'bg-white text-black'
                }`}
              >
                <Icon name={follow === 'following' ? 'check' : 'plus'} size={12} strokeWidth={3} />
              </button>
            ) : null}
          </div>
          <RailAction
            icon={reel.likedByMe ? 'heartSolid' : 'heart'}
            count={reel.likes}
            label="Like"
            active={reel.likedByMe}
            onClick={() => onLike()}
          />
          <RailAction
            icon="thumbsDown"
            count={reel.dislikes}
            label="Dislike"
            active={reel.dislikedByMe}
            onClick={onDislike}
          />
          <RailAction icon="comment" count={reel.commentsCount} label="Comments" onClick={onComment} />
          <RailAction icon="share" count={reel.shares} label="Share" onClick={onShare} />
        </div>
      </div>

      {paused && videoUrl ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="rounded-full bg-black/60 p-5 text-white">
            <Icon name="play" size={34} />
          </span>
        </div>
      ) : null}
      <span className="absolute right-4 top-24 text-[10px] font-bold tabular-nums text-white/40">
        {String(index + 1).padStart(2, '0')}
      </span>
    </section>
  );
}

function RailAction({
  icon,
  count,
  label,
  active,
  onClick,
}: {
  icon: Parameters<typeof Icon>[0]['name'];
  count: number;
  label: string;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={() => {
        void safeHaptic('light');
        onClick();
      }}
      aria-label={label}
      className={`flex flex-col items-center gap-1 transition active:scale-90 ${active ? 'text-white' : 'text-white/85'}`}
    >
      <Icon name={icon} size={26} strokeWidth={active ? 2.6 : 2.1} />
      <span className="text-[11px] font-extrabold tabular-nums">{formatCompact(count)}</span>
    </button>
  );
}

function probeDuration(url: string): Promise<number> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.onloadedmetadata = () => resolve(Number.isFinite(video.duration) ? Math.round(video.duration) : 15);
    video.onerror = () => resolve(15);
    video.src = url;
    setTimeout(() => resolve(15), 4000);
  });
}
