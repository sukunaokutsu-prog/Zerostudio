import { useMemo, useState } from 'react';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { Avatar } from '../components/Avatar';
import { Icon } from '../components/Icon';
import { Sheet } from '../components/Sheet';
import { EmptyState } from '../components/EmptyState';
import { useMesh, useSession, currentUsername, threadsFor } from '../store/zeroStore';
import { allProfiles } from '../store/zeroStore';
import { formatRelativeTime, safeHaptic } from '../lib/format';

export const Route = createFileRoute('/messages')({
  component: MessagesRoute,
});

function MessagesRoute() {
  const navigate = useNavigate();
  const session = useSession();
  const mesh = useMesh((m) => m);
  const [tab, setTab] = useState<'chats' | 'requests'>('chats');
  const [newOpen, setNewOpen] = useState(false);
  const me = currentUsername();
  const threads = useMemo(() => (session ? threadsFor(session.username) : []), [mesh, session]);
  const chats = threads.filter((t) => !t.isRequest);
  const requests = threads.filter((t) => t.isRequest);
  const shown = tab === 'chats' ? chats : requests;

  return (
    <div className="pb-4">
      <div className="sticky top-14 z-30 border-b border-hairline bg-black/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-xl items-center justify-between px-4">
          <div className="flex flex-1">
            <TabButton active={tab === 'chats'} onClick={() => setTab('chats')} label="Chats" />
            <TabButton active={tab === 'requests'} onClick={() => setTab('requests')} label="Requests" badge={requests.length} />
          </div>
          <button
            onClick={() => {
              void safeHaptic('light');
              setNewOpen(true);
            }}
            aria-label="New chat"
            className="rounded-full border border-hairline p-2 text-ash transition hover:border-white hover:text-white"
          >
            <Icon name="edit" size={17} />
          </button>
        </div>
      </div>

      {shown.length === 0 ? (
        <EmptyState
          icon={tab === 'chats' ? 'messages' : 'shield'}
          title={tab === 'chats' ? 'No conversations yet' : 'No message requests'}
          body={
            tab === 'chats'
              ? 'Open a profile and tap Message, or start a new E2EE thread.'
              : 'Messages from people you do not follow land here.'
          }
        />
      ) : (
        shown.map((thread) => {
          const last = thread.messages[thread.messages.length - 1];
          return (
            <button
              key={thread.id}
              onClick={() => {
                void safeHaptic('light');
                navigate({ to: '/messages/$threadId', params: { threadId: thread.id } });
              }}
              className="flex w-full items-center gap-3 border-b border-hairline px-4 py-3.5 text-left transition hover:bg-charcoal"
            >
              <Avatar src={thread.peerAvatar} username={thread.peerUsername} size={48} ring={thread.unreadCount > 0} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-display text-[15px] font-extrabold text-white">
                    @{thread.peerUsername}
                  </span>
                  {thread.isRequest ? (
                    <span className="rounded-full border border-hairline px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-ash">
                      Request
                    </span>
                  ) : null}
                  <span className="ml-auto text-[10px] font-semibold tabular-nums text-muted">
                    {last ? formatRelativeTime(last.createdAt) : ''}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-[13px] text-ash">
                  {last
                    ? last.imageUrl || last.gifUrl
                      ? '📷 Media'
                      : last.sharedReelId
                        ? '▶ Shared a Reel'
                        : last.voiceNoteUrl
                          ? '🎙 Voice note'
                          : last.text || 'E2EE message'
                    : 'Say something end-to-end encrypted'}
                </p>
              </div>
              {thread.unreadCount > 0 ? (
                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-white px-1.5 text-[10px] font-extrabold tabular-nums text-black">
                  {thread.unreadCount}
                </span>
              ) : null}
            </button>
          );
        })
      )}

      <NewChatSheet open={newOpen} onClose={() => setNewOpen(false)} me={me} />
    </div>
  );
}

function TabButton({ active, onClick, label, badge = 0 }: { active: boolean; onClick: () => void; label: string; badge?: number }) {
  return (
    <button
      onClick={() => {
        void safeHaptic('light');
        onClick();
      }}
      className={`relative flex-1 py-3.5 font-display text-[15px] font-extrabold transition ${active ? 'text-white' : 'text-ash'}`}
    >
      {label}
      {badge > 0 ? <span className="ml-1.5 text-xs tabular-nums text-ash">({badge})</span> : null}
      <span className={`absolute inset-x-8 bottom-0 h-0.5 rounded-full bg-white ${active ? 'opacity-100' : 'opacity-0'}`} />
    </button>
  );
}

function NewChatSheet({ open, onClose, me }: { open: boolean; onClose: () => void; me: string }) {
  const profiles = allProfiles().filter((p) => p.username !== me);
  const navigate = useNavigate();
  return (
    <Sheet open={open} onClose={onClose} title="New E2EE conversation">
      {profiles.length === 0 ? (
        <p className="py-4 text-center text-xs text-muted">No other builders on the mesh yet.</p>
      ) : (
        <div className="space-y-1">
          {profiles.map((profile) => (
            <button
              key={profile.username}
              onClick={() => {
                void safeHaptic('light');
                navigate({ to: '/messages/$threadId', params: { threadId: `thread-${[me, profile.username].sort().join('-')}` } });
                onClose();
              }}
              className="flex w-full items-center gap-3 rounded-2xl px-2 py-2.5 text-left transition hover:bg-elevated"
            >
              <Avatar src={profile.avatarCid} username={profile.username} size={42} />
              <div className="min-w-0">
                <div className="font-display text-sm font-extrabold text-white">{profile.displayName}</div>
                <div className="truncate text-xs text-ash">@{profile.username}</div>
              </div>
              <Icon name="chevronRight" size={16} className="ml-auto text-muted" />
            </button>
          ))}
        </div>
      )}
    </Sheet>
  );
}
