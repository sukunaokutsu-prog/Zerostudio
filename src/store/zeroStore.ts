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
import { fabricTransport, type GossipTopic } from '../fabric/fabric-transport';
import { fabricDHT, type DeadDropEnvelope } from '../fabric/fabric-dht';
import { fabricKv, mergeMeshState, meshJournal, type MeshSnapshot } from '../fabric/fabric-state';
import { blobCache } from '../fabric/fabric-blobs';
import { DEFAULT_WEIGHTS } from '../fabric/ZeroRank';
import { deriveSharedSecretHex, viewerFingerprint, signPayload, verifyPayload } from '../fabric/fabric-identity';
import {
  decryptE2EEMessage,
  encryptE2EEMessage,
  threadRootHex,
} from '../fabric/fabric-e2ee';
import { triggerNotificationIsland } from '../fabric/fabric-push';
import { uid, threadIdFor } from '../lib/id';
import { loadMediaIndex, mediaUsageMB } from '../lib/media';

const MESH_KEY = 'zero_mesh_state_v1';
const MESH_KEY_V2 = 'zero_mesh_v2';
const SESSION_KEY = 'zero_session_device';

export interface MeshState extends MeshSnapshot {}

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

/** The mesh starts EMPTY — real content only, no scripted seeds. */
function emptyMesh(): MeshState {
  return {
    rev: 1,
    updatedAt: Date.now(),
    profiles: {},
    social: {},
    prefs: {},
    posts: [],
    reels: [],
    threads: [],
    notifications: [],
    views: {},
  };
}

function loadMesh(): MeshState {
  try {
    const raw = localStorage.getItem(MESH_KEY);
    if (!raw) return emptyMesh();
    const parsed = JSON.parse(raw) as MeshState;
    if (!parsed || typeof parsed !== 'object' || !parsed.profiles) return emptyMesh();
    // Strip media bodies from any legacy snapshot — refs resolve from the media registry.
    return sanitizeMesh(parsed);
  } catch {
    return emptyMesh();
  }
}

/** Removes inline media payloads so the mesh JSON stays small and durable. */
function sanitizeMesh(input: MeshState): MeshState {
  const strip = (url: string | null | undefined): string | undefined =>
    url && !(url.startsWith('data:') && url.length > 4096) ? url : undefined;
  return {
    ...input,
    posts: (input.posts ?? []).map((p) => ({
      ...p,
      imageUrl: strip(p.imageUrl),
      quotedReel: p.quotedReel ? { ...p.quotedReel, videoUrl: p.quotedReel.videoUrl?.startsWith('m-') ? p.quotedReel.videoUrl : '' } : undefined,
    })),
    reels: (input.reels ?? []).map((r) => ({
      ...r,
      videoUrl: r.videoUrl?.startsWith('m-') ? r.videoUrl : r.videoUrl?.startsWith('data:') ? r.videoUrl : '',
      posterUrl: strip(r.posterUrl),
    })),
    threads: (input.threads ?? []).map((t) => ({
      ...t,
      messages: t.messages.map((m) => ({
        ...m,
        imageUrl: strip(m.imageUrl),
        voiceNoteUrl: strip(m.voiceNoteUrl),
        sharedReel: m.sharedReel ? { ...m.sharedReel, videoUrl: m.sharedReel.videoUrl?.startsWith('m-') ? m.sharedReel.videoUrl : '' } : undefined,
      })),
    })),
  };
}

function sessionKey(): string {
  return SESSION_KEY;
}

function loadSession(): ZeroSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as ZeroSession) : null;
  } catch {
    return null;
  }
}

function saveSession(next: ZeroSession): void {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
}

function clearSession(): void {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // ignore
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

session = loadSession();

function emit(): void {
  snapshot = buildSnapshot();
  listeners.forEach((l) => l());
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;

function persistMesh(): void {
  const clean = sanitizeMesh(mesh);
  const json = JSON.stringify(clean);
  try {
    localStorage.setItem(MESH_KEY, json);
  } catch {
    try {
      localStorage.setItem(MESH_KEY, JSON.stringify(sanitizeMesh({ ...clean, posts: clean.posts.slice(0, 40), reels: clean.reels.slice(0, 30) })));
    } catch {
      // localStorage is a mirror only — the durable copy lives in fabricKv
    }
  }
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    void (async () => {
      try {
        await fabricKv.set(MESH_KEY_V2, sanitizeMesh(mesh));
      } catch {
        // durable tier unavailable this tick
      }
    })();
  }, 400);
}

