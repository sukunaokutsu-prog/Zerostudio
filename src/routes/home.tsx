import { useEffect, useMemo, useRef, useState } from 'react';
import { createFileRoute } from '@tanstack/react-router';
import { PostCard } from '../components/PostCard';
import { CommentSheet } from '../components/CommentSheet';
import { ShareSheet } from '../components/ShareSheet';
import { Avatar } from '../components/Avatar';
import { Icon } from '../components/Icon';
import { EmptyState } from '../components/EmptyState';
import { useMesh, useSession, followingOf, currentUsername, recordView } from '../store/zeroStore';
import { safeHaptic } from '../lib/format';
import type { ZeroPost } from '../types/zero';

export const Route = createFileRoute('/home')({
  component: HomeRoute,
});

function HomeRoute() {
  const session = useSession();
  const posts = useMesh((m) => m.posts);
  const profiles = useMesh((m) => m.profiles);
  const [tab, setTab] = useState<'foryou' | 'following'>('foryou');
  const [commentTarget, setCommentTarget] = useState<ZeroPost | null>(null);
  const [shareTarget, setShareTarget] = useState<ZeroPost | null>(null);
  const me = currentUsername();
  const following = useMemo(() => new Set(followingOf(me)), [me, profiles, posts]);

  const visible = useMemo(() => {
    const sorted = [...posts].sort((a, b) => b.createdAt - a.createdAt);
    if (tab === 'following') {
      return sorted.filter((p) => following.has(p.author) || p.author === me);
    }
    // For You: chronological with a local affinity boost for followed authors.
    return sorted.sort((a, b) => {
      const aScore = (following.has(a.author) ? 1_000_000 : 0) + a.createdAt;
      const bScore = (following.has(b.author) ? 1_000_000 : 0) + b.createdAt;
      return bScore - aScore;
    });
  }, [posts, tab, following, me]);

  return (
    <div>
      <div className="sticky top-14 z-30 border-b border-hairline bg-black/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-xl">
          <TabButton active={tab === 'foryou'} onClick={() => setTab('foryou')} label="For You" />
          <TabButton active={tab === 'following'} onClick={() => setTab('following')} label="Following" />
        </div>
      </div>

      <button
        onClick={() => window.dispatchEvent(new CustomEvent('zero:compose'))}
        className="flex w-full items-center gap-3 border-b border-hairline px-4 py-3.5 text-left transition hover:bg-charcoal"
      >
        <Avatar src={null} username={session?.username ?? 'you'} size={40} />
        <span className="flex-1 rounded-full border border-hairline bg-black px-4 py-2.5 text-sm text-muted">
          Post to the mesh…
        </span>
        <span className="rounded-full bg-white px-3.5 py-1.5 text-[11px] font-extrabold text-black">Post</span>
      </button>

      <div>
        {visible.map((post) => (
          <ViewRecorder key={post.id} postId={post.id}>
            <PostCard post={post} onComment={setCommentTarget} onShare={setShareTarget} />
          </ViewRecorder>
        ))}
        {visible.length === 0 ? (
          <EmptyState
            icon="sparkles"
            title={tab === 'following' ? 'Your following feed is quiet' : 'The mesh is silent'}
            body={
              tab === 'following'
                ? 'Follow more builders to fill this feed with their posts and reposts.'
                : 'Publish the first post on ZERO-FABRIC. It replicates to 16 peers instantly.'
            }
          />
        ) : null}
      </div>

      <CommentSheet open={!!commentTarget} onClose={() => setCommentTarget(null)} target={commentTarget} />
      <ShareSheet
        open={!!shareTarget}
        onClose={() => setShareTarget(null)}
        target={shareTarget ? { kind: 'post', post: shareTarget } : null}
      />
    </div>
  );
}

function TabButton({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button
      onClick={() => {
        void safeHaptic('light');
        onClick();
      }}
      className={`relative flex-1 py-3.5 font-display text-[15px] font-extrabold transition ${
        active ? 'text-white' : 'text-ash hover:text-white'
      }`}
    >
      {label}
      <span
        className={`absolute inset-x-8 bottom-0 h-0.5 rounded-full bg-white transition-opacity ${
          active ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </button>
  );
}

function ViewRecorder({ postId, children }: { postId: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          recordView(postId);
          observer.disconnect();
        }
      },
      { threshold: 0.6 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [postId]);
  return <div ref={ref}>{children}</div>;
}
