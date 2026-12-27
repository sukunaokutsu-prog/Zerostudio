import type { ReactNode, SVGProps } from 'react';

export type IconName =
  | 'home'
  | 'reels'
  | 'messages'
  | 'bell'
  | 'user'
  | 'search'
  | 'heart'
  | 'heartSolid'
  | 'thumbsDown'
  | 'comment'
  | 'repost'
  | 'share'
  | 'eye'
  | 'plus'
  | 'lock'
  | 'close'
  | 'chevronLeft'
  | 'chevronRight'
  | 'chevronDown'
  | 'check'
  | 'checkDouble'
  | 'settings'
  | 'camera'
  | 'microphone'
  | 'send'
  | 'gif'
  | 'copy'
  | 'link'
  | 'refresh'
  | 'trash'
  | 'edit'
  | 'logout'
  | 'shield'
  | 'play'
  | 'pause'
  | 'more'
  | 'verified'
  | 'grid'
  | 'sparkles'
  | 'sliders'
  | 'database'
  | 'mesh'
  | 'clock'
  | 'image'
  | 'film'
  | 'quote'
  | 'arrowLeft'
  | 'download'
  | 'zap'
  | 'key'
  | 'users'
  | 'volume'
  | 'globe'
  | 'dot';

const PATHS: Record<IconName, ReactNode> = {
  home: <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1v-9.5Z" />,
  reels: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="M10 9.5v5l4.5-2.5L10 9.5Z" fill="currentColor" stroke="none" />
      <path d="M7 4.5 10.5 8M17 4.5 13.5 8" />
    </>
  ),
  messages: <path d="M4 5h16v11H9l-5 4V5Z" />,
  bell: (
    <>
      <path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2.5H4.5L6 16Z" />
      <path d="M10 21a2 2 0 0 0 4 0" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 21a7.5 7.5 0 0 1 15 0" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </>
  ),
  heart: <path d="M12 20s-7.5-4.6-7.5-9.4A4.1 4.1 0 0 1 12 7.6a4.1 4.1 0 0 1 7.5 3C19.5 15.4 12 20 12 20Z" />,
  heartSolid: <path d="M12 20s-7.5-4.6-7.5-9.4A4.1 4.1 0 0 1 12 7.6a4.1 4.1 0 0 1 7.5 3C19.5 15.4 12 20 12 20Z" fill="currentColor" stroke="none" />,
  thumbsDown: <path d="M7 21H4.5A1.5 1.5 0 0 1 3 19.5v-8A1.5 1.5 0 0 1 4.5 10H7m0 11V10m0 11 4.2-2.6a2 2 0 0 0 1-1.7l.6-5.6a2 2 0 0 0-2-2.2H9.5L11.6 3a1.6 1.6 0 0 0-1.6-2 1.6 1.6 0 0 0-1.5 1L7 10" />,
  comment: <path d="M4 6h16v10H9l-5 4V6Z" />,
  repost: (
    <>
      <path d="M4 9h11l-3-3" />
      <path d="M20 15H9l3 3" />
    </>
  ),
  share: (
    <>
      <path d="M12 15V4" />
      <path d="m8 8 4-4 4 4" />
      <path d="M5 13v6a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-6" />
    </>
  ),
  eye: (
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  lock: (
    <>
      <rect x="5" y="10.5" width="14" height="9.5" rx="2" />
      <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6 6 18" />,
  chevronLeft: <path d="m14 6-6 6 6 6" />,
  chevronRight: <path d="m10 6 6 6-6 6" />,
  chevronDown: <path d="m6 10 6 6 6-6" />,
  check: <path d="m5 13 4.5 4.5L19 7" />,
  checkDouble: <path d="m3 13 4 4L15 9M13 9l2 2 6-6" />,
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3v2.5M12 18.5V21M4.2 7.5l2.2 1.3M17.6 15.2l2.2 1.3M4.2 16.5l2.2-1.3M17.6 8.8l2.2-1.3" />
    </>
  ),
  camera: (
    <>
      <path d="M4 8h3l2-2.5h6L17 8h3v11H4V8Z" />
      <circle cx="12" cy="13" r="3.2" />
    </>
  ),
  microphone: (
    <>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
    </>
  ),
  send: <path d="M4 12 20 4l-7 16-2.5-6.5L4 12Z" />,
  gif: (
    <>
      <rect x="3" y="6" width="18" height="12" rx="2.5" />
      <path d="M11 10.2a1.8 1.8 0 1 0 0 3.6H12M15.5 10v4M18 10h-3v4h3v-1.6h-1.6" />
    </>
  ),
  copy: (
    <>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V6a1 1 0 0 1 1-1h9" />
    </>
  ),
  link: <path d="M10 14a4 4 0 0 0 6 .5l2-2a4 4 0 0 0-5.6-5.6l-1.2 1.1M14 10a4 4 0 0 0-6-.5l-2 2a4 4 0 0 0 5.6 5.6l1.2-1.1" />,
  refresh: <path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v4h-4" />,
  trash: <path d="M5 7h14M10 7V5h4v2m-7 0 1 12h6l1-12" />,
  edit: <path d="M5 19h14M14.5 4.5l3 3L9 16H6v-3l8.5-8.5Z" />,
  logout: <path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10" />,
  shield: <path d="M12 3 5 6v5c0 4.5 3 8.2 7 10 4-1.8 7-5.5 7-10V6l-7-3Z" />,
  play: <path d="M8 5.5v13l11-6.5-11-6.5Z" fill="currentColor" stroke="none" />,
  pause: <path d="M9 5v14M15 5v14" />,
  more: <path d="M6 12h.01M12 12h.01M18 12h.01" strokeWidth={3.4} />,
  verified: <path d="M12 3l2.2 1.6 2.7-.3 1 2.5 2.4 1.2-.8 2.6.8 2.6-2.4 1.2-1 2.5-2.7-.3L12 21l-2.2-1.6-2.7.3-1-2.5L3.7 16l.8-2.6-.8-2.6 2.4-1.2 1-2.5 2.7.3L12 3Z" />,
  grid: <path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" />,
  sparkles: <path d="M12 4l1.6 4.4L18 10l-4.4 1.6L12 16l-1.6-4.4L6 10l4.4-1.6L12 4ZM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15ZM5 3l.7 1.8L7.5 5.5l-1.8.7L5 8l-.7-1.8L2.5 5.5l1.8-.7L5 3Z" />,
  sliders: <path d="M5 7h8M17 7h2M5 17h4M13 17h6M5 12h14" />,
  database: (
    <>
      <ellipse cx="12" cy="6" rx="7" ry="3" />
      <path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6" />
      <path d="M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3" />
    </>
  ),
  mesh: (
    <>
      <circle cx="12" cy="12" r="2.2" />
      <circle cx="5" cy="6" r="1.6" />
      <circle cx="19" cy="6" r="1.6" />
      <circle cx="5" cy="18" r="1.6" />
      <circle cx="19" cy="18" r="1.6" />
      <path d="M6.3 7 10.5 10.8M17.7 7 13.5 10.8M6.3 17l4.2-3.8M17.7 17 13.5 13.2M6.6 6h10.8" />
    </>
  ),
  clock: <path d="M12 7v5l3.5 2M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18Z" />,
  image: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="2" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="m5 17 4.5-4.5L14 17l3-3 2 2" />
    </>
  ),
  film: (
    <>
      <rect x="4" y="5" width="16" height="14" rx="2" />
      <path d="M8 5v14M16 5v14M4 10h4M4 14h4M16 10h4M16 14h4" />
    </>
  ),
  quote: <path d="M9 7H5v6h4c0 3-1.5 4.5-4 5.5M19 7h-4v6h4c0 3-1.5 4.5-4 5.5" />,
  arrowLeft: <path d="M20 12H5m6-6-6 6 6 6" />,
  download: <path d="M12 4v11m6-5-6 6-6-6M5 20h14" />,
  zap: <path d="M13 3 5 13h6l-1 8 8-10h-6l1-8Z" />,
  key: (
    <>
      <circle cx="8" cy="14" r="4" />
      <path d="m11 11 8-8M16 6l2.5 2.5M13.5 8.5 16 11" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="9" r="3.2" />
      <path d="M3 20a6 6 0 0 1 12 0" />
      <path d="M16 6.5a3 3 0 0 1 0 5.8M17.5 14.6A6 6 0 0 1 21 20" />
    </>
  ),
  volume: <path d="M4 10v4h3l5 4V6l-5 4H4Zm11-1a4 4 0 0 1 0 6" />,
  globe: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c2.5 2.4 3.8 5.3 3.8 8.5S14.5 18.1 12 20.5c-2.5-2.4-3.8-5.3-3.8-8.5S9.5 5.9 12 3.5Z" />
    </>
  ),
  dot: <circle cx="12" cy="12" r="5" fill="currentColor" stroke="none" />,
};

export interface IconProps extends SVGProps<SVGSVGElement> {
  name: IconName;
  size?: number;
  strokeWidth?: number;
}

export function Icon({ name, size = 24, strokeWidth = 2, className, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      {...rest}
    >
      {PATHS[name]}
    </svg>
  );
}