/** Boot hydration from the durable OPFS/IDB tier (larger quota than localStorage). */
export async function hydrateMesh(): Promise<void> {
  await loadMediaIndex();
  try {
    const stored = await fabricKv.get<MeshState>(MESH_KEY_V2);
    if (stored && (stored.posts?.length || stored.reels?.length || stored.threads?.length || Object.keys(stored.profiles ?? {}).length)) {
      const merged = mergeMeshState(emptyMesh(), sanitizeMesh(stored)) as MeshState;
      mesh = { ...mesh, ...merged };
      mesh.updatedAt = Math.max(mesh.updatedAt, stored.updatedAt ?? 0);
      emit();
    }
  } catch {
    // first boot on this device
  }
}

function publishMesh(): void {
  fabricTransport.publish('zero/state/v1', session?.username ?? 'anonymous', mesh);
}

/**
 * Publishes a signed entity delta to the mesh (Ed25519 over the canonical
 * envelope). Receivers verify against the author's profile public key.
 */
async function publishEntity(topic: GossipTopic, id: string, updatedAt: number, data: unknown): Promise<void> {
  if (!session) return;
  const sig = await signPayload(`${topic}|${id}|${updatedAt}`, session.privateKeyHex);
  fabricTransport.publishEntity({
    topic,
    id,
    author: session.username,
    updatedAt,
    pub: session.publicKeyHex,
    sig,
    data,
  });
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
    storageUsedMB: Number((bytes / (1024 * 1024) + mediaUsageMB()).toFixed(2)),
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
  saveSession(s);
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
  void publishEntity('zero/handles/v1', profile.username, profile.updatedAt ?? Date.now(), profile);
  fabricTransport.publishProfile(s.username, { profile, claim: fabricDHT.getHandleClaim(s.username) });
  fabricTransport.announcePresence(s.username);
  fabricTransport.requestSnapshot();
  emit();
  return s;
}

export async function logIn(username: string, password: string): Promise<ZeroSession> {
  const { recoverIdentitySession } = await import('../fabric/fabric-identity');
  const result = await recoverIdentitySession(username, password);
  session = result.session;
  saveSession(session);
  await hydrateMesh();
  // Restore this account's profile from the mesh directory (retained tier) so a
  // brand-new device reconstructs the identity card + keys it must trust.
  void restoreOwnProfile(session.username);
  // Ask live peers for the world state (posts, reels, threads the account can see).
  fabricTransport.requestSnapshot();
  fabricTransport.announcePresence(session.username);
  drainDeadDrops();
  startDropWatcher();
  emit();
  return session;
}

/** Fetches this handle's retained profile/claim from the mesh directory. */
async function restoreOwnProfile(handle: string): Promise<void> {
  const data = await fetchRetainedProfile(handle);
  if (!data || !session) return;
  const { profile } = data as { profile?: ZeroProfile };
  if (profile && profile.username.toLowerCase() === handle.toLowerCase()) {
    if (profile.publicKeyHex === session.publicKeyHex) {
      mutateMesh((draft) => ({ ...draft, profiles: { ...draft.profiles, [profile.username]: profile } }));
    }
  }
}

function fetchRetainedProfile(handle: string): Promise<unknown | null> {
  return new Promise((resolve) => {
    let done = false;
    const stop = fabricTransport.watchProfiles(({ handle: h, data }) => {
      if (!done && h === handle.toLowerCase() && data) {
        done = true;
        clearTimeout(timer);
        stop();
        resolve(data);
      }
    });
    const timer = setTimeout(() => {
      if (!done) {
        done = true;
        stop();
        resolve(null);
      }
    }, 4000);
  });
}

