import { Link, useRouterState } from '@tanstack/react-router';
import { Icon, type IconName } from './Icon';
import { useSession, useMesh, currentUsername } from '../store/zeroStore';

const TABS: Array<{ to: string; name: IconName; label: string }> = [
  { to: '/', name: 'home', label: 'Home' },
  { to: '/reels', name: 'reels', label: 'Reels' },
  { to: '/messages', name: 'messages', label: 'Chats' },
  { to: '/notifications', name: 'bell', label: 'Alerts' },
];

export function BottomNav({ onCompose }: { onCompose?: () => void }) {
  const session = useSession();
  const threads = useMesh((m) => m.threads);
  const path = useRouterState().location.pathname;
  const me = currentUsername();
  const unreadDms = threads
    .filter((t) => t.peerUsername.toLowerCase() === me)
    .reduce((sum, t) => sum + t.unreadCount, 0);

  return (
    <nav className="safe-bottom fixed bottom-0 left-0 right-0 z-40 border-t border-hairline bg-black/95 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-xl items-center justify-around px-2">
        {TABS.slice(0, 2).map((tab) => (
          <NavButton key={tab.to} tab={tab} active={path === tab.to} badge={0} />
        ))}
        <button
          onClick={onCompose}
          aria-label="New post"
          className="mx-1 flex h-11 w-11 items-center justify-center rounded-full bg-white text-black shadow-[0_0_0_1px_#000] transition active:scale-95"
        >
          <Icon name="plus" size={22} strokeWidth={2.4} />
        </button>
        {TABS.slice(2).map((tab) => (
          <NavButton
            key={tab.to}
            tab={tab}
            active={path === tab.to}
            badge={tab.name === 'messages' ? unreadDms : 0}
          />
        ))}
        <Link
          to={session ? '/profile/$username' : '/auth'}
          params={{ username: session?.username ?? 'you' }}
          aria-label="Profile"
          className={`flex flex-col items-center gap-1 rounded-lg px-2 py-1.5 text-[10px] font-bold ${
            path.includes('/profile') ? 'text-white' : 'text-ash'
          }`}
        >
          <span className="relative">
            <Icon name="user" size={22} />
          </span>
          Profile
        </Link>
      </div>
    </nav>
  );
}

function NavButton({ tab, active, badge }: { tab: { to: string; name: IconName; label: string }; active: boolean; badge: number }) {
  return (
    <Link
      to={tab.to}
      aria-label={tab.label}
      className={`relative flex flex-col items-center gap-1 rounded-lg px-3 py-1.5 text-[10px] font-bold transition ${
        active ? 'text-white' : 'text-ash'
      }`}
    >
      <Icon name={tab.name} size={22} strokeWidth={active ? 2.4 : 2} />
      {tab.label}
      {badge > 0 ? (
        <span className="absolute right-1 top-0 flex h-4 min-w-4 items-center justify-center rounded-full bg-white px-1 text-[10px] font-extrabold tabular-nums text-black">
          {badge > 9 ? '9+' : badge}
        </span>
      ) : null}
    </Link>
  );
}
