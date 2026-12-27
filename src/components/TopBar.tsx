import { Link, useRouterState } from '@tanstack/react-router';
import { Icon } from './Icon';
import { Logo } from './Logo';
import { useZeroStore, useMesh } from '../store/zeroStore';
import { unreadNotificationCount } from '../store/zeroStore';
import { currentUsername } from '../store/zeroStore';

export function TopBar({ title = 'ZERO' }: { title?: string }) {
  const session = useZeroStore((s) => s.session);
  const notifications = useMesh((m) => m.notifications);
  const router = useRouterState();
  const path = router.location.pathname;
  const me = currentUsername();
  const unread = unreadNotificationCount(me);
  void notifications;

  return (
    <header className="safe-top sticky top-0 z-40 border-b border-hairline bg-black/90 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-xl items-center justify-between px-4">
        <Link to="/" className="flex items-center gap-2.5" aria-label="ZERO home">
          <Logo size={32} />
          <span className="font-display text-lg font-extrabold tracking-tight">{title}</span>
        </Link>
        <nav className="flex items-center gap-1">
          <Link
            to="/search"
            aria-label="Search"
            className={`rounded-full p-2.5 transition ${path.startsWith('/search') ? 'bg-elevated text-white' : 'text-ash hover:bg-elevated hover:text-white'}`}
          >
            <Icon name="search" size={20} />
          </Link>
          <Link
            to="/notifications"
            aria-label="Notifications"
            className={`relative rounded-full p-2.5 transition ${path.startsWith('/notifications') ? 'bg-elevated text-white' : 'text-ash hover:bg-elevated hover:text-white'}`}
          >
            <Icon name="bell" size={20} />
            {unread > 0 ? (
              <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-white px-1 text-[10px] font-extrabold tabular-nums text-black">
                {unread > 9 ? '9+' : unread}
              </span>
            ) : null}
          </Link>
          {session ? (
            <Link to="/profile/$username" params={{ username: session.username }} aria-label="Profile" className="ml-1">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-elevated text-xs font-extrabold">
                {(session.username || '0').slice(0, 1).toUpperCase()}
              </span>
            </Link>
          ) : null}
        </nav>
      </div>
    </header>
  );
}