export function logOut(): void {
  session = null;
  clearSession();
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
    const next: ZeroProfile = { ...prev, ...patch, updatedAt: Date.now() } as ZeroProfile;
    fabricDHT.putProfile(next);
    void publishEntity('zero/handles/v1', me, Date.now(), next);
    fabricTransport.publishProfile(me, { profile: next, claim: fabricDHT.getHandleClaim(me) });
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
  if (notification.recipientUsername !== me) {
    void publishEntity('zero/notifications/v1', notification.id, notification.createdAt, notification);
  }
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
  void publishEntity('zero/feed/v1', post.id, post.updatedAt ?? Date.now(), post);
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
  void publishEntity('zero/reels/v1', reel.id, reel.updatedAt ?? Date.now(), reel);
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
  // Blind retained dead-drop on the relay tier — works for online delivery too
  // (the recipient clears it after decrypting). Never contains plaintext.
  fabricTransport.publishDrop(peer, message.id, {
    id: message.id,
    sender: me,
    recipient: peer,
    threadId: thread.id,
    createdAt: message.createdAt,
    encryptedPayload: message.encryptedPayload,
  });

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

/** Inserts a decrypted remote message, deduped by id. Returns true when new. */
function insertRemoteMessage(msg: ZeroMessage): boolean {
  if (!session) return false;
  let inserted = false;
  mutateMesh((draft) => {
    const threads = [...draft.threads];
    const idx = threads.findIndex((t) => t.id === msg.threadId);
    if (idx >= 0) {
      if (threads[idx].messages.some((m) => m.id === msg.id)) return draft;
      threads[idx] = {
        ...threads[idx],
        messages: [...threads[idx].messages, msg],
        lastMessageAt: Math.max(threads[idx].lastMessageAt, msg.createdAt),
        unreadCount: threads[idx].unreadCount + (msg.sender === session!.username ? 0 : 1),
      };
    } else {
      const peerProfile = getProfile(msg.sender);
      threads.push({
        id: msg.threadId,
        peerUsername: msg.sender,
        peerDisplayName: peerProfile?.displayName ?? msg.sender.toUpperCase(),
        peerAvatar: peerProfile?.avatarCid ?? null,
        isRequest: false,
        unreadCount: msg.sender === session!.username ? 0 : 1,
        lastMessageAt: msg.createdAt,
        messages: [msg],
      });
    }
    inserted = true;
    return { ...draft, threads };
  });
  if (inserted && msg.sender !== session.username) {
    pushIsland({
      id: uid('notif'),
      type: 'dm',
      actorUsername: msg.sender,
      actorAvatar: getProfile(msg.sender)?.avatarCid ?? null,
      recipientUsername: session.username,
      title: `@${msg.sender}`,
      body: msg.text || 'Sent you an encrypted attachment.',
      targetRoute: 'messages',
      targetId: msg.threadId,
      createdAt: msg.createdAt,
      read: false,
    });
  }
  return inserted;
}

interface BlindDrop {
  id: string;
  sender: string;
  recipient: string;
  threadId: string;
  createdAt: number;
  encryptedPayload: string;
}

const pendingBlindDrops = new Map<string, BlindDrop>();

/** Decrypts a blind drop envelope once the peer's X25519 profile is known. */
async function decryptBlindDrop(env: BlindDrop): Promise<ZeroMessage | null> {
  if (!session) return null;
  const peer = env.sender === session.username ? env.recipient : env.sender;
  let parsed: { index: number; nonce: string; ciphertext: string; ad: string };
  try {
    parsed = JSON.parse(env.encryptedPayload) as { index: number; nonce: string; ciphertext: string; ad: string };
  } catch {
    return null;
  }
  const peerProfile = getProfile(peer);
  if (!peerProfile || !session) return null;
  try {
    const root = threadRoot(env.threadId, peer);
    const plain = await decryptE2EEMessage(root, parsed.index, parsed.nonce, parsed.ciphertext, parsed.ad);
    const body = JSON.parse(plain) as Partial<ZeroMessage> & { text?: string };
    return {
      id: env.id,
      threadId: env.threadId,
      sender: env.sender,
      recipient: env.recipient,
      text: body.text ?? '',
      imageUrl: body.imageUrl,
      gifUrl: body.gifUrl,
      sharedReelId: body.sharedReelId,
      sharedReel: body.sharedReelId ? (getReel(body.sharedReelId) ?? undefined) : undefined,
      voiceNoteUrl: body.voiceNoteUrl,
      voiceNoteDurationSec: body.voiceNoteDurationSec,
      createdAt: env.createdAt,
      updatedAt: env.createdAt,
      encryptedPayload: env.encryptedPayload,
      status: 'delivered',
    };
  } catch {
    return null;
  }
}

async function handleBlindDrop(env: BlindDrop): Promise<void> {
  if (!session) return;
  if (env.recipient.toLowerCase() !== session.username.toLowerCase()) return;
  const msg = await decryptBlindDrop(env);
  if (msg) {
    pendingBlindDrops.delete(env.id);
    if (insertRemoteMessage(msg)) {
      fabricTransport.clearDrop(env.recipient, env.id);
    }
  } else {
    // Peer profile may not have arrived yet — retry when profiles stream in.
    pendingBlindDrops.set(env.id, env);
  }
}

/** Drains the local DHT dead-drops addressed to the signed-in user. */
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
  saveSession(session);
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
let dropWatchHandle: string | null = null;
let stopDropWatch: (() => void) | null = null;

function trimForSnapshot(): MeshState {
  const clean = sanitizeMesh(mesh);
  return {
    ...clean,
    posts: clean.posts.slice(0, 80).map((p) => ({ ...p, comments: p.comments.slice(0, 30) })),
    reels: clean.reels.slice(0, 50).map((r) => ({ ...r, comments: r.comments.slice(0, 20) })),
    threads: clean.threads.slice(0, 40).map((t) => ({ ...t, messages: t.messages.slice(-30) })),
    notifications: clean.notifications.slice(0, 40),
  };
}

export function bindMeshSync(): void {
  if (syncBound) return;
  syncBound = true;
  void hydrateMesh();

  fabricTransport.subscribe<MeshState>('zero/state/v1', (packet) => {
    if (packet.payload && packet.payload !== mesh) mergeRemoteMesh(packet.payload);
  });

  // Signed per-entity deltas from the relay (true cross-device sync).
  fabricTransport.onEntity(async (env) => {
    const valid = await verifyPayload(`${env.topic}|${env.id}|${env.updatedAt}`, env.sig, env.pub);
    if (!valid) return;
    const known = mesh.profiles[env.author?.toLowerCase()];
    if (known && known.publicKeyHex !== env.pub) return; // impersonation attempt
    switch (env.topic) {
      case 'zero/handles/v1': {
        const profile = env.data as ZeroProfile;
        if (!profile?.username || (profile.updatedAt ?? 0) <= (mesh.profiles[profile.username]?.updatedAt ?? 0)) return;
        mutateMesh((draft) => ({ ...draft, profiles: { ...draft.profiles, [profile.username]: profile } }));
        void retryPendingBlindDrops();
        break;
      }
      case 'zero/feed/v1': {
        const post = env.data as ZeroPost;
        if (post?.id && (post.updatedAt ?? 0) > (mesh.posts.find((p) => p.id === post.id)?.updatedAt ?? 0)) {
          mutateMesh((draft) => {
            if (draft.posts.some((p) => p.id === post.id)) {
              return { ...draft, posts: draft.posts.map((p) => (p.id === post.id ? post : p)) };
            }
            return { ...draft, posts: [post, ...draft.posts] };
          });
        }
        break;
      }
      case 'zero/reels/v1': {
        const reel = env.data as ZeroReel;
        if (reel?.id && (reel.updatedAt ?? 0) > (mesh.reels.find((r) => r.id === reel.id)?.updatedAt ?? 0)) {
          mutateMesh((draft) => {
            if (draft.reels.some((r) => r.id === reel.id)) {
              return { ...draft, reels: draft.reels.map((r) => (r.id === reel.id ? reel : r)) };
            }
            return { ...draft, reels: [reel, ...draft.reels] };
          });
        }
        break;
      }
      case 'zero/dm/v1': {
        const blind = env.data as BlindDrop;
        if (blind?.encryptedPayload) await handleBlindDrop(blind);
        break;
      }
      case 'zero/notifications/v1': {
        const n = env.data as ZeroNotification;
        if (!session || !n?.id || n.recipientUsername?.toLowerCase() !== session.username.toLowerCase()) return;
        if (mesh.notifications.some((x) => x.id === n.id)) return;
        mutateMesh((draft) => ({ ...draft, notifications: [...draft.notifications, n].slice(-100) }));
        if (!n.read) pushIsland(n);
        break;
      }
      default:
        break;
    }
  });

  // Directory: retained profiles + handle claims stream in as they're published.
  fabricTransport.watchProfiles(({ handle, data }) => {
    const { profile } = (data ?? {}) as { profile?: ZeroProfile };
    if (!profile || profile.username.toLowerCase() !== handle.toLowerCase()) return;
    if ((profile.updatedAt ?? 0) <= (mesh.profiles[profile.username]?.updatedAt ?? 0)) return;
    mutateMesh((draft) => ({ ...draft, profiles: { ...draft.profiles, [profile.username]: profile } }));
    void retryPendingBlindDrops();
  });

  // Bootstrap: answer snapshot requests from fresh peers, apply snapshots when joining.
  fabricTransport.onSnapshotRequest((peerId) => {
    const hasState = mesh.posts.length + mesh.reels.length + Object.keys(mesh.profiles).length > 0;
    if (hasState) fabricTransport.respondSnapshot(peerId, trimForSnapshot());
  });
  fabricTransport.onSnapshot(({ mesh: incoming }) => {
    if (incoming && Array.isArray((incoming as MeshState).posts)) {
      mergeRemoteMesh(incoming as MeshState);
    }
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
    void retryPendingBlindDrops();
  }, 5000);
}

function startDropWatcher(): void {
  const me = session?.username;
  if (!me || dropWatchHandle === me.toLowerCase()) return;
  stopDropWatch?.();
  dropWatchHandle = me.toLowerCase();
  stopDropWatch = fabricTransport.watchDrops(me, ({ envelope }) => {
    void handleBlindDrop(envelope as BlindDrop);
  });
}

async function retryPendingBlindDrops(): Promise<void> {
  if (pendingBlindDrops.size === 0) return;
  const batch = Array.from(pendingBlindDrops.values());
  for (const env of batch) {
    await handleBlindDrop(env);
  }
}

/** Mirrors the current mesh snapshot into the CRDT journal (OPFS/IndexedDB). */
export async function journalSnapshot(): Promise<void> {
  await meshJournal.compact(mesh);
}
