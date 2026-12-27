import { Link } from '@tanstack/react-router';
import type { ZeroPost } from '../types/zero';
import { Avatar } from './Avatar';
import { Icon } from './Icon';
import { PostMedia } from './MediaPreview';
import { formatCompact, formatRelativeTime, safeHaptic } from '../lib/format';
import { toggleLike, toggleDislike, repostPost, useSession, followState, toggleFollow, getProfile } from '../store/zeroStore';

export function PostCard({
  post,
  onComment,
  onShare,
}: {
  post: ZeroPost;
  onComment: (post: ZeroPost) => void;
  onShare: (post: ZeroPost) => void;
}) {
  const session = useSession();
  const author = getProfile(post.author);
  const isMe = session?.username === post.author;
  const follow = followState(session?.username ?? 'you', post.author);
  const verified = post.signature || post.author === 'void_arch';

  return (
    <article className="border-b border-hairline px-4 py-4 animate-fade-up">
      {post.repostedBy ? (
        <div className="mb-2 flex items-center gap-2 text-[11px] font-bold text-ash">
          <Icon name="repost" size={13} />
          <span>
            Reposted by <span className="text-white">@{post.repostedBy}</span>
          </span>
        </div>
      ) : null}
      <div className="flex gap-3">
        <Link to="/profile/$username" params={{ username: post.author }} className="shrink-0">
          <Avatar src={post.authorAvatar} username={post.author} size={42} />
        </Link>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <Link
              to="/profile/$username"
              params={{ username: post.author }}
              className="font-display text-[15px] font-extrabold text-white hover:underline"
            >
              {post.authorDisplayName || `@${post.author}`}
            </Link>
            {author?.privacy === 'private' ? <Icon name="lock" size={12} className="text-ash" /> : null}
            {verified ? <Icon name="verified" size={13} className="text-white" /> : null}
            <span className="text-[11px] font-semibold tabular-nums text-muted">
              · {formatRelativeTime(post.createdAt)}
            </span>
            {!isMe && session ? (
              <button
                onClick={() => {
                  void safeHaptic('light');
                  toggleFollow(post.author);
                }}
                className={`ml-auto rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold transition ${
                  follow === 'following'
                    ? 'border-strong text-ash'
                    : follow === 'requested'
                      ? 'border-hairline text-muted'
                      : 'border-white text-white'
                }`}
              >
                {follow === 'following' ? 'Following' : follow === 'requested' ? 'Requested' : 'Follow'}
              </button>
            ) : null}
          </div>
          {post.content ? (
            <p className="mt-1 whitespace-pre-wrap break-words text-[14px] leading-relaxed text-white/95">
              {post.content}
            </p>
          ) : null}
          <PostMedia post={post} />
          <div className="mt-3 flex items-center justify-between border-t border-hairline pt-2.5">
            <Action
              icon="comment"
              count={post.commentsCount}
              label="Comment"
              onClick={() => {
                void safeHaptic('light');
                onComment(post);
              }}
            />
            <Action
              icon="repost"
              count={post.reposts}
              label="Repost"
              active={post.repostedByMe}
              onClick={() => {
                void safeHaptic('medium');
                repostPost(post.id);
              }}
            />
            <Action
              icon={post.likedByMe ? 'heartSolid' : 'heart'}
              count={post.likes}
              label="Like"
              active={post.likedByMe}
              onClick={() => {
                void safeHaptic('medium');
                toggleLike(post.id);
              }}
            />
            <Action
              icon="thumbsDown"
              count={post.dislikes}
              label="Dislike"
              active={post.dislikedByMe}
              onClick={() => {
                void safeHaptic('light');
                toggleDislike(post.id);
              }}
            />
            <div className="flex items-center gap-1.5 text-muted" title="Verified unique views">
              <Icon name="eye" size={17} />
              <span className="text-[12px] font-bold tabular-nums">{formatCompact(post.views)}</span>
            </div>
            <button
              onClick={() => {
                void safeHaptic('light');
                onShare(post);
              }}
              aria-label="Share"
              className="p-1.5 text-muted transition hover:text-white"
            >
              <Icon name="share" size={17} />
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}

function Action({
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
      onClick={onClick}
      aria-label={label}
      className={`flex items-center gap-1.5 rounded-full p-1.5 transition active:scale-90 ${
        active ? 'text-white' : 'text-muted hover:text-white'
      }`}
    >
      <Icon name={icon} size={17} />
      <span className="text-[12px] font-bold tabular-nums">{formatCompact(count)}</span>
    </button>
  );
}
