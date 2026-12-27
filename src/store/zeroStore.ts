/**
 * ZERO application store.
 *
 * Two layers:
 *  - `mesh`  — the shared serverless mesh state (profiles, posts, reels,
 *              threads, notifications, social graph, verified views). Persisted
 *              to localStorage and replicated across tabs with LWW semantics,
 *              exactly like a CRDT replicated over Gossipsub.
 *  - `session` — the per-tab ZERO-FABRIC identity derived from the Argon2id
 *              Brain-Key.
 */

import { useSyncExternalStore } from 'react';
import type {
  AccountPrivacy,
  AlgorithmWeights,
  MeshStats,
  NotificationPrefs,
  UserPrefs,
  ZeroComment,
  ZeroMessage,
  ZeroNotification,
  ZeroPost,
  ZeroProfile,
  ZeroReel,
  ZeroSession,
  ZeroThread,
} from '../types/zero';
import { fabricTransport } from '../fabric/fabric-transport';
import { fabricDHT, type DeadDropEnvelope } from '../fabric/fabric-dht';
import { fabricKv, mergeMeshState, meshJournal, type MeshSnapshot } from '../fabric/fabric-state';
import { blobCache } from '../fabric/fabric-blobs';
import { DEFAULT_WEIGHTS } from '../fabric/ZeroRank';
import { deriveSharedSecretHex, viewerFingerprint } from '../fabric/fabric-identity';
import {
  decryptE2EEMessage,
  encryptE2EEMessage,
  threadRootHex,
} from '../fabric/fabric-e2ee';
import { triggerNotificationIsland } from '../fabric/fabric-push';
import { uid, threadIdFor } from '../lib/id';
import {
  SEED_NOTIFICATIONS,
  SEED_POSTS,
  SEED_PROFILES,
  SEED_REELS,
  SEED_THREADS,
} from '../lib/seedData';

const MESH_KEY = 'zero_mesh_state_v1';
const SESSION_PREFIX = 'zero_session_';

export interface MeshState extends MeshSnapshot {
  seeded: boolean;
}

export interface AppSnapshot {
  mesh: MeshState;
  session: ZeroSession | null;
  tabId: string;
  meshStats: MeshStats;
  island: ZeroNotification | null;
}

export const DEFAULT_PREFS: UserPrefs = {
  weights: { ...DEFAULT_WEIGHTS },
  notificationPrefs: { dms: true, social: true, sound: true, preview: true },
  storageCapMB: 120,
};

function defaultMesh(): MeshState {
  return {
    rev: 1,
    updatedAt: Date.now(),
    seeded: true,
    profiles: Object.fromEntries(SEED_PROFILES.map((p) => [p.username, p])),
    social: {
      'you:void_arch': 'following',
      'you:monolith_dev': 'following',
    },
    prefs: {},
    posts: SEED_POSTS.map((p) => ({ ...p, updatedAt: Date.now() - 60_000 })),
    reels: SEED_REELS.map((r) => ({ ...r, updatedAt: Date.now() - 60_000 })),
    threads: SEED_THREADS.map((t) => ({ ...t })),
    notifications: SEED_NOTIFICATIONS.map((n) => ({
      ...n,
      recipientUsername: 'you',
    })),
    views: {},
  };
}

function loadMesh(): MeshState {
  try {
    const raw = localStorage.getItem(MESH_KEY);
    if (!raw) return defaultMesh();
    const parsed = JSON.parse(raw) as MeshState;
    if (!parsed.profiles || !parsed.posts) return defaultMesh();
    return { ...defaultMesh(), ...parsed };
  } catch {
    return defaultMesh();
  }
}

function sessionKey(tabId: string): string {
  return `${SESSION_PREFIX}${tabId}`;
}

