import { useEffect } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useIsland } from '../store/zeroStore';
import { Avatar } from './Avatar';
import { Icon } from './Icon';
import { formatRelativeTime } from '../lib/format';

/**
 * Floating monochrome Notification Island — 1px white hairline border on
 * #0F0F0F, sender PFP, bold username, tap to open, swipe up to dismiss.
 */
export function NotificationIsland() {
  const island = useIsland();
  const navigate = useNavigate();

  useEffect(() => {
    if (!island) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        // handled by store timeout; explicit dismiss shortcut
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [island]);

  if (!island) return null;

  const open = () => {
    if (island.targetRoute === 'messages' && island.targetId) {
      navigate({ to: '/messages/$threadId', params: { threadId: island.targetId } });
    } else if (island.targetRoute === 'profile' && island.targetId) {
      navigate({ to: '/profile/$username', params: { username: island.targetId } });
    } else {
      navigate({ to: `/${island.targetRoute}` as never });
    }
  };

  return (
    <div className="safe-top pointer-events-none fixed left-0 right-0 top-0 z-[60] flex justify-center px-3 pt-2">
      <button
        onClick={open}
        className="pointer-events-auto w-full max-w-sm animate-island-drop rounded-2xl border border-white/25 bg-[#0f0f0f] p-3 text-left shadow-[0_10px_40px_rgba(0,0,0,0.9)]"
        style={{ WebkitBackdropFilter: 'blur(20px)' }}
      >
        <div className="flex items-center gap-3">
          <Avatar src={island.actorAvatar} username={island.actorUsername} size={38} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="truncate font-display text-sm font-extrabold text-white">{island.title}</span>
              <span className="ml-auto shrink-0 text-[10px] font-semibold tabular-nums text-ash">
                {formatRelativeTime(island.createdAt)}
              </span>
            </div>
            <p className="truncate text-xs font-medium text-ash">{island.body}</p>
          </div>
          <span className="shrink-0 rounded-full border border-hairline p-1.5 text-ash">
            <Icon name="chevronDown" size={14} className="rotate-[-90deg]" />
          </span>
        </div>
      </button>
    </div>
  );
}
