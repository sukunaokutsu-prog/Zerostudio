import { useMemo, useState } from 'react';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { Avatar } from '../components/Avatar';
import { Icon } from '../components/Icon';
import { PostCard } from '../components/PostCard';
import { CommentSheet } from '../components/CommentSheet';
import { ShareSheet } from '../components/ShareSheet';
import { EmptyState } from '../components/EmptyState';
import { useMesh } from '../store/zeroStore';
import { safeHaptic } from '../lib/format';
import type { ZeroPost } from '../types/zero';

export const Route = createFileRoute('/search')({
  component: SearchRoute,
});

function SearchRoute() {
  const mesh = useMesh((m) => m);
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [commentTarget, setCommentTarget] = useState<ZeroPost | null>(null);
  const [shareTarget, setShareTarget] = useState<ZeroPost | null>(null);
  const q = query.trim().toLowerCase();

  const profiles = useMemo(
    () =>
      q
        ? Object.values(mesh.profiles)
            .filter(
              (p) =>
                p.username.includes(q) ||
                p.displayName.toLowerCase().includes(q) ||
                p.bio.toLowerCase().includes(q)
            )
            .slice(0, 8)
        : [],
    [mesh.profiles, q]
  );
  const posts = useMemo(
    () =>
      q
        ? mesh.posts
            .filter(
              (p) =>
                p.content.toLowerCase().includes(q) ||
                p.author.includes(q) ||
                p.authorDisplayName.toLowerCase().includes(q)
            )
            .sort((a, b) => b.createdAt - a.createdAt)
            .slice(0, 30)
        : [],
    [mesh.posts, q]
  );

  return (
    <div className="pb-6">
      <div className="sticky top-14 z-30 border-b border-hairline bg-black/95 px-4 py-3 backdrop-blur-md">
        <div className="flex items-center gap-2 rounded-full border border-hairline bg-charcoal px-4 py-2.5 focus-within:border-white">
          <Icon name="search" size={17} className="text-ash" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search handles, builders, posts…"
            autoCapitalize="none"
            autoCorrect="off"
            className="min-w-0 flex-1 bg-transparent text-sm text-white placeholder:text-muted focus:outline-none"
          />
          {query ? (
            <button onClick={() => setQuery('')} aria-label="Clear" className="text-ash hover:text-white">
              <Icon name="close" size={15} />
            </button>
          ) : null}
        </div>
      </div>

      {!q ? (
        <EmptyState
          icon="search"
          title="Search the mesh"
          body="Find builders by handle, or search post content. Handles are clean — no #1234 tags."
        />
      ) : (
        <>
          {profiles.length > 0 ? (
            <div className="border-b border-hairline py-2">
              <span className="block px-4 pb-1 text-[10px] font-bold uppercase tracking-widest text-ash">
                Builders
              </span>
              {profiles.map((profile) => (
                <button
                  key={profile.username}
                  onClick={() => {
                    void safeHaptic('light');
                    navigate({ to: '/profile/$username', params: { username: profile.username } });
                  }}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition hover:bg-charcoal"
                >
                  <Avatar src={profile.avatarCid} username={profile.username} size={38} />
                  <div className="min-w-0">
                    <div className="truncate font-display text-sm font-extrabold text-white">
                      {profile.displayName}
                    </div>
                    <div className="truncate text-xs text-ash">@{profile.username}</div>
                  </div>
                  {profile.privacy === 'private' ? <Icon name="lock" size={12} className="text-muted" /> : null}
                </button>
              ))}
            </div>
          ) : null}
          {posts.length > 0 ? (
            posts.map((post) => (
              <PostCard key={post.id} post={post} onComment={setCommentTarget} onShare={setShareTarget} />
            ))
          ) : profiles.length === 0 ? (
            <EmptyState icon="search" title="Nothing found" body={`No handles or posts match “${query}”.`} />
          ) : null}
        </>
      )}

      <CommentSheet open={!!commentTarget} onClose={() => setCommentTarget(null)} target={commentTarget} />
      <ShareSheet
        open={!!shareTarget}
        onClose={() => setShareTarget(null)}
        target={shareTarget ? { kind: 'post', post: shareTarget } : null}
      />
    </div>
  );
}