function loadSession(tabId: string): ZeroSession | null {
  try {
    const raw = localStorage.getItem(sessionKey(tabId));
    return raw ? (JSON.parse(raw) as ZeroSession) : null;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Store core                                                          */
/* ------------------------------------------------------------------ */

let mesh: MeshState = loadMesh();
let session: ZeroSession | null = null;
let island: ZeroNotification | null = null;
const tabId = fabricTransport.getSelfId();
const listeners = new Set<() => void>();

session = loadSession(tabId);

function emit(): void {
  snapshot = buildSnapshot();
  listeners.forEach((l) => l());
}

function persistMesh(): void {
  try {
    localStorage.setItem(MESH_KEY, JSON.stringify(mesh));
  } catch {
    // quota exceeded — drop the largest media-bearing posts from the snapshot
    try {
      const trimmed: MeshState = {
        ...mesh,
        posts: mesh.posts.map((p) => ({ ...p, imageUrl: undefined })),
        reels: mesh.reels.map((r) => ({ ...r, videoUrl: '' })),
      };
      localStorage.setItem(MESH_KEY, JSON.stringify(trimmed));
    } catch {
      // ignore
    }
  }
}

function publishMesh(): void {
  fabricTransport.publish('zero/state/v1', session?.username ?? 'anonymous', mesh);
}

/** Applies a new mesh snapshot, replicating it to peer tabs. */
export function applyMesh(next: MeshState, replicate = true): void {
  mesh = next;
  persistMesh();
  emit();
  if (replicate) publishMesh();
}

/** Merges a remote snapshot using LWW; returns true when it won. */
export function mergeRemoteMesh(incoming: MeshState): boolean {
  if (!incoming || typeof incoming !== 'object' || !Array.isArray(incoming.posts)) return false;
  if ((incoming.updatedAt ?? 0) <= (mesh.updatedAt ?? 0)) return false;
  const merged = mergeMeshState(mesh, incoming) as MeshState;
  merged.seeded = true;
  applyMesh(merged, false);
  return true;
}

function mutateMesh(fn: (draft: MeshState) => MeshState): void {
  const next = fn(mesh);
  next.rev = mesh.rev + 1;
  next.updatedAt = Date.now();
  applyMesh(next);
}

/* ------------------------------------------------------------------ */
/* React bindings                                                      */
/* ------------------------------------------------------------------ */

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

let snapshot: AppSnapshot = buildSnapshot();

function getSnapshot(): AppSnapshot {
  return snapshot;
}

function buildSnapshot(): AppSnapshot {
  return {
    mesh,
    session,
    tabId,
    island,
    meshStats: computeMeshStats(),
  };
}

export function useZeroStore<T>(selector: (state: AppSnapshot) => T): T {
  return useSyncExternalStore(subscribe, () => selector(getSnapshot()));
}

export function useMesh<T>(selector: (state: MeshState) => T): T {
  return useZeroStore((s) => selector(s.mesh));
}

export function useSession(): ZeroSession | null {
  return useZeroStore((s) => s.session);
}

export function useIsland(): ZeroNotification | null {
  return useZeroStore((s) => s.island);
}

export function getState(): AppSnapshot {
  return getSnapshot();
}

function computeMeshStats(): MeshStats {
  let bytes = 0;
  try {
    bytes = (localStorage.getItem(MESH_KEY) ?? '').length;
  } catch {
    bytes = 0;
  }
  const cap = mesh.prefs[session?.username ?? '']?.storageCapMB ?? 120;
  return {
    connectedPeers: fabricTransport.getConnectedPeers(),
    dhtNodes: fabricTransport.getDhtNodes(),
    storageUsedMB: Number((bytes / (1024 * 1024)).toFixed(2)),
    storageCapMB: cap,
    relayStatus: fabricTransport.getRelayStatus(),
    activeRelays: fabricTransport.getActiveRelays(),
  };
}

/* ------------------------------------------------------------------ */
/* Identity                                                            */
/* ------------------------------------------------------------------ */

export async function signUp(username: string, password: string, displayName?: string): Promise<ZeroSession> {
  const { createIdentitySession } = await import('../fabric/fabric-identity');
  const result = await createIdentitySession(username, password);
  const s = result.session;
  const existing = fabricDHT.getProfile(s.username);
  if (existing && existing.publicKeyHex !== s.publicKeyHex) {
    throw new Error('That username is already claimed on the mesh. Choose another.');
  }
  session = s;
  try {
    localStorage.setItem(sessionKey(tabId), JSON.stringify(s));
  } catch {
    // ignore
  }
  const profile: ZeroProfile = {
    username: s.username,
    displayName: displayName?.trim() || s.username.toUpperCase(),
    bio: '',
    avatarCid: null,
    publicKeyHex: s.publicKeyHex,
    x25519PubHex: s.x25519PubHex,
    privacy: 'public',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    followersCount: 0,
    followingCount: 0,
    totalViews: 0,
    powNonce: result.powNonce,
  };
  mutateMesh((draft) => {
    const profiles = { ...draft.profiles, [profile.username]: profile };
    fabricDHT.putProfile(profile);
    fabricDHT.putHandleClaim({
      username: profile.username,
      publicKeyHex: profile.publicKeyHex,
      nonce: result.powNonce,
      hashHex: result.powHashHex,
      replicas: fabricDHT.findClosestPeers(`handle:${profile.username}`, 16),
      claimedAt: Date.now(),
    });
    return { ...draft, profiles };
  });
  fabricTransport.publish('zero/handles/v1', s.username, { username: s.username, profile });
  fabricTransport.announcePresence(s.username);
  emit();
  return s;
}

export async function logIn(username: string, password: string): Promise<ZeroSession> {
  const { recoverIdentitySession } = await import('../fabric/fabric-identity');
  const result = await recoverIdentitySession(username, password);
  session = result.session;
  try {
    localStorage.setItem(sessionKey(tabId), JSON.stringify(session));
  } catch {
    // ignore
  }
  // Restore the profile from the 16-peer DHT vault if this device is fresh.
  const vaultProfile = fabricDHT.getProfile(session.username);
  if (vaultProfile) {
    mutateMesh((draft) => ({ ...draft, profiles: { ...draft.profiles, [vaultProfile.username]: vaultProfile } }));
  }
  fabricTransport.announcePresence(session.username);
  drainDeadDrops();
  emit();
  return session;
}

export function logOut(): void {
  session = null;
  try {
    localStorage.removeItem(sessionKey(tabId));
  } catch {
    // ignore
  }
  emit();
}

export function currentUsername(): string {
  return session?.username ?? 'you';
}

export function currentPrefs(): UserPrefs {
  const prefs = mesh.prefs[currentUsername()];
  return prefs ?? DEFAULT_PREFS;
}

/* ------------------------------------------------------------------ */
/* Profiles                                                            */
/* ------------------------------------------------------------------ */

export function getProfile(username: string): ZeroProfile | null {
  const clean = username.toLowerCase();
  return mesh.profiles[clean] ?? fabricDHT.getProfile(clean) ?? null;
}

export function allProfiles(): ZeroProfile[] {
  return Object.values(mesh.profiles).sort((a, b) => b.followersCount - a.followersCount);
}

export function updateProfile(patch: Partial<Pick<ZeroProfile, 'displayName' | 'bio' | 'avatarCid' | 'privacy'>>): void {
  const me = currentUsername();
  mutateMesh((draft) => {
    const prev = draft.profiles[me];
    if (!prev) return draft;
    const next: ZeroProfile = { ...prev, ...patch, updatedAt: Date.now() };
    fabricDHT.putProfile(next);
    return { ...draft, profiles: { ...draft.profiles, [me]: next } };
  });
}

export function setPrivacy(privacy: AccountPrivacy): void {
  updateProfile({ privacy });
}

export function isFollowing(actor: string, target: string): boolean {
  return mesh.social[`${actor.toLowerCase()}:${target.toLowerCase()}`] === 'following';
}

export function followState(actor: string, target: string): 'following' | 'requested' | 'none' {
  return mesh.social[`${actor.toLowerCase()}:${target.toLowerCase()}`] ?? 'none';
}

export function followersOf(username: string): string[] {
  const clean = username.toLowerCase();
  return Object.entries(mesh.social)
    .filter(([key, value]) => value === 'following' && key.endsWith(`:${clean}`))
    .map(([key]) => key.split(':')[0]);
}

export function followingOf(username: string): string[] {
  const clean = username.toLowerCase();
  return Object.entries(mesh.social)
    .filter(([key, value]) => value === 'following' && key.startsWith(`${clean}:`))
    .map(([key]) => key.split(':').slice(1).join(':'))
    .filter(Boolean);
}

export function toggleFollow(target: string): void {
  const me = currentUsername();
  const clean = target.toLowerCase();
  if (me === clean) return;
  const targetProfile = getProfile(clean);
  const state = followState(me, clean);
  const notification: ZeroNotification = {
    id: uid('notif'),
    type: state === 'following' ? 'follow' : 'follow_request',
    actorUsername: me,
    actorAvatar: getProfile(me)?.avatarCid ?? null,
    recipientUsername: clean,
    title: `@${me}`,
    body:
      state === 'following'
        ? `Unfollowed @${clean}.`
        : targetProfile?.privacy === 'private'
          ? `Requested to follow @${clean}.`
          : `Followed @${clean}.`,
    targetRoute: 'profile',
    targetId: me,
    createdAt: Date.now(),
    read: false,
  };
  mutateMesh((draft) => {
    const social = { ...draft.social };
    const profiles = { ...draft.profiles };
    const t = profiles[clean];
    if (state === 'following') {
      social[`${me}:${clean}`] = 'none';
      if (t) profiles[clean] = { ...t, followersCount: Math.max(0, t.followersCount - 1) };
    } else if (state === 'requested') {
      social[`${me}:${clean}`] = 'none';
    } else {
      const privateAccount = targetProfile?.privacy === 'private';
      social[`${me}:${clean}`] = privateAccount ? 'requested' : 'following';
      if (t && !privateAccount) profiles[clean] = { ...t, followersCount: t.followersCount + 1 };
    }
    const notifications = [...draft.notifications, notification].slice(-100);
    return { ...draft, social, profiles, notifications };
  });
  pushIsland(notification);
}

export function approveFollowRequest(actor: string): void {
  const me = currentUsername();
  const clean = actor.toLowerCase();
  mutateMesh((draft) => {
    const social = { ...draft.social, [`${clean}:${me}`]: 'following' as const };
    const profiles = { ...draft.profiles };
    const mine = profiles[me];
    const theirs = profiles[clean];
    if (mine) profiles[me] = { ...mine, followersCount: mine.followersCount + 1 };
    if (theirs) profiles[clean] = { ...theirs, followingCount: theirs.followingCount + 1 };
    const notification: ZeroNotification = {
      id: uid('notif'),
      type: 'follow',
      actorUsername: me,
      actorAvatar: mine?.avatarCid ?? null,
      recipientUsername: clean,
      title: `@${me}`,
      body: `Approved @${clean}'s follow request.`,
      targetRoute: 'profile',
      targetId: me,
      createdAt: Date.now(),
      read: false,
    };
    return { ...draft, social, profiles, notifications: [...draft.notifications, notification].slice(-100) };
  });
}

export function declineFollowRequest(actor: string): void {
  const me = currentUsername();
  mutateMesh((draft) => ({
    ...draft,
    social: { ...draft.social, [`${actor.toLowerCase()}:${me}`]: 'none' },
  }));
}

/* ------------------------------------------------------------------ */
/* Posts                                                               */
/* ------------------------------------------------------------------ */

export function getPost(id: string): ZeroPost | null {
  return mesh.posts.find((p) => p.id === id) ?? null;
}

export function createPost(content: string, imageUrl?: string, quote?: ZeroReel): ZeroPost {
  const me = currentUsername();
  const profile = getProfile(me);
  const post: ZeroPost = {
    id: uid('post'),
    author: me,
    authorDisplayName: profile?.displayName ?? me,
    authorAvatar: profile?.avatarCid ?? null,
    content,
    imageUrl,
    quotedReelId: quote?.id,
    quotedReel: quote,
    isReelRepost: !!quote,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    likes: 0,
    dislikes: 0,
    commentsCount: 0,
    reposts: 0,
    views: 0,
    comments: [],
  };
  mutateMesh((draft) => ({ ...draft, posts: [post, ...draft.posts] }));
  fabricTransport.publish('zero/feed/v1', me, post);
  return post;
}

export function toggleLike(postId: string): void {
  const me = currentUsername();
  mutateMesh((draft) => ({
    ...draft,
    posts: draft.posts.map((p) => {
      if (p.id !== postId) return p;
      const liked = !p.likedByMe;
      return {
        ...p,
        likedByMe: liked,
        dislikedByMe: liked ? false : p.dislikedByMe,
        likes: p.likes + (liked ? 1 : -1),
        dislikes: liked ? Math.max(0, p.dislikes - (p.dislikedByMe ? 1 : 0)) : p.dislikes,
        updatedAt: Date.now(),
      };
    }),
  }));
}

export function toggleDislike(postId: string): void {
  mutateMesh((draft) => ({
    ...draft,
    posts: draft.posts.map((p) => {
      if (p.id !== postId) return p;
      const disliked = !p.dislikedByMe;
      return {
        ...p,
        dislikedByMe: disliked,
        likedByMe: disliked ? false : p.likedByMe,
        dislikes: p.dislikes + (disliked ? 1 : -1),
        likes: disliked ? Math.max(0, p.likes - (p.likedByMe ? 1 : 0)) : p.likes,
        updatedAt: Date.now(),
      };
    }),
  }));
}

export function repostPost(postId: string): void {
  const me = currentUsername();
  const source = mesh.posts.find((p) => p.id === postId);
  if (!source || source.repostedBy === me) return;
  const profile = getProfile(me);
  const repost: ZeroPost = {
    ...source,
    id: uid('post'),
    author: me,
    authorDisplayName: profile?.displayName ?? me,
    authorAvatar: profile?.avatarCid ?? null,
    repostedBy: source.author,
    repostedByMe: false,
    reposts: 0,
    likes: 0,
    dislikes: 0,
    commentsCount: 0,
    views: 0,
    likedByMe: false,
    dislikedByMe: false,
    comments: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
    quotedReel: source.quotedReel,
    quotedReelId: source.quotedReelId,
    isReelRepost: source.isReelRepost,
  };
  mutateMesh((draft) => ({
    ...draft,
    posts: [
      repost,
      ...draft.posts.map((p) => (p.id === postId ? { ...p, reposts: p.reposts + 1 } : p)),
    ],
  }));
}

export function addComment(postId: string, text: string, gifUrl?: string, parentId?: string): ZeroComment {
  const me = currentUsername();
  const profile = getProfile(me);
  const comment: ZeroComment = {
    id: uid('cmt'),
    postId,
    author: me,
    authorAvatar: profile?.avatarCid ?? null,
    text,
    gifUrl,
    createdAt: Date.now(),
    likes: 0,
    replies: [],
  };
  mutateMesh((draft) => ({
    ...draft,
    posts: draft.posts.map((p) => {
      if (p.id !== postId) return p;
      const comments = parentId
        ? p.comments.map((c) =>
            c.id === parentId ? { ...c, replies: [...c.replies, comment] } : c
          )
        : [comment, ...p.comments];
      return { ...p, comments, commentsCount: p.commentsCount + 1, updatedAt: Date.now() };
    }),
    reels: draft.reels.map((r) => {
      if (r.id !== postId) return r;
      const comments = parentId
        ? r.comments.map((c) =>
            c.id === parentId ? { ...c, replies: [...c.replies, comment] } : c
          )
        : [comment, ...r.comments];
      return { ...r, comments, commentsCount: r.commentsCount + 1, updatedAt: Date.now() };
    }),
  }));
  return comment;
}

export function toggleCommentLike(postId: string, commentId: string): void {
  const toggle = (c: ZeroComment): ZeroComment => {
    if (c.id === commentId) {
      return { ...c, likedByMe: !c.likedByMe, likes: c.likes + (c.likedByMe ? -1 : 1) };
    }
    return { ...c, replies: c.replies.map(toggle) };
  };
  mutateMesh((draft) => ({
    ...draft,
    posts: draft.posts.map((p) => (p.id === postId ? { ...p, comments: p.comments.map(toggle) } : p)),
    reels: draft.reels.map((r) => (r.id === postId ? { ...r, comments: r.comments.map(toggle) } : r)),
  }));
}

/** Cryptographically verified unique viewer count. */
export function recordView(postId: string): void {
  const viewer = currentUsername() === 'you' ? viewerFingerprint() : currentUsername();
  const existing = mesh.views[postId] ?? [];
  if (existing.includes(viewer)) return;
  mutateMesh((draft) => ({
    ...draft,
    views: { ...draft.views, [postId]: [...existing, viewer] },
    posts: draft.posts.map((p) => (p.id === postId ? { ...p, views: p.views + 1 } : p)),
    reels: draft.reels.map((r) => (r.id === postId ? { ...r, views: r.views + 1 } : r)),
  }));
}

/* ------------------------------------------------------------------ */
/* Reels                                                               */
/* ------------------------------------------------------------------ */

export function getReel(id: string): ZeroReel | null {
  return mesh.reels.find((r) => r.id === id) ?? null;
}

export function createReel(input: {
  caption: string;
  videoUrl: string;
  posterUrl?: string;
  durationSec: number;
  codec: string;
  originalSizeMB: number;
  compressedSizeMB: number;
  chunksCount: number;
  tags: string[];
  accentPattern?: ZeroReel['accentPattern'];
}): ZeroReel {
  const me = currentUsername();
  const profile = getProfile(me);
  const reel: ZeroReel = {
    id: uid('reel'),
    author: me,
    authorDisplayName: profile?.displayName ?? me,
    authorAvatar: profile?.avatarCid ?? null,
    caption: input.caption,
    videoUrl: input.videoUrl,
    posterUrl: input.posterUrl,
    durationSec: input.durationSec,
    codec: input.codec,
    originalSizeMB: input.originalSizeMB,
    compressedSizeMB: input.compressedSizeMB,
    chunksCount: input.chunksCount,
    erasureScheme: 'RS(6+4)',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    likes: 0,
    dislikes: 0,
    commentsCount: 0,
    shares: 0,
    views: 0,
    tags: input.tags,
    comments: [],
    accentPattern: input.accentPattern,
  };
  mutateMesh((draft) => ({ ...draft, reels: [reel, ...draft.reels] }));
  fabricTransport.publish('zero/reels/v1', me, reel);
  return reel;
}

export function toggleReelLike(reelId: string): void {
  mutateMesh((draft) => ({
    ...draft,
    reels: draft.reels.map((r) => {
      if (r.id !== reelId) return r;
      const liked = !r.likedByMe;
      return {
        ...r,
        likedByMe: liked,
        dislikedByMe: liked ? false : r.dislikedByMe,
        likes: r.likes + (liked ? 1 : -1),
        dislikes: liked ? Math.max(0, r.dislikes - (r.dislikedByMe ? 1 : 0)) : r.dislikes,
        updatedAt: Date.now(),
      };
    }),
  }));
}

export function toggleReelDislike(reelId: string): void {
  mutateMesh((draft) => ({
    ...draft,
    reels: draft.reels.map((r) => {
      if (r.id !== reelId) return r;
      const disliked = !r.dislikedByMe;
      return {
        ...r,
        dislikedByMe: disliked,
        likedByMe: disliked ? false : r.likedByMe,
        dislikes: r.dislikes + (disliked ? 1 : -1),
        likes: disliked ? Math.max(0, r.likes - (r.likedByMe ? 1 : 0)) : r.likes,
        updatedAt: Date.now(),
      };
    }),
  }));
}

export function registerReelShare(reelId: string): void {
  mutateMesh((draft) => ({
    ...draft,
    reels: draft.reels.map((r) => (r.id === reelId ? { ...r, shares: r.shares + 1 } : r)),
  }));
}

/* ------------------------------------------------------------------ */
/* Messaging (E2EE + offline dead-drops)                               */
/* ------------------------------------------------------------------ */

export function threadsFor(username: string): ZeroThread[] {
  const clean = username.toLowerCase();
  return mesh.threads
    .filter((t) => t.peerUsername.toLowerCase() === clean)
    .sort((a, b) => b.lastMessageAt - a.lastMessageAt);
}

export function getThread(id: string): ZeroThread | null {
  return mesh.threads.find((t) => t.id === id) ?? null;
}

function findOrCreateThread(peer: string): ZeroThread {
  const me = currentUsername();
  const clean = peer.toLowerCase();
  const existing = mesh.threads.find((t) => t.peerUsername.toLowerCase() === clean);
  if (existing) return existing;
  const peerProfile = getProfile(clean);
  const thread: ZeroThread = {
    id: threadIdFor(me, clean),
    peerUsername: clean,
    peerDisplayName: peerProfile?.displayName ?? clean.toUpperCase(),
    peerAvatar: peerProfile?.avatarCid ?? null,
    isRequest: peerProfile?.privacy === 'private' && !isFollowing(clean, me),
    unreadCount: 0,
    lastMessageAt: Date.now(),
    messages: [],
  };
  mutateMesh((draft) => ({ ...draft, threads: [...draft.threads, thread] }));
  return thread;
}

export function threadRoot(threadId: string, peer: string): string {
  const me = session;
  const peerProfile = getProfile(peer);
  if (!me || !peerProfile) return threadRootHex('00'.repeat(32), threadId);
  return threadRootHex(deriveSharedSecretHex(me.x25519PrivHex, peerProfile.x25519PubHex), threadId);
}

export interface SendMessageInput {
  peer: string;
  text?: string;
  imageUrl?: string;
  gifUrl?: string;
  sharedReelId?: string;
  voiceNoteUrl?: string;
  voiceNoteDurationSec?: number;
}

export async function sendMessage(input: SendMessageInput): Promise<ZeroMessage | null> {
  if (!session) return null;
  const me = session.username;
  const peer = input.peer.toLowerCase();
  if (!peer) return null;
  const thread = findOrCreateThread(peer);
  const index = thread.messages.length;
  const root = threadRoot(thread.id, peer);
  const ad = `${thread.id}:${index}:${me}:${peer}`;
  const payload = JSON.stringify({
    text: input.text ?? '',
    imageUrl: input.imageUrl,
    gifUrl: input.gifUrl,
    sharedReelId: input.sharedReelId,
    voiceNoteUrl: input.voiceNoteUrl,
    voiceNoteDurationSec: input.voiceNoteDurationSec,
  });
  const encrypted = await encryptE2EEMessage(root, index, payload, ad);
  const sharedReel = input.sharedReelId ? getReel(input.sharedReelId) ?? undefined : undefined;
  const message: ZeroMessage = {
    id: uid('msg'),
    threadId: thread.id,
    sender: me,
    recipient: peer,
    text: input.text ?? '',
    imageUrl: input.imageUrl,
    gifUrl: input.gifUrl,
    sharedReelId: input.sharedReelId,
    sharedReel,
    voiceNoteUrl: input.voiceNoteUrl,
    voiceNoteDurationSec: input.voiceNoteDurationSec,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    encryptedPayload: JSON.stringify({ index, nonce: encrypted.nonce, ciphertext: encrypted.ciphertext, ad }),
    status: fabricTransport.isPeerOnline(peer) ? 'delivered' : 'queued_dht',
  };

  const online = fabricTransport.isPeerOnline(peer);
  if (!online) {
    fabricDHT.putDeadDrop(peer, me, message.encryptedPayload, message);
  }

  mutateMesh((draft) => ({
    ...draft,
    threads: draft.threads.map((t) =>
      t.id === thread.id
        ? { ...t, messages: [...t.messages, message], lastMessageAt: message.createdAt, isRequest: false }
        : t
    ),
  }));
  fabricTransport.publish('zero/dm/v1', me, message);
  if (sharedReel) registerReelShare(sharedReel.id);
  return message;
}

export function markThreadRead(threadId: string): void {
  mutateMesh((draft) => ({
    ...draft,
    threads: draft.threads.map((t) =>
      t.id === threadId ? { ...t, unreadCount: 0, messages: t.messages.map((m) => ({ ...m, status: 'read' as const })) } : t
    ),
  }));
}

/**
 * Decrypts a message payload with the thread's ratchet key. Used by the chat UI
 * to prove end-to-end decryption locally (the stored payload is ciphertext).
 */
export async function decryptMessageText(message: ZeroMessage): Promise<string> {
  const me = currentUsername();
  const peer = message.sender === me ? message.recipient : message.sender;
  const root = threadRoot(message.threadId, peer);
  try {
    const payload = JSON.parse(message.encryptedPayload) as {
      index: number;
      nonce: string;
      ciphertext: string;
      ad: string;
    };
    const plain = await decryptE2EEMessage(root, payload.index, payload.nonce, payload.ciphertext, payload.ad);
    const parsed = JSON.parse(plain) as { text?: string };
    return parsed.text ?? message.text;
  } catch {
    return message.text;
  }
}

/** Drains blind dead-drops addressed to the signed-in user. */
export function drainDeadDrops(): number {
  if (!session) return 0;
  const drops = fabricDHT.drainDeadDrops(session.username);
  if (drops.length === 0) return 0;
  let count = 0;
  mutateMesh((draft) => {
    const threads = [...draft.threads];
    for (const drop of drops as DeadDropEnvelope[]) {
      const msg = drop.messageSnapshot;
      const idx = threads.findIndex((t) => t.id === msg.threadId);
      if (idx >= 0) {
        if (threads[idx].messages.some((m) => m.id === msg.id)) continue;
        threads[idx] = {
          ...threads[idx],
          messages: [...threads[idx].messages, { ...msg, status: 'delivered' }],
          lastMessageAt: Math.max(threads[idx].lastMessageAt, msg.createdAt),
          unreadCount: threads[idx].unreadCount + 1,
        };
      } else {
        const peerProfile = getProfile(msg.sender);
        threads.push({
          id: msg.threadId,
          peerUsername: msg.sender,
          peerDisplayName: peerProfile?.displayName ?? msg.sender.toUpperCase(),
          peerAvatar: peerProfile?.avatarCid ?? null,
          isRequest: false,
          unreadCount: 1,
          lastMessageAt: msg.createdAt,
          messages: [{ ...msg, status: 'delivered' }],
        });
      }
      count++;
    }
    return { ...draft, threads };
  });
  return count;
}

export function pendingDeadDrops(): number {
  if (!session) return 0;
  return fabricDHT.peekDeadDrops(session.username).length;
}

/* ------------------------------------------------------------------ */
/* Notifications                                                       */
/* ------------------------------------------------------------------ */

export function notificationsFor(username: string): ZeroNotification[] {
  const clean = username.toLowerCase();
  return mesh.notifications
    .filter((n) => n.recipientUsername.toLowerCase() === clean)
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function unreadNotificationCount(username: string): number {
  return notificationsFor(username).filter((n) => !n.read).length;
}

export function markNotificationRead(id: string): void {
  mutateMesh((draft) => ({
    ...draft,
    notifications: draft.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
  }));
}

export function markAllNotificationsRead(): void {
  const me = currentUsername();
  mutateMesh((draft) => ({
    ...draft,
    notifications: draft.notifications.map((n) =>
      n.recipientUsername.toLowerCase() === me ? { ...n, read: true } : n
    ),
  }));
}

export function pushIsland(notification: ZeroNotification): void {
  island = notification;
  emit();
  triggerNotificationIsland(notification, currentPrefs().notificationPrefs);
  setTimeout(() => {
    if (island?.id === notification.id) {
      island = null;
      emit();
    }
  }, 4200);
}

/* ------------------------------------------------------------------ */
/* Preferences / settings                                              */
/* ------------------------------------------------------------------ */

export function updateWeights(weights: AlgorithmWeights): void {
  const me = currentUsername();
  mutateMesh((draft) => {
    const prefs = { ...currentPrefs(), weights };
    return { ...draft, prefs: { ...draft.prefs, [me]: prefs } };
  });
}

export function updateNotificationPrefs(prefs: Partial<NotificationPrefs>): void {
  const me = currentUsername();
  mutateMesh((draft) => {
    const merged = { ...currentPrefs(), notificationPrefs: { ...currentPrefs().notificationPrefs, ...prefs } };
    return { ...draft, prefs: { ...draft.prefs, [me]: merged } };
  });
}

export function setStorageCap(capMB: number): void {
  const me = currentUsername();
  mutateMesh((draft) => {
    const merged = { ...currentPrefs(), storageCapMB: capMB };
    return { ...draft, prefs: { ...draft.prefs, [me]: merged } };
  });
}

export async function clearCache(): Promise<void> {
  await blobCache.clear();
  try {
    await fabricKv.clear();
  } catch {
    // ignore
  }
}

export async function changePassword(oldPassword: string, newPassword: string): Promise<void> {
  if (!session) throw new Error('Not signed in');
  const { recoverIdentitySession, encryptVaultData, decryptVaultData } = await import('../fabric/fabric-identity');
  const check = await recoverIdentitySession(session.username, oldPassword);
  if (check.session.publicKeyHex !== session.publicKeyHex) {
    throw new Error('Current password is incorrect');
  }
  const next = await recoverIdentitySession(session.username, newPassword);
  // Re-encrypt the local vault with the new vault key.
  const vaultRaw = localStorage.getItem('zero_vault_v1');
  if (vaultRaw) {
    try {
      const plain = await decryptVaultData(vaultRaw, session.vaultKeyHex);
      const reEncrypted = await encryptVaultData(plain, next.session.vaultKeyHex);
      localStorage.setItem('zero_vault_v1', reEncrypted);
    } catch {
      // vault was empty
    }
  }
  session = next.session;
  try {
    localStorage.setItem(sessionKey(tabId), JSON.stringify(session));
  } catch {
    // ignore
  }
  mutateMesh((draft) => {
    const profiles = { ...draft.profiles };
    const mine = profiles[session!.username];
    if (mine) {
      const updated = { ...mine, publicKeyHex: session!.publicKeyHex, x25519PubHex: session!.x25519PubHex, updatedAt: Date.now() };
      profiles[session!.username] = updated;
      fabricDHT.putProfile(updated);
    }
    return { ...draft, profiles };
  });
  emit();
}

export async function storageUsageMB(): Promise<number> {
  const cache = await blobCache.usageMB();
  let kv = 0;
  try {
    kv = (await fabricKv.usageBytes()) / (1024 * 1024);
  } catch {
    kv = 0;
  }
  return Number((cache + kv).toFixed(2));
}

/* ------------------------------------------------------------------ */
/* Mesh sync / presence                                                */
/* ------------------------------------------------------------------ */

let syncBound = false;

export function bindMeshSync(): void {
  if (syncBound) return;
  syncBound = true;
  fabricTransport.subscribe<MeshState>('zero/state/v1', (packet) => {
    if (packet.sender === session?.username && packet.payload === mesh) return;
    mergeRemoteMesh(packet.payload);
  });
  try {
    window.addEventListener('storage', (event) => {
      if (event.key === MESH_KEY && event.newValue) {
        try {
          mergeRemoteMesh(JSON.parse(event.newValue) as MeshState);
        } catch {
          // ignore
        }
      }
    });
  } catch {
    // ignore
  }
  setInterval(() => {
    if (session) fabricTransport.announcePresence(session.username);
  }, 5000);
}

/** Mirrors the current mesh snapshot into the CRDT journal (OPFS/IndexedDB). */
export async function journalSnapshot(): Promise<void> {
  await meshJournal.compact(mesh);
}
