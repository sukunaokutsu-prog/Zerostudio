import { useEffect, useMemo, useRef, useState } from 'react';
import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router';
import type { ZeroMessage, ZeroThread } from '../types/zero';
import { Avatar } from '../components/Avatar';
import { Icon } from '../components/Icon';
import { Sheet } from '../components/Sheet';
import { GifPicker } from '../components/GifPicker';
import { EmptyState } from '../components/EmptyState';
import {
  useMesh,
  useSession,
  currentUsername,
  getThread,
  sendMessage,
  markThreadRead,
  decryptMessageText,
} from '../store/zeroStore';
import { compressImageToWebP } from '../fabric/fabric-blobs';
import { fabricTransport } from '../fabric/fabric-transport';
import { fileToDataUrl, isGifUrl } from '../lib/id';
import { persistMedia, persistMediaDataUrl, useMediaUrl } from '../lib/media';
import { formatRelativeTime, formatCompact, safeHaptic } from '../lib/format';

export const Route = createFileRoute('/messages/$threadId')({
  component: ThreadRoute,
});

function ThreadRoute() {
  const { threadId } = Route.useParams();
  const navigate = useNavigate();
  const session = useSession();
  const mesh = useMesh((m) => m);
  const thread = useMemo(() => getThread(threadId) ?? null, [mesh, threadId]);
  const me = currentUsername();
  const [draft, setDraft] = useState('');
  const [gifOpen, setGifOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [verified, setVerified] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  const mediaRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);

  const peer = thread?.peerUsername ?? threadId.replace(/^thread-/, '').split('-').find((p) => p !== me) ?? '';
  const online = fabricTransport.isPeerOnline(peer);

  useEffect(() => {
    if (thread) markThreadRead(thread.id);
  }, [thread?.id, thread?.messages.length]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [thread?.messages.length]);

  useEffect(() => {
    let alive = true;
    const run = async () => {
      if (!thread || !session) return;
      let count = 0;
      for (const message of thread.messages) {
        if (message.sender === session.username) continue;
        try {
          const plain = await decryptMessageText(message);
          if (plain) count++;
        } catch {
          // ignore
        }
      }
      if (alive) setVerified(count);
    };
    void run();
    return () => {
      alive = false;
    };
  }, [thread, session]);

  useEffect(() => {
    if (!session) navigate({ to: '/auth', replace: true });
  }, [session, navigate]);

  if (!session) return null;

  const send = async (input: Partial<Parameters<typeof sendMessage>[0]> & { text?: string }) => {
    const text = input.text ?? draft.trim();
    if (!text && !input.imageUrl && !input.gifUrl && !input.voiceNoteUrl && !input.sharedReelId) return;
    const message = await sendMessage({ peer, text, ...input });
    if (message) {
      setDraft('');
      void safeHaptic('medium');
      if (message.status === 'queued_dht') {
        setPendingCount((c) => c + 1);
        setTimeout(() => setPendingCount((c) => Math.max(0, c - 1)), 6000);
      }
    }
  };

  const attachMedia = async (file: File) => {
    if (file.type.startsWith('audio/')) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const ref = await persistMedia(bytes, 'audio');
      await send({ voiceNoteUrl: ref, voiceNoteDurationSec: 0, text: '' });
      return;
    }
    if (isGifUrl(file.name) || file.type === 'image/gif') {
      const url = await fileToDataUrl(file);
      await send({ gifUrl: url, text: '' });
      return;
    }
    try {
      const compressed = await compressImageToWebP(file, 1080, 0.8, 600);
      const ref = await persistMediaDataUrl(compressed.dataUrl);
      await send({ imageUrl: ref, text: '' });
    } catch {
      const raw = await fileToDataUrl(file);
      const ref = await persistMediaDataUrl(raw);
      await send({ imageUrl: ref, text: '' });
    }
  };

  const toggleRecording = async () => {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size) chunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const ref = await persistMedia(bytes, 'audio');
        await send({ voiceNoteUrl: ref, voiceNoteDurationSec: recordSeconds, text: '' });
        setRecordSeconds(0);
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      const start = Date.now();
      const timer = setInterval(() => setRecordSeconds(Math.round((Date.now() - start) / 1000)), 500);
      recorderRef.current.addEventListener('stop', () => clearInterval(timer), { once: true });
    } catch {
      setRecording(false);
    }
  };

  const onPaste = async (event: React.ClipboardEvent) => {
    const items = event.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          event.preventDefault();
          await attachMedia(file);
          return;
        }
      }
      if (item.type === 'text/plain') {
        const file = item.getAsFile?.();
        if (file) {
          event.preventDefault();
          await attachMedia(file);
        }
      }
    }
  };

  if (!thread) {
    return (
      <div className="flex h-dvh flex-col items-center justify-center">
        <EmptyState
          icon="messages"
          title="Conversation not found"
          body="It may have been opened from a link. Start it from the Chats tab."
          action={
            <button
              onClick={() => navigate({ to: '/messages' })}
              className="rounded-full bg-white px-5 py-2.5 text-sm font-extrabold text-black"
            >
              Back to Chats
            </button>
          }
        />
      </div>
    );
  }

  return (
    <div className="flex h-dvh flex-col bg-black" onPaste={onPaste}>
      <header className="safe-top flex items-center gap-3 border-b border-hairline bg-black/95 px-3 py-3 backdrop-blur-md">
        <button
          onClick={() => navigate({ to: '/messages' })}
          aria-label="Back"
          className="rounded-full p-2 text-ash transition hover:bg-elevated hover:text-white"
        >
          <Icon name="arrowLeft" size={19} />
        </button>
        <Avatar src={thread.peerAvatar} username={thread.peerUsername} size={38} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="font-display text-[15px] font-extrabold text-white">@{thread.peerUsername}</span>
            {online ? (
              <span className="flex items-center gap-1 text-[10px] font-bold text-white/70">
                <span className="h-1.5 w-1.5 rounded-full bg-white" /> Online
              </span>
            ) : (
              <span className="text-[10px] font-bold text-muted">Offline · dead-drop</span>
            )}
          </div>
          <span className="text-[10px] font-semibold text-ash">
            {verified > 0 ? `E2EE verified · ${verified} decrypted locally` : 'X25519 + AES-256-GCM'}
          </span>
        </div>
        <Icon name="lock" size={16} className="text-ash" />
      </header>

      <div ref={scrollRef} className="no-scrollbar flex-1 space-y-2.5 overflow-y-auto px-3 py-4">
        {thread.messages.length === 0 ? (
          <p className="py-10 text-center text-xs font-semibold text-muted">
            This is the beginning of your end-to-end encrypted thread with @{thread.peerUsername}.
          </p>
        ) : null}
        {thread.messages.map((message) => (
          <MessageBubble key={message.id} message={message} mine={message.sender === me} />
        ))}
        {pendingCount > 0 ? (
          <p className="flex items-center justify-center gap-2 pt-2 text-[10px] font-bold text-ash">
            <Icon name="mesh" size={12} />
            Queued as a blind dead-drop across 7 DHT peers — delivers when @{peer} opens ZERO.
          </p>
        ) : null}
      </div>

      <div className="safe-bottom border-t border-hairline bg-black px-3 py-2.5">
        {recording ? (
          <div className="mb-2 flex items-center justify-center gap-2 rounded-full border border-white/25 bg-charcoal py-1.5 text-xs font-bold text-white">
            <span className="h-2 w-2 animate-pulse rounded-full bg-white" />
            Recording · {recordSeconds}s
          </div>
        ) : null}
        <div className="flex items-end gap-2">
          <button
            onClick={() => setGifOpen(true)}
            aria-label="GIFs and media"
            className="rounded-full border border-hairline p-2.5 text-ash transition hover:border-white hover:text-white"
          >
            <Icon name="gif" size={19} />
          </button>
          <button
            onClick={() => mediaRef.current?.click()}
            aria-label="Attach image"
            className="rounded-full border border-hairline p-2.5 text-ash transition hover:border-white hover:text-white"
          >
            <Icon name="image" size={19} />
          </button>
          <input
            ref={mediaRef}
            type="file"
            accept="image/*,video/*,audio/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void attachMedia(file);
              e.target.value = '';
            }}
          />
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void send({});
              }
            }}
            rows={1}
            placeholder={`Message @${thread.peerUsername}…`}
            className="max-h-28 min-w-0 flex-1 resize-none rounded-2xl border border-hairline bg-charcoal px-4 py-2.5 text-sm text-white placeholder:text-muted focus:border-white focus:outline-none"
          />
          {draft.trim() ? (
            <button
              onClick={() => void send({})}
              aria-label="Send"
              className="rounded-full bg-white p-2.5 text-black transition active:scale-90"
            >
              <Icon name="send" size={18} />
            </button>
          ) : (
            <button
              onClick={() => void toggleRecording()}
              aria-label={recording ? 'Stop recording' : 'Record voice note'}
              className={`rounded-full border p-2.5 transition ${
                recording ? 'border-white bg-white text-black' : 'border-hairline text-ash hover:border-white hover:text-white'
              }`}
            >
              <Icon name="microphone" size={18} />
            </button>
          )}
        </div>
      </div>

      <Sheet open={gifOpen} onClose={() => setGifOpen(false)} title="GIFs & keyboard media">
        <GifPicker
          onPick={(gifUrl) => {
            void send({ gifUrl, text: '' });
            setGifOpen(false);
          }}
        />
      </Sheet>
    </div>
  );
}

