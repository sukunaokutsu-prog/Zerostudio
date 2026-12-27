import { useState } from 'react';
import type { ZeroPost, ZeroReel } from '../types/zero';
import { Sheet } from './Sheet';
import { Avatar } from './Avatar';
import { Icon } from './Icon';
import { useSession, useMesh, sendMessage, repostPost, createPost, registerReelShare } from '../store/zeroStore';
import { copyText, safeHaptic } from '../lib/format';
import { threadIdFor } from '../lib/id';

type ShareTarget = { kind: 'post'; post: ZeroPost } | { kind: 'reel'; reel: ZeroReel };

export function ShareSheet({
  open,
  onClose,
  target,
}: {
  open: boolean;
  onClose: () => void;
  target: ShareTarget | null;
}) {
  const session = useSession();
  const threads = useMesh((m) => m.threads);
  const [sent, setSent] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  if (!target || !session) return null;

  const me = session.username;
  const myThreads = threads.filter((t) => t.peerUsername.toLowerCase() !== me);
  const label = target.kind === 'post' ? 'post' : 'Reel';

  const sendTo = async (peer: string) => {
    if (target.kind === 'reel') {
      await sendMessage({ peer, sharedReelId: target.reel.id, text: '' });
      registerReelShare(target.reel.id);
    } else {
      await sendMessage({ peer, text: `Shared a ${label} from @${target.post.author}: ${target.post.content.slice(0, 120)}` });
    }
    setSent((prev) => [...prev, peer]);
    void safeHaptic('medium');
    onClose();
  };

  const repost = () => {
    if (target.kind === 'post') {
      repostPost(target.post.id);
    } else {
      createPost(`Reposted a Reel from @${target.reel.author}`, undefined, target.reel);
      registerReelShare(target.reel.id);
    }
    void safeHaptic('heavy');
    onClose();
  };

  const copyLink = async () => {
    const id = target.kind === 'post' ? target.post.id : target.reel.id;
    const ok = await copyText(`${location.origin}/zero/${target.kind}/${id}`);
    setCopied(ok);
    void safeHaptic('light');
    if (ok) setTimeout(onClose, 900);
  };

  return (
    <Sheet open={open} onClose={onClose} title={`Share ${label}`}>
      <div className="mb-4 flex items-center gap-3 rounded-2xl border border-hairline bg-black p-3">
        <Icon name={target.kind === 'post' ? 'quote' : 'reels'} size={20} className="text-ash" />
        <p className="line-clamp-2 text-[13px] font-medium text-white/90">
          {target.kind === 'post' ? target.post.content : target.reel.caption}
        </p>
      </div>

      <span className="mb-2 block text-xs font-bold uppercase tracking-widest text-ash">
        Send to a DM
      </span>
      {myThreads.length === 0 ? (
        <p className="py-3 text-xs text-muted">No conversations yet — start one from a profile.</p>
      ) : (
        <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-2">
          {myThreads.map((thread) => (
            <button
              key={thread.id}
              onClick={() => void sendTo(thread.peerUsername)}
              disabled={sent.includes(thread.peerUsername)}
              className="flex w-20 shrink-0 flex-col items-center gap-1.5 rounded-xl border border-hairline bg-black p-2.5 transition hover:border-white disabled:opacity-50"
            >
              <Avatar src={thread.peerAvatar} username={thread.peerUsername} size={38} />
              <span className="w-full truncate text-center text-[10px] font-bold text-ash">
                @{thread.peerUsername}
              </span>
              {sent.includes(thread.peerUsername) ? (
                <Icon name="check" size={13} className="text-white" />
              ) : null}
            </button>
          ))}
        </div>
      )}

      <div className="mt-4 space-y-2">
        <button
          onClick={repost}
          className="flex w-full items-center gap-3 rounded-2xl border border-hairline bg-black p-3.5 text-left transition hover:border-white"
        >
          <Icon name="repost" size={19} className="text-white" />
          <span className="flex-1">
            <span className="block text-sm font-bold text-white">Repost to timeline</span>
            <span className="block text-[11px] text-ash">Publish to your followers instantly</span>
          </span>
        </button>
        <button
          onClick={() => void copyLink()}
          className="flex w-full items-center gap-3 rounded-2xl border border-hairline bg-black p-3.5 text-left transition hover:border-white"
        >
          <Icon name={copied ? 'check' : 'link'} size={19} className="text-white" />
          <span className="flex-1">
            <span className="block text-sm font-bold text-white">{copied ? 'Link copied' : 'Copy link'}</span>
            <span className="block text-[11px] text-ash">zero://{target.kind}/{target.kind === 'post' ? target.post.id : target.reel.id}</span>
          </span>
        </button>
      </div>
    </Sheet>
  );
}
