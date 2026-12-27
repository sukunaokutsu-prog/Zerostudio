import type { ReactNode } from 'react';
import { Icon } from './Icon';

export function Sheet({
  open,
  onClose,
  title,
  children,
  height = 'auto',
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  height?: number | string;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center" role="dialog" aria-modal="true">
      <button
        aria-label="Close sheet"
        onClick={onClose}
        className="absolute inset-0 bg-black/70 backdrop-blur-[2px]"
      />
      <div
        className="relative w-full max-w-xl animate-sheet-up rounded-t-3xl border-t border-hairline bg-charcoal shadow-[0_-20px_60px_rgba(0,0,0,0.9)]"
        style={{ maxHeight: typeof height === 'number' ? `${height}px` : height }}
      >
        <div className="flex items-center justify-between border-b border-hairline px-5 py-3.5">
          <div className="mx-auto h-1 w-10 rounded-full bg-strong" />
          <button
            onClick={onClose}
            className="absolute right-4 top-4 rounded-full p-2 text-ash transition hover:bg-elevated hover:text-white"
            aria-label="Close"
          >
            <Icon name="close" size={18} />
          </button>
        </div>
        {title ? (
          <div className="px-5 pb-2 pt-1 font-display text-base font-bold text-white">{title}</div>
        ) : null}
        <div className="no-scrollbar overflow-y-auto px-5 pb-8 pt-2">{children}</div>
      </div>
    </div>
  );
}

export function Modal({
  open,
  onClose,
  children,
  title,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  title?: string;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-5" role="dialog" aria-modal="true">
      <button aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/80 backdrop-blur-sm" />
      <div className="relative w-full max-w-md animate-fade-up rounded-2xl border border-hairline bg-charcoal p-5">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="font-display text-lg font-bold text-white">{title}</h3>
          <button
            onClick={onClose}
            className="rounded-full p-2 text-ash transition hover:bg-elevated hover:text-white"
            aria-label="Close"
          >
            <Icon name="close" size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