function MessageBubble({ message, mine }: { message: ZeroMessage; mine: boolean }) {
  const navigate = useNavigate();
  const imageUrl = useMediaUrl(message.imageUrl);
  const voiceUrl = useMediaUrl(message.voiceNoteUrl);
  return (
    <div className={`flex ${mine ? 'justify-end' : 'justify-start'} animate-fade-up`}>
      <div
        className={`max-w-[80%] rounded-3xl px-4 py-2.5 ${
          mine ? 'rounded-br-md bg-white text-black' : 'rounded-bl-md bg-elevated text-white'
        }`}
      >
        {message.imageUrl && imageUrl ? (
          <img src={imageUrl} alt="" className="max-h-64 rounded-2xl object-cover" />
        ) : null}
        {message.gifUrl ? (
          <img src={message.gifUrl} alt="GIF" className="max-h-48 rounded-2xl object-cover" />
        ) : null}
        {message.sharedReel?.videoUrl || message.sharedReelId ? (
          <button
            onClick={() => navigate({ to: '/reels' })}
            className="mb-1 flex items-center gap-2 rounded-2xl border border-hairline bg-black p-2 text-left"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-black">
              <Icon name="play" size={16} />
            </span>
            <span className="min-w-0">
              <span className="block text-[11px] font-extrabold text-white">Reel by @{message.sharedReel?.author}</span>
              <span className="block truncate text-[10px] text-ash">{message.sharedReel?.caption}</span>
            </span>
          </button>
        ) : null}
        {message.voiceNoteUrl && voiceUrl ? (
          <audio controls src={voiceUrl} className="w-52" preload="metadata" />
        ) : null}
        {message.text ? (
          <p className="whitespace-pre-wrap break-words text-[14px] leading-snug">{message.text}</p>
        ) : null}
        <div className={`mt-1 flex items-center gap-1.5 text-[9px] font-bold ${mine ? 'text-black/50' : 'text-muted'}`}>
          <Icon name="lock" size={9} />
          {formatRelativeTime(message.createdAt)}
          {mine ? (
            <Icon
              name={message.status === 'read' ? 'checkDouble' : message.status === 'delivered' ? 'check' : 'clock'}
              size={10}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
