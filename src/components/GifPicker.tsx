import { useState } from 'react';
import { GIF_LIBRARY, type GifItem } from '../lib/gifs';
import { Icon } from './Icon';
import { fileToDataUrl } from '../lib/id';
import { safeHaptic } from '../lib/format';

export function GifPicker({ onPick }: { onPick: (gifUrl: string) => void }) {
  const [custom, setCustom] = useState<GifItem[]>([]);
  const all = [...custom, ...GIF_LIBRARY];

  const pasteFromKeyboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        onPick(text);
        return;
      }
    } catch {
      // clipboard read blocked — fall through to the picker
    }
    await safeHaptic('light');
  };

  const pickFile = async (file: File) => {
    const url = await fileToDataUrl(file);
    setCustom((prev) => [{ id: `custom-${Date.now()}`, label: file.name || 'GIF', url }, ...prev]);
  };

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-widest text-ash">GIF Picker</span>
        <div className="flex gap-2">
          <label className="cursor-pointer rounded-full border border-hairline px-3 py-1 text-[11px] font-bold text-ash transition hover:border-white hover:text-white">
            <input
              type="file"
              accept="image/gif,image/png,image/webp,image/jpeg"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void pickFile(file);
                e.target.value = '';
              }}
            />
            Upload
          </label>
          <button
            onClick={pasteFromKeyboard}
            className="rounded-full border border-hairline px-3 py-1 text-[11px] font-bold text-ash transition hover:border-white hover:text-white"
          >
            Paste
          </button>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {all.map((gif) => (
          <button
            key={gif.id}
            onClick={() => {
              void safeHaptic('light');
              onPick(gif.url);
            }}
            className="group relative aspect-[12/7] overflow-hidden rounded-xl border border-hairline bg-black transition hover:border-white"
          >
            <img src={gif.url} alt={gif.label} className="h-full w-full object-cover" loading="lazy" />
            <span className="absolute inset-x-0 bottom-0 bg-black/70 px-1.5 py-0.5 text-left text-[9px] font-bold uppercase tracking-wider text-white/80">
              {gif.label}
            </span>
          </button>
        ))}
      </div>
      <p className="mt-3 flex items-center gap-2 text-[11px] leading-relaxed text-muted">
        <Icon name="gif" size={14} />
        Native Android keyboard GIFs and images drop straight in with long-press → Paste, or via the
        commitContent bridge.
      </p>
    </div>
  );
}
