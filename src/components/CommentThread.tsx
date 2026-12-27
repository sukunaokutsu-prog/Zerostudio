import { useState } from 'react';
import type { ZeroComment } from '../types/zero';
import { Avatar } from './Avatar';
import { Icon } from './Icon';
import { formatRelativeTime, formatCompact, safeHaptic } from '../lib/format';
import { toggleCommentLike, addComment } from '../store/zeroStore';
import { GIF_LIBRARY } from '../lib/gifs';

export function CommentThread({
  postId,
  comments,
  depth = 0,
}: {
  postId: string;
  comments: ZeroComment[];
  depth?: number;
}) {
  const [replyTo, setReplyTo] = useState<ZeroComment | null>(null);
  if (comments.length === 0) {
    return (
      <p className="py-4 text-center text-xs font-semibold text-muted">
        No comments yet. Start the thread.
      </p>
    );
  }
  return (
    <div className={depth > 0 ? 'mt-3 space-y-3 border-l border-hairline pl-3' : 'space-y-4'}>
      {comments.map((comment) => (
        <CommentRow
          key={comment.id}
          postId={postId}
          comment={comment}
          depth={depth}
          replyTo={replyTo}
          setReplyTo={setReplyTo}
        />
      ))}
    </div>
  );
}

function CommentRow({
  postId,
  comment,
  depth,
  replyTo,
  setReplyTo,
}: {
  postId: string;
  comment: ZeroComment;
  depth: number;
  replyTo: ZeroComment | null;
  setReplyTo: (c: ZeroComment | null) => void;
}) {
  const isReplying = replyTo?.id === comment.id;
  return (
    <div className="animate-fade-up">
      <div className="flex gap-2.5">
        <Avatar src={comment.authorAvatar} username={comment.author} size={30} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-display text-[13px] font-extrabold text-white">@{comment.author}</span>
            <span className="text-[10px] font-semibold tabular-nums text-muted">
              {formatRelativeTime(comment.createdAt)}
            </span>
          </div>
          {comment.text ? (
            <p className="mt-0.5 whitespace-pre-wrap break-words text-[13px] leading-snug text-white/90">
              {comment.text}
            </p>
          ) : null}
          {comment.gifUrl ? (
            <img
              src={comment.gifUrl}
              alt="GIF"
              className="mt-1.5 max-h-36 rounded-xl border border-hairline object-cover"
            />
          ) : null}
          <div className="mt-1.5 flex items-center gap-4">
            <button
              onClick={() => {
                void safeHaptic('light');
                toggleCommentLike(postId, comment.id);
              }}
              className={`flex items-center gap-1 text-[11px] font-bold tabular-nums transition ${
                comment.likedByMe ? 'text-white' : 'text-muted hover:text-white'
              }`}
            >
              <Icon name={comment.likedByMe ? 'heartSolid' : 'heart'} size={13} />
              {formatCompact(comment.likes)}
            </button>
            {depth < 2 ? (
              <button
                onClick={() => {
                  void safeHaptic('light');
                  setReplyTo(isReplying ? null : comment);
                }}
                className="text-[11px] font-bold text-muted transition hover:text-white"
              >
                Reply
              </button>
            ) : null}
          </div>
          {isReplying ? (
            <ReplyInput
              placeholder={`Reply to @${comment.author}`}
              onSend={(text, gifUrl) => {
                addComment(postId, text, gifUrl, comment.id);
                setReplyTo(null);
              }}
              onGif={(gifUrl) => {
                addComment(postId, '', gifUrl, comment.id);
                setReplyTo(null);
              }}
            />
          ) : null}
        </div>
      </div>
      {comment.replies?.length ? (
        <div className="ml-4 mt-3">
          <CommentThread postId={postId} comments={comment.replies} depth={depth + 1} />
        </div>
      ) : null}
    </div>
  );
}

export function ReplyInput({
  placeholder,
  onSend,
  onGif,
  autoFocus = true,
}: {
  placeholder: string;
  onSend: (text: string, gifUrl?: string) => void;
  onGif?: (gifUrl: string) => void;
  autoFocus?: boolean;
}) {
  const [text, setText] = useState('');
  const [showGifs, setShowGifs] = useState(false);
  const submit = () => {
    const trimmed = text.trim();
    if (!trimmed) return;
    onSend(trimmed);
    setText('');
  };
  return (
    <div className="mt-2">
      <div className="flex items-center gap-2 rounded-xl border border-hairline bg-black px-3 py-2 focus-within:border-white">
        <input
          autoFocus={autoFocus}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder={placeholder}
          className="min-w-0 flex-1 bg-transparent text-[13px] text-white placeholder:text-muted focus:outline-none"
        />
        {onGif ? (
          <button
            onClick={() => setShowGifs((v) => !v)}
            aria-label="Add GIF"
            className={`p-1 ${showGifs ? 'text-white' : 'text-ash hover:text-white'}`}
          >
            <Icon name="gif" size={17} />
          </button>
        ) : null}
        <button
          onClick={submit}
          aria-label="Send reply"
          className="p-1 text-ash transition hover:text-white"
        >
          <Icon name="send" size={16} />
        </button>
      </div>
      {showGifs && onGif ? (
        <div className="mt-2 rounded-xl border border-hairline bg-charcoal p-2">
          <GifGrid onPick={onGif} />
        </div>
      ) : null}
    </div>
  );
}

function GifGrid({ onPick }: { onPick: (url: string) => void }) {
  return (
    <div className="grid grid-cols-3 gap-1.5">
      {GIF_LIBRARY.map((gif) => (
        <button
          key={gif.id}
          onClick={() => onPick(gif.url)}
          className="aspect-[12/7] overflow-hidden rounded-lg border border-hairline bg-black hover:border-white"
        >
          <img src={gif.url} alt={gif.label} className="h-full w-full object-cover" loading="lazy" />
        </button>
      ))}
    </div>
  );
}
