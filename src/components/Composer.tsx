import { useState } from 'react';
import { Sheet } from './Sheet';
import { Avatar } from './Avatar';
import { Icon } from './Icon';
import { useSession, createPost } from '../store/zeroStore';
import { persistMediaDataUrl } from '../lib/media';
import { compressImageToWebP } from '../fabric/fabric-blobs';
import { fileToDataUrl } from '../lib/id';
import { safeHaptic } from '../lib/format';

export function Composer({
  open,
  onClose,
  onPublished,
}: {
  open: boolean;
  onClose: () => void;
  onPublished?: () => void;
}) {
  const session = useSession();
  const [text, setText] = useState('');
  const [image, setImage] = useState<string | null>(null);
  const [imageName, setImageName] = useState<string>('');
  const [busy, setBusy] = useState(false);
  if (!session) return null;

  const publish = async () => {
    if (!text.trim() && !image) return;
    setBusy(true);
    try {
      let ref: string | undefined;
      if (image) ref = await persistMediaDataUrl(image);
      createPost(text.trim(), ref);
      setText('');
      setImage(null);
      setImageName('');
      void safeHaptic('heavy');
      onPublished?.();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const attach = async (file: File) => {
    try {
      const compressed = await compressImageToWebP(file, 1080, 0.8, 400);
      setImage(compressed.dataUrl);
      setImageName(`${file.name} · ${compressed.sizeKB} KB WebP`);
    } catch {
      setImage(await fileToDataUrl(file));
      setImageName(file.name);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="New post">
      <div className="flex gap-3">
        <Avatar src={null} username={session.username} size={42} />
        <div className="min-w-0 flex-1">
          <div className="mb-2 flex items-center gap-2">
            <span className="font-display text-sm font-extrabold text-white">@{session.username}</span>
            <span className="rounded-full border border-hairline px-2 py-0.5 text-[10px] font-bold text-ash">
              Publishing to the mesh
            </span>
          </div>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={5}
            placeholder="What's happening on the mesh?"
            className="w-full resize-none rounded-2xl border border-hairline bg-black p-3 text-[15px] leading-relaxed text-white placeholder:text-muted focus:border-white focus:outline-none"
          />
          {image ? (
            <div className="relative mt-3">
              <img src={image} alt="" className="max-h-64 w-full rounded-2xl border border-hairline object-cover" />
              <button
                onClick={() => {
                  setImage(null);
                  setImageName('');
                }}
                className="absolute right-2 top-2 rounded-full bg-black/80 p-1.5 text-white"
                aria-label="Remove image"
              >
                <Icon name="close" size={14} />
              </button>
              {imageName ? <p className="mt-1 text-[10px] font-bold text-ash">{imageName}</p> : null}
            </div>
          ) : null}
          <div className="mt-4 flex items-center justify-between border-t border-hairline pt-3">
            <label className="flex cursor-pointer items-center gap-2 rounded-full border border-hairline px-3 py-1.5 text-[11px] font-bold text-ash transition hover:border-white hover:text-white">
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void attach(file);
                  e.target.value = '';
                }}
              />
              <Icon name="image" size={15} />
              Media
            </label>
            <button
              onClick={() => void publish()}
              disabled={busy || (!text.trim() && !image)}
              className="rounded-full bg-white px-5 py-2 text-[13px] font-extrabold text-black transition active:scale-95 disabled:opacity-40"
            >
              {busy ? 'Publishing…' : 'Post'}
            </button>
          </div>
        </div>
      </div>
    </Sheet>
  );
}
