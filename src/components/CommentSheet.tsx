import { useState } from 'react';
import type { ZeroPost, ZeroReel } from '../types/zero';
import { Sheet } from './Sheet';
import { CommentThread, ReplyInput } from './CommentThread';
import { GifPicker } from './GifPicker';
import { Icon } from './Icon';
import { useMesh, addComment } from '../store/zeroStore';

export function CommentSheet({
  open,
  onClose,
  target,
}: {
  open: boolean;
  onClose: () => void;
  target: ZeroPost | ZeroReel | null;
}) {
  const posts = useMesh((m) => m.posts);
  const reels = useMesh((m) => m.reels);
  const [showGifs, setShowGifs] = useState(false);
  if (!target) return null;

  const live = 'content' in target ? posts.find((p) => p.id === target.id) : reels.find((r) => r.id === target.id);
  const comments = live ? (('content' in target) ? (live as ZeroPost).comments : (live as ZeroReel).comments) : [];
  const caption = 'content' in target ? (target as ZeroPost).content : (target as ZeroReel).caption;

  return (
    <Sheet open={open} onClose={onClose} title="Comments">
      {caption ? (
        <p className="mb-4 line-clamp-3 border-l-2 border-white/30 pl-3 text-[13px] italic leading-snug text-ash">
          {caption}
        </p>
      ) : null}
      <CommentThread postId={target.id} comments={comments} />
      <div className="sticky bottom-0 mt-5 border-t border-hairline bg-charcoal pt-3">
        {showGifs ? (
          <div className="mb-2">
            <GifPicker
              onPick={(gifUrl) => {
                addComment(target.id, '', gifUrl);
                setShowGifs(false);
              }}
            />
          </div>
        ) : null}
        <div className="flex items-center gap-2">
          <div className="flex-1">
            <ReplyInput
              placeholder="Add a comment…"
              autoFocus={false}
              onSend={(text) => addComment(target.id, text)}
              onGif={() => setShowGifs(true)}
            />
          </div>
          <button
            onClick={() => setShowGifs((v) => !v)}
            aria-label="GIFs"
            className={`rounded-full border p-2.5 transition ${showGifs ? 'border-white text-white' : 'border-hairline text-ash hover:text-white'}`}
          >
            <Icon name="gif" size={18} />
          </button>
        </div>
      </div>
    </Sheet>
  );
}
