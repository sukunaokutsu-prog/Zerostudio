import { useMemo } from 'react';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { Avatar } from '../components/Avatar';
import { Icon, type IconName } from '../components/Icon';
import { EmptyState } from '../components/EmptyState';
import {
  useMesh,
  useSession,
  currentUsername,
  notificationsFor,
  markNotificationRead,
  markAllNotificationsRead,
} from '../store/zeroStore';
import { formatRelativeTime, safeHaptic } from '../lib/format';
import type { ZeroNotification } from '../types/zero';

export const Route = createFileRoute('/notifications')({
  component: NotificationsRoute,
});

const ICONS: Record<ZeroNotification['type'], IconName> = {
  like: 'heart',
  comment: 'comment',
  follow: 'user',
  follow_request: 'shield',
  dm: 'messages',
  repost: 'repost',
  mention: 'quote',
};

function NotificationsRoute() {
  const navigate = useNavigate();
  const session = useSession();
  const mesh = useMesh((m) => m);
  const me = currentUsername();
  const notifications = useMemo(
    () => (session ? notificationsFor(session.username) : []),
    [mesh, session]
  );

  const open = (notification: ZeroNotification) => {
    markNotificationRead(notification.id);
    void safeHaptic('light');
    if (notification.targetRoute === 'messages' && notification.targetId) {
      navigate({ to: '/messages/$threadId', params: { threadId: notification.targetId } });
    } else if (notification.targetRoute === 'profile' && notification.targetId) {
      navigate({ to: '/profile/$username', params: { username: notification.targetId } });
    } else {
      navigate({ to: `/${notification.targetRoute}` as never });
    }
  };

  return (
    <div className="pb-4">
      <div className="flex items-center justify-between border-b border-hairline px-4 py-3">
        <span className="text-xs font-bold uppercase tracking-widest text-ash">
          {notifications.filter((n) => !n.read).length} unread
        </span>
        <button
          onClick={() => markAllNotificationsRead()}
          className="text-xs font-extrabold text-white transition hover:underline"
        >
          Mark all read
        </button>
      </div>
      {notifications.length === 0 ? (
        <EmptyState icon="bell" title="No notifications" body="Likes, replies, reposts and DMs will land here." />
      ) : (
        notifications.map((notification) => (
          <button
            key={notification.id}
            onClick={() => open(notification)}
            className={`flex w-full items-center gap-3 border-b border-hairline px-4 py-3.5 text-left transition hover:bg-charcoal ${
              notification.read ? 'opacity-60' : ''
            }`}
          >
            <span className="relative shrink-0">
              <Avatar src={notification.actorAvatar} username={notification.actorUsername} size={42} />
              <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full border border-black bg-white text-black">
                <Icon name={ICONS[notification.type]} size={10} strokeWidth={2.6} />
              </span>
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="truncate font-display text-sm font-extrabold text-white">
                  {notification.title}
                </span>
                {!notification.read ? <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-white" /> : null}
                <span className="ml-auto shrink-0 text-[10px] font-semibold tabular-nums text-muted">
                  {formatRelativeTime(notification.createdAt)}
                </span>
              </div>
              <p className="mt-0.5 line-clamp-2 text-xs leading-snug text-ash">{notification.body}</p>
            </div>
          </button>
        ))
      )}
    </div>
  );
}
