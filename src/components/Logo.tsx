import { useState } from 'react';

/**
 * The bespoke carved white-pencil `0` on a matte obsidian squircle.
 * Falls back to an inline SVG carving if the raster master asset is missing.
 */
export function Logo({ size = 32, className = '' }: { size?: number; className?: string }) {
  const [failed, setFailed] = useState(false);
  const radius = Math.round(size * 0.225);
  if (failed) {
    return (
      <span
        className={`relative inline-flex items-center justify-center bg-black text-white ${className}`}
        style={{ width: size, height: size, borderRadius: radius }}
      >
        <svg width={size * 0.62} height={size * 0.62} viewBox="0 0 24 24" fill="none">
          <path
            d="M12 3.4C7.4 3.4 4.7 7.2 4.7 12s2.7 8.6 7.3 8.6 7.3-3.8 7.3-8.6S16.6 3.4 12 3.4Z"
            stroke="currentColor"
            strokeWidth={2.4}
            strokeLinecap="round"
          />
          <path d="M14.6 7 9.4 17" stroke="currentColor" strokeWidth={1.1} strokeLinecap="round" />
        </svg>
      </span>
    );
  }
  return (
    <img
      src="/assets/logo/zero-logo-1024.png"
      alt="ZERO"
      width={size}
      height={size}
      draggable={false}
      onError={() => setFailed(true)}
      className={`squircle object-cover bg-black ${className}`}
      style={{ width: size, height: size, borderRadius: radius }}
    />
  );
}

export function LogoWordmark({ size = 32 }: { size?: number }) {
  return (
    <span className="flex items-center gap-2.5">
      <Logo size={size} />
      <span className="font-display font-extrabold tracking-tight text-white" style={{ fontSize: size * 0.62 }}>
        ZERO
      </span>
    </span>
  );
}
