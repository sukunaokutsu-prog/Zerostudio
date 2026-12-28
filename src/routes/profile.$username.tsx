import { useMemo, useRef, useState } from 'react';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { Avatar } from '../components/Avatar';
import { Icon } from '../components/Icon';
import { PostCard } from '../components/PostCard';
import { CommentSheet } from '../components/CommentSheet';
import { ShareSheet } from '../components/ShareSheet';
import { PfpCropper } from '../components/PfpCropper';
import { Sheet } from '../components/Sheet';
import { MediaPreview } from '../components/MediaPreview';
import { Stat } from '../components/Stat';
import { EmptyState } from '../components/EmptyState';
import {
  useMesh,
  useSession,
  getProfile,
  followState,
  toggleFollow,
  followersOf,
  followingOf,
  approveFollowRequest,
  declineFollowRequest,
  updateProfile,
} from '../store/zeroStore';
import { fileToDataUrl } from '../lib/id';
import { persistMediaDataUrl } from '../lib/media';
import { formatCompact, safeHaptic } from '../lib/format';
import type { ZeroPost } from '../types/zero';

export const Route = createFileRoute('/profile/$username')({
  component: ProfileRoute,
});

function ProfileRoute() {
  const { username } = Route.useParams();
  const navigate = useNavigate();
  const session = useSession();
  const mesh = useMesh((m) => m);
  const me = session?.username ?? 'you';
  const profile = getProfile(username);
  const [tab, setTab] = useState<'posts' | 'reels'>('posts');
  const [editOpen, setEditOpen] = useState(false);
  const [cropOpen, setCropOpen] = useState(false);
  const [cropSource, setCropSource] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState(profile?.displayName ?? '');
  const [bio, setBio] = useState(profile?.bio ?? '');
  const [commentTarget, setCommentTarget] = useState<ZeroPost | null>(null);
  const [shareTarget, setShareTarget] = useState<ZeroPost | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const posts = useMemo(
    () => mesh.posts.filter((p) => p.author === username.toLowerCase()).sort((a, b) => b.createdAt - a.createdAt),
    [mesh.posts, username]
  );
  const reels = useMemo(
    () => mesh.reels.filter((r) => r.author === username.toLowerCase()).sort((a, b) => b.createdAt - a.createdAt),
    [mesh.reels, username]
  );
  const followers = useMemo(() => followersOf(username), [mesh.social, username]);
  const following = useMemo(() => followingOf(username), [mesh.social, username]);
  const follow = followState(me, username);
  const isMe = me === username.toLowerCase();
  const locked = profile?.privacy === 'private' && !isMe && follow !== 'following';
  const incomingRequest = useMemo(
    () => mesh.social[`${username.toLowerCase()}:${me}`] === 'requested',
    [mesh.social, username, me]
  );

  if (!profile) {
    return (
      <EmptyState
        icon="user"
        title={`@${username} not found`}
        body="This handle is not claimed on the ZERO-FABRIC mesh yet."
        action={
          <button
            onClick={() => navigate({ to: '/home' })}
            className="rounded-full bg-white px-5 py-2.5 text-sm font-extrabold text-black"
          >
            Back home
          </button>
        }
      />
    );
  }

  const uploadPfp = async (file: File) => {
    const dataUrl = await fileToDataUrl(file);
    setCropSource(dataUrl);
    setCropOpen(true);
  };

  const saveProfile = () => {
    updateProfile({ displayName: displayName.trim() || profile.displayName, bio: bio.trim() });
    setEditOpen(false);
    void safeHaptic('medium');
  };

  return (
    <div className="pb-6">
      <div className="relative border-b border-hairline px-4 pb-5 pt-5">
        <div className="flex items-start gap-4">
          <Avatar src={profile.avatarCid} username={profile.username} size={84} ring />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h1 className="truncate font-display text-2xl font-extrabold tracking-tight text-white">
                {profile.displayName || profile.username.toUpperCase()}
              </h1>
              {profile.privacy === 'private' ? <Icon name="lock" size={15} className="shrink-0 text-ash" /> : null}
            </div>
            <p className="text-sm font-semibold text-ash">@{profile.username}</p>
            {profile.bio ? (
              <p className="mt-2 whitespace-pre-wrap text-[13px] leading-snug text-white/85">{profile.bio}</p>
            ) : null}
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-bold text-ash">
              <span>
                <span className="text-white">{followers.length}</span> Followers
              </span>
              <span>
                <span className="text-white">{following.length}</span> Following
              </span>
              <span className="flex items-center gap-1">
                <Icon name="verified" size={11} className="text-white" />
                <span className="text-white">{formatCompact(profile.totalViews)}</span> Verified views
              </span>
            </div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-5 gap-2 rounded-2xl border border-hairline bg-charcoal py-3">
          <Stat value={String(posts.length)} label="Posts" />
          <Stat value={String(reels.length)} label="Reels" />
          <Stat value={formatCompact(profile.followersCount)} label="Followers" />
          <Stat value={formatCompact(profile.followingCount)} label="Following" />
          <Stat value={formatCompact(profile.totalViews)} label="Views" />
        </div>

        <div className="mt-4 flex gap-2">
          {isMe ? (
            <>
              <button
                onClick={() => {
                  setDisplayName(profile.displayName);
                  setBio(profile.bio);
                  setEditOpen(true);
                }}
                className="flex-1 rounded-full border border-strong py-2.5 text-[13px] font-extrabold text-white transition hover:border-white"
              >
                Edit profile
              </button>
              <button
                onClick={() => fileRef.current?.click()}
                className="flex-1 rounded-full border border-strong py-2.5 text-[13px] font-extrabold text-white transition hover:border-white"
              >
                Change PFP
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void uploadPfp(file);
                  e.target.value = '';
                }}
              />
            </>
          ) : (
            <>
              <button
                onClick={() => {
                  void safeHaptic('medium');
                  toggleFollow(profile.username);
                }}
                className={`flex-1 rounded-full py-2.5 text-[13px] font-extrabold transition active:scale-[0.98] ${
                  follow === 'following'
                    ? 'border border-strong text-white'
                    : follow === 'requested'
                      ? 'border border-hairline text-ash'
                      : 'bg-white text-black'
                }`}
              >
                {follow === 'following' ? 'Following' : follow === 'requested' ? 'Requested' : 'Follow'}
              </button>
              <button
                onClick={() => {
                  void safeHaptic('light');
                  navigate({
                    to: '/messages/$threadId',
                    params: { threadId: `thread-${[me, profile.username].sort().join('-')}` },
                  });
                }}
                className="flex-1 rounded-full border border-strong py-2.5 text-[13px] font-extrabold text-white transition hover:border-white"
              >
                Message
              </button>
            </>
          )}
        </div>

        {incomingRequest ? (
          <div className="mt-3 flex items-center gap-2 rounded-2xl border border-hairline bg-charcoal p-3">
            <Icon name="shield" size={16} className="text-white" />
            <span className="flex-1 text-xs font-bold text-white">
              @{profile.username} follows you — approve to open their private feed.
            </span>
            <button
              onClick={() => approveFollowRequest(profile.username)}
              className="rounded-full bg-white px-3 py-1.5 text-[11px] font-extrabold text-black"
            >
              Approve
            </button>
            <button
              onClick={() => declineFollowRequest(profile.username)}
              className="rounded-full border border-strong px-3 py-1.5 text-[11px] font-extrabold text-ash"
            >
              Decline
            </button>
          </div>
        ) : null}
        {locked ? (
          <p className="mt-3 flex items-center justify-center gap-2 rounded-2xl border border-hairline bg-charcoal py-3 text-xs font-bold text-ash">
            <Icon name="lock" size={14} /> Private account — follow to see posts and Reels.
          </p>
        ) : null}
      </div>

      <div className="sticky top-14 z-30 flex border-b border-hairline bg-black/95 backdrop-blur-md">
        <button
          onClick={() => setTab('posts')}
          className={`flex-1 py-3 font-display text-[15px] font-extrabold ${tab === 'posts' ? 'text-white' : 'text-ash'}`}
        >
          Posts
        </button>
        <button
          onClick={() => setTab('reels')}
          className={`flex-1 py-3 font-display text-[15px] font-extrabold ${tab === 'reels' ? 'text-white' : 'text-ash'}`}
        >
          Reels
        </button>
      </div>

      {tab === 'posts' ? (
        posts.length === 0 ? (
          <EmptyState icon="quote" title="No posts yet" body={`@${profile.username} has not published yet.`} />
        ) : (
          posts.map((post) => (
            <PostCard key={post.id} post={post} onComment={setCommentTarget} onShare={setShareTarget} />
          ))
        )
      ) : reels.length === 0 ? (
        <EmptyState icon="reels" title="No Reels yet" body={`@${profile.username} has not published a Reel.`} />
      ) : (
        <div className="grid grid-cols-2 gap-2 p-3">
          {reels.map((reel) => (
            <button
              key={reel.id}
              onClick={() => navigate({ to: '/reels' })}
              className="relative overflow-hidden rounded-2xl border border-hairline bg-black text-left"
            >
              <MediaPreview reel={reel} />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent p-2">
                <p className="line-clamp-2 text-[11px] font-bold text-white">{reel.caption}</p>
                <p className="mt-0.5 flex items-center gap-1 text-[10px] font-bold tabular-nums text-white/70">
                  <Icon name="heart" size={10} /> {formatCompact(reel.likes)}
                  <Icon name="comment" size={10} className="ml-1" /> {formatCompact(reel.commentsCount)}
                </p>
              </div>
            </button>
          ))}
        </div>
      )}

      <PfpCropper
        open={cropOpen}
        onClose={() => setCropOpen(false)}
        imageUrl={cropSource}
        onCropped={(dataUrl) => {
          void (async () => {
            const ref = await persistMediaDataUrl(dataUrl);
            updateProfile({ avatarCid: ref });
            void safeHaptic('heavy');
          })();
        }}
      />

      <Sheet open={editOpen} onClose={() => setEditOpen(false)} title="Edit profile">
        <div className="space-y-3">
          <label className="block">
            <span className="mb-1.5 block text-xs font-bold uppercase tracking-widest text-ash">Display name</span>
            <input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full rounded-2xl border border-hairline bg-black px-4 py-3 text-sm text-white focus:border-white focus:outline-none"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-bold uppercase tracking-widest text-ash">Bio</span>
            <textarea
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              rows={4}
              className="w-full resize-none rounded-2xl border border-hairline bg-black px-4 py-3 text-sm text-white focus:border-white focus:outline-none"
            />
          </label>
          <button
            onClick={saveProfile}
            className="w-full rounded-full bg-white py-3 text-sm font-extrabold text-black"
          >
            Save profile
          </button>
        </div>
      </Sheet>

      <CommentSheet open={!!commentTarget} onClose={() => setCommentTarget(null)} target={commentTarget} />
      <ShareSheet
        open={!!shareTarget}
        onClose={() => setShareTarget(null)}
        target={shareTarget ? { kind: 'post', post: shareTarget } : null}
      />
    </div>
  );
}
