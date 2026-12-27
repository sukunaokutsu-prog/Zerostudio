export type AccountPrivacy = 'public' | 'private';

export interface ZeroProfile {
  username: string; // 3-20 chars, lowercase alphanumeric + _
  displayName: string;
  bio: string;
  avatarCid: string | null; // blob CID or data URL for PFP
  publicKeyHex: string;
  x25519PubHex: string;
  privacy: AccountPrivacy;
  createdAt: number;
  updatedAt?: number;
  followersCount: number;
  followingCount: number;
  totalViews: number;
  powNonce?: number;
}

export interface ZeroSession {
  username: string;
  publicKeyHex: string;
  privateKeyHex: string;
  x25519PubHex: string;
  x25519PrivHex: string;
  recoveryPhrase: string[];
  vaultKeyHex: string;
  createdAt: number;
}

export interface ZeroComment {
  id: string;
  postId: string;
  author: string;
  authorAvatar: string | null;
  text: string;
  gifUrl?: string;
  createdAt: number;
  likes: number;
  likedByMe?: boolean;
  replies: ZeroComment[];
}

export interface ZeroPost {
  id: string;
  author: string;
  authorDisplayName: string;
  authorAvatar: string | null;
  content: string;
  imageUrl?: string;
  quotedReelId?: string;
  quotedReel?: ZeroReel;
  createdAt: number;
  updatedAt?: number;
  likes: number;
  dislikes: number;
  commentsCount: number;
  reposts: number;
  views: number;
  likedByMe?: boolean;
  dislikedByMe?: boolean;
  repostedByMe?: boolean;
  repostedBy?: string;
  isReelRepost?: boolean;
  comments: ZeroComment[];
  signature?: string;
}

export interface ZeroReel {
  id: string;
  author: string;
  authorDisplayName: string;
  authorAvatar: string | null;
  caption: string;
  videoUrl: string; // blob URL or synthetic canvas data stream
  posterUrl?: string;
  durationSec: number;
  codec: string;
  originalSizeMB: number;
  compressedSizeMB: number;
  chunksCount: number;
  erasureScheme: string;
  createdAt: number;
  updatedAt?: number;
  likes: number;
  dislikes: number;
  commentsCount: number;
  shares: number;
  views: number;
  likedByMe?: boolean;
  dislikedByMe?: boolean;
  tags: string[];
  comments: ZeroComment[];
  accentPattern?: 'mono-grid' | 'kinetic-wave' | 'orbital' | 'type-pulse';
}

export interface ZeroMessage {
  id: string;
  threadId: string;
  sender: string;
  recipient: string;
  text: string;
  imageUrl?: string;
  gifUrl?: string;
  sharedReelId?: string;
  sharedReel?: ZeroReel;
  voiceNoteUrl?: string;
  voiceNoteDurationSec?: number;
  createdAt: number;
  updatedAt?: number;
  encryptedPayload: string;
  status: 'queued_dht' | 'delivered' | 'read';
}

export interface ZeroThread {
  id: string;
  peerUsername: string;
  peerDisplayName: string;
  peerAvatar: string | null;
  isRequest: boolean;
  unreadCount: number;
  lastMessageAt: number;
  messages: ZeroMessage[];
}

export type NotificationType =
  | 'like'
  | 'comment'
  | 'follow'
  | 'follow_request'
  | 'dm'
  | 'repost'
  | 'mention';

export interface ZeroNotification {
  id: string;
  type: NotificationType;
  actorUsername: string;
  actorAvatar: string | null;
  recipientUsername: string;
  title: string;
  body: string;
  targetRoute: RouteName;
  targetId?: string;
  createdAt: number;
  read: boolean;
}

export interface AlgorithmWeights {
  watchCompletion: number;
  rewatch: number;
  likes: number;
  shares: number;
  followingBoost: number;
  wildcardDiscovery: number;
}

export interface MeshStats {
  connectedPeers: number;
  dhtNodes: number;
  storageUsedMB: number;
  storageCapMB: number;
  relayStatus: 'connected' | 'syncing' | 'offline';
  activeRelays: string[];
}

export interface NotificationPrefs {
  dms: boolean;
  social: boolean;
  sound: boolean;
  preview: boolean;
}

export interface UserPrefs {
  weights: AlgorithmWeights;
  notificationPrefs: NotificationPrefs;
  storageCapMB: number;
}

export type RouteName =
  | 'home'
  | 'reels'
  | 'messages'
  | 'notifications'
  | 'profile'
  | 'settings'
  | 'search';
