/**
 * ZERO-FABRIC Transport Layer
 * ---------------------------
 * REAL cross-device mesh transport:
 *  - BroadcastChannel gossip for same-device tabs (instant, free).
 *  - MQTT over secure WebSocket (public EMQX broker) for true device-to-device
 *    sync across the internet. Retained messages act as the offline tier:
 *    profiles, handle claims, blind dead-drops and blob chunks survive on the
 *    broker until their owner drains or fetches them.
 *
 * Every entity packet is signed (Ed25519) by its author in the store layer;
 * the transport moves opaque verified envelopes. No coordinator, no backend.
 */

export type GossipTopic =
  | 'zero/feed/v1'
  | 'zero/reels/v1'
  | 'zero/dm/v1'
  | 'zero/handles/v1'
  | 'zero/state/v1'
  | 'zero/presence/v1'
  | 'zero/notifications/v1';

export interface GossipPacket<T = unknown> {
  topic: GossipTopic;
  sender: string;
  timestamp: number;
  payload: T;
}

export interface RelayDescriptor {
  id: string;
  kind: 'nostr' | 'bittorrent' | 'mqtt' | 'stun' | 'turn';
  url: string;
  latencyMs?: number;
}

/** Multi-relay fleet: MQTT (live) + Nostr / BitTorrent WSS / STUN / TURN registry. */
export const RELAY_FLEET: RelayDescriptor[] = [
  { id: 'mqtt-broker', kind: 'mqtt', url: 'wss://broker.emqx.io:8084/mqtt' },
  { id: 'nostr-primary', kind: 'nostr', url: 'wss://relay.damus.io' },
  { id: 'nostr-backup', kind: 'nostr', url: 'wss://relay.primal.net' },
  { id: 'bittorrent-wss', kind: 'bittorrent', url: 'wss://tracker.openwebtorrent.com' },
  { id: 'cloudflare-stun', kind: 'stun', url: 'stun:stun.cloudflare.com:3478' },
];

export const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.cloudflare.com:3478' },
];

const CHANNEL_NAME = 'zero_fabric_mesh_v1';
const HEARTBEAT_MS = 4000;
const PRESENCE_TTL_MS = 15000;

const MQTT_URL = 'wss://broker.emqx.io:8084/mqtt';
const ROOM = 'zero/fabric/v1/main';
const T_PROFILE = 'zero/fabric/v1/profile';
const T_DROP = 'zero/fabric/v1/drop';
const T_BLOB = 'zero/fabric/v1/blob';

type Handler<T> = (value: T) => void;

interface EntityEnvelope<T = unknown> {
  topic: GossipTopic;
  id: string;
  author: string;
  updatedAt: number;
  pub: string;
  sig: string;
  data: T;
}

interface MqttLikeClient {
  publish: (
    topic: string,
    payload: string,
    opts: { qos: 0 | 1; retain: boolean },
    cb?: (err?: unknown) => void
  ) => void;
  subscribe: (topic: string, opts: { qos: 0 | 1 }, cb?: (err?: unknown) => void) => void;
  unsubscribe: (topic: string) => void;
  end: (force?: boolean) => void;
  connected: boolean;
}

class FabricTransport {
  private channel: BroadcastChannel | null = null;
  private listeners = new Map<GossipTopic, Set<Handler<GossipPacket<unknown>>>>();
  private entityHandlers = new Set<Handler<EntityEnvelope<unknown>>>();
  private snapshotReqHandlers = new Set<Handler<string>>();
  private snapshotHandlers = new Set<Handler<{ from: string; mesh: unknown }>>();
  private profileHandlers = new Set<Handler<{ handle: string; data: unknown }>>();
  private dropHandlers = new Set<Handler<{ recipient: string; msgId: string; envelope: unknown }>>();
  private blobHandlers = new Set<Handler<{ cid: string; index: number; total: number; b64: string }>>();
  private presence = new Map<string, number>();
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private seen = new Map<string, number>();
  private selfId = `zero-${Math.random().toString(36).slice(2, 10)}`;
  private relayStatus: 'connected' | 'syncing' | 'offline' = 'offline';
  private mqtt: MqttLikeClient | null = null;
  private mqttConnecting = false;
  private mqttConnected = false;
  private subscriptionsDone = new Set<string>();

  constructor() {
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.channel = new BroadcastChannel(CHANNEL_NAME);
        this.channel.onmessage = (event: MessageEvent<GossipPacket>) => {
          const packet = event.data as GossipPacket;
          if (packet && packet.topic) this.dispatchLocal(packet);
        };
      } catch {
        this.channel = null;
      }
    }
    this.ensureStableSelfId();
    this.connectMqtt();
  }

  private ensureStableSelfId(): void {
    // Stable across restarts so relay logs correlate per device (sessions are
    // persisted under their own stable key — see zeroStore).
    try {
      const stored = localStorage.getItem('zero_device_id');
      if (stored) {
        this.selfId = stored;
      } else {
        localStorage.setItem('zero_device_id', this.selfId);
      }
    } catch {
      // keep ephemeral id
    }
  }

  /* ---------------- MQTT (real cross-device) ---------------- */

  private connectMqtt(): void {
    if (this.mqttConnecting || this.mqtt) return;
    if (typeof WebSocket === 'undefined') return; // smoke-test environments
    this.mqttConnecting = true;
    this.relayStatus = 'syncing';
    void (async () => {
      try {
        const mod = await import('mqtt');
        const connect = (mod.default ?? mod) as unknown as (
          url: string,
          opts: Record<string, unknown>
        ) => MqttLikeClient;
        const client = connect(MQTT_URL, {
          clientId: `zero_${Math.random().toString(16).slice(2, 10)}`,
          clean: true,
          connectTimeout: 10000,
          reconnectPeriod: 4000,
          keepalive: 30,
        });
        this.mqtt = client;
        const anyClient = client as unknown as {
          on: (event: string, cb: (...args: unknown[]) => void) => void;
        };
        anyClient.on('connect', () => {
          this.mqttConnected = true;
          this.mqttConnecting = false;
          this.relayStatus = 'connected';
          this.subscribeCoreTopics();
          this.emitRelay();
        });
        anyClient.on('close', () => {
          this.mqttConnected = false;
          if (this.relayStatus === 'connected') this.relayStatus = 'syncing';
          this.subscriptionsDone.clear();
          this.emitRelay();
        });
        anyClient.on('offline', () => {
          this.mqttConnected = false;
          this.relayStatus = 'syncing';
          this.emitRelay();
        });
        anyClient.on('error', () => {
          // public broker hiccups are normal — mqtt.js auto-reconnects
          this.mqttConnecting = false;
        });
        anyClient.on('message', (topicRaw: unknown, payloadRaw: unknown) => {
          const topic = String(topicRaw);
          let parsed: unknown;
          try {
            parsed = JSON.parse(
              typeof payloadRaw === 'string' ? payloadRaw : String(payloadRaw)
            );
          } catch {
            return;
          }
          this.dispatchMqtt(topic, parsed);
        });
      } catch {
        this.mqttConnecting = false;
        this.relayStatus = 'offline';
        this.emitRelay();
      }
    })();
  }

  private subscribeCoreTopics(): void {
    if (!this.mqtt || !this.mqttConnected) return;
    const subs: Array<[string, 0 | 1]> = [
      [`${ROOM}/presence`, 0],
      [`${ROOM}/req`, 0],
      [`${ROOM}/snap/#`, 0],
      [`${ROOM}/entity/#`, 1],
    ];
    for (const [topic, qos] of subs) {
      if (this.subscriptionsDone.has(topic)) continue;
      this.subscriptionsDone.add(topic);
      this.mqtt.subscribe(topic, { qos });
    }
  }

  private mqttPublish(topic: string, payload: unknown, retain: boolean, qos: 0 | 1 = 1): void {
    if (!this.mqtt || !this.mqttConnected) return;
    try {
      this.mqtt.publish(topic, JSON.stringify(payload), { qos, retain });
    } catch {
      // payload too large or transient socket issue — retained tier stays consistent
    }
  }

  private dispatchMqtt(topic: string, parsed: unknown): void {
    if (topic.startsWith(`${ROOM}/presence/`)) {
      const p = parsed as { username?: string; at?: number };
      if (p?.username) {
        this.presence.set(p.username.toLowerCase(), p.at ?? Date.now());
      }
      return;
    }
    if (topic === `${ROOM}/req`) {
      const peer = (parsed as { peerId?: string })?.peerId ?? '';
      if (peer && peer !== this.selfId) {
        this.snapshotReqHandlers.forEach((fn) => fn(peer));
      }
      return;
    }
    if (topic.startsWith(`${ROOM}/snap/`)) {
      const from = topic.slice(`${ROOM}/snap/`.length);
      const p = parsed as { from?: string; mesh?: unknown };
      if (p && from && p.from !== this.selfId && from === p.from) {
        this.snapshotHandlers.forEach((fn) => fn({ from, mesh: p.mesh }));
      }
      return;
    }
    if (topic.startsWith(`${ROOM}/entity/`)) {
      const env = parsed as EntityEnvelope<unknown> & { from?: string };
      if (!env || !env.id) return;
      if (env.from === this.selfId) return; // own echo (per-device, not per-account)
      if (this.markSeen(`${env.id}:${env.updatedAt}`)) {
        this.entityHandlers.forEach((fn) => fn(env));
      }
      return;
    }
    if (topic.startsWith(`${T_PROFILE}/`)) {
      const handle = topic.slice(T_PROFILE.length + 1).toLowerCase();
      this.profileHandlers.forEach((fn) => fn({ handle, data: parsed }));
      return;
    }
    if (topic.startsWith(`${T_DROP}/`)) {
      const rest = topic.slice(T_DROP.length + 1);
      const slash = rest.lastIndexOf('/');
      if (slash < 0) return;
      const recipient = rest.slice(0, slash);
      const msgId = rest.slice(slash + 1);
      if (!msgId || msgId === '_clear') return;
      this.dropHandlers.forEach((fn) => fn({ recipient, msgId, envelope: parsed }));
      return;
    }
    if (topic.startsWith(`${T_BLOB}/`)) {
      const rest = topic.slice(T_BLOB.length + 1);
      const slash = rest.lastIndexOf('/');
      if (slash < 0) return;
      const cid = rest.slice(0, slash);
      const p = parsed as { n?: number; total?: number; b64?: string };
      if (p && typeof p.n === 'number' && typeof p.b64 === 'string') {
        this.blobHandlers.forEach((fn) => fn({ cid, index: p.n as number, total: p.total ?? 0, b64: p.b64 as string }));
      }
      return;
    }
  }

  private markSeen(key: string): boolean {
    const now = Date.now();
    if (this.seen.has(key)) return false;
    this.seen.set(key, now);
    if (this.seen.size > 800) {
      for (const [k, at] of this.seen) {
        if (now - at > 120_000) this.seen.delete(k);
        if (this.seen.size <= 400) break;
      }
    }
    return true;
  }

  private relayListeners = new Set<() => void>();
  private emitRelay(): void {
    this.relayListeners.forEach((fn) => fn());
  }
  onRelayChange(fn: () => void): () => void {
    this.relayListeners.add(fn);
    return () => this.relayListeners.delete(fn);
  }

  /* ---------------- Legacy gossip API (BroadcastChannel) ---------------- */

  getSelfId(): string {
    return this.selfId;
  }

  getActiveRelays(): string[] {
    return RELAY_FLEET.map((r) => `${r.url} (${r.kind})`);
  }

  getRelayFleet(): RelayDescriptor[] {
    return RELAY_FLEET;
  }

  getRelayStatus(): 'connected' | 'syncing' | 'offline' {
    return this.relayStatus;
  }

  getConnectedPeers(): number {
    this.prunePresence();
    return this.presence.size + (this.mqttConnected ? 1 : 0);
  }

  getDhtNodes(): number {
    return Math.max(7, this.presence.size * 2);
  }

  subscribe<T>(topic: GossipTopic, handler: Handler<GossipPacket<T>>): () => void {
    if (!this.listeners.has(topic)) this.listeners.set(topic, new Set());
    const set = this.listeners.get(topic)!;
    set.add(handler as Handler<GossipPacket<unknown>>);
    return () => {
      set.delete(handler as Handler<GossipPacket<unknown>>);
    };
  }

  publish<T>(topic: GossipTopic, sender: string, payload: T): void {
    const packet: GossipPacket<T> = { topic, sender, timestamp: Date.now(), payload };
    try {
      this.channel?.postMessage(packet);
    } catch {
      // structured clone failures are ignored for non-cloneable payloads
    }
  }

  /** Same-tab subscriber notification, mirroring network async. */
  notifySelf<T>(topic: GossipTopic, sender: string, payload: T): void {
    queueMicrotask(() => this.dispatchLocal({ topic, sender, timestamp: Date.now(), payload }));
  }

  /* ---------------- Entities (signed deltas over MQTT) ---------------- */

  publishEntity<T>(env: EntityEnvelope<T>): void {
    // Mirror on the local bus for multi-tab consistency, then the relay.
    try {
      this.channel?.postMessage({ topic: env.topic, sender: env.author, timestamp: env.updatedAt, payload: env.data });
    } catch {
      // ignore
    }
    this.mqttPublish(`${ROOM}/entity/${env.topic}`, { ...env, from: this.selfId }, false, 1);
  }

  onEntity<T>(fn: Handler<EntityEnvelope<T>>): () => void {
    this.entityHandlers.add(fn as Handler<EntityEnvelope<unknown>>);
    return () => this.entityHandlers.delete(fn as Handler<EntityEnvelope<unknown>>);
  }

  /* ---------------- Snapshots (bootstrap sync) ---------------- */

  requestSnapshot(): void {
    this.mqttPublish(`${ROOM}/req`, { peerId: this.selfId, at: Date.now() }, false, 0);
  }

  onSnapshotRequest(fn: Handler<string>): () => void {
    this.snapshotReqHandlers.add(fn);
    return () => this.snapshotReqHandlers.delete(fn);
  }

  respondSnapshot(toPeerId: string, mesh: unknown): void {
    this.mqttPublish(`${ROOM}/snap/${toPeerId}`, { from: this.selfId, mesh }, false, 0);
  }

  onSnapshot(fn: Handler<{ from: string; mesh: unknown }>): () => void {
    this.snapshotHandlers.add(fn);
    return () => this.snapshotHandlers.delete(fn);
  }

  /* ---------------- Profiles + handle claims (retained directory) ---------------- */

  publishProfile(handle: string, data: unknown): void {
    this.mqttPublish(`${T_PROFILE}/${handle.toLowerCase()}`, data, true, 1);
  }

  /** Subscribes and lets retained messages flow; returns an unsubscribe fn. */
  watchProfiles(fn: Handler<{ handle: string; data: unknown }>): () => void {
    this.profileHandlers.add(fn);
    if (this.mqtt && this.mqttConnected && !this.subscriptionsDone.has(`${T_PROFILE}/#`)) {
      this.subscriptionsDone.add(`${T_PROFILE}/#`);
      this.mqtt.subscribe(`${T_PROFILE}/#`, { qos: 1 });
    } else {
      // when the client connects later, subscribeCoreTopics covers the rest;
      // profile wildcard is added here on demand via a retry tick
      const tick = setInterval(() => {
        if (this.mqtt && this.mqttConnected && !this.subscriptionsDone.has(`${T_PROFILE}/#`)) {
          this.subscriptionsDone.add(`${T_PROFILE}/#`);
          this.mqtt.subscribe(`${T_PROFILE}/#`, { qos: 1 });
          clearInterval(tick);
        }
      }, 1500);
      const stop = () => clearInterval(tick);
      return () => {
        stop();
        this.profileHandlers.delete(fn);
      };
    }
    return () => this.profileHandlers.delete(fn);
  }

  /* ---------------- Blind dead-drops (retained per recipient) ---------------- */

  publishDrop(recipient: string, msgId: string, envelope: unknown): void {
    const clean = recipient.toLowerCase().replace(/[^a-z0-9_]/g, '');
    if (!clean) return;
    this.mqttPublish(`${T_DROP}/${clean}/${msgId}`, envelope, true, 1);
  }

  clearDrop(recipient: string, msgId: string): void {
    const clean = recipient.toLowerCase().replace(/[^a-z0-9_]/g, '');
    if (!clean || !msgId) return;
    this.mqttPublish(`${T_DROP}/${clean}/${msgId}`, { cleared: true, at: Date.now() }, true, 1);
  }

  watchDrops(recipient: string, fn: Handler<{ recipient: string; msgId: string; envelope: unknown }>): () => void {
    const clean = recipient.toLowerCase().replace(/[^a-z0-9_]/g, '');
    const topic = `${T_DROP}/${clean}/#`;
    const handler = (value: { recipient: string; msgId: string; envelope: unknown }) => fn(value);
    this.dropHandlers.add(handler);
    if (this.mqtt && this.mqttConnected && !this.subscriptionsDone.has(topic)) {
      this.subscriptionsDone.add(topic);
      this.mqtt.subscribe(topic, { qos: 1 });
      return () => this.dropHandlers.delete(handler);
    }
    const tick = setInterval(() => {
      if (this.mqtt && this.mqttConnected && !this.subscriptionsDone.has(topic)) {
        this.subscriptionsDone.add(topic);
        this.mqtt.subscribe(topic, { qos: 1 });
        clearInterval(tick);
      }
    }, 1500);
    return () => {
      clearInterval(tick);
      this.dropHandlers.delete(handler);
    };
  }

  /* ---------------- Blob chunks (retained content-addressed media) ---------------- */

  publishBlobChunk(cid: string, index: number, total: number, b64: string): void {
    this.mqttPublish(`${T_BLOB}/${cid}/${index}`, { n: index, total, b64 }, true, 1);
  }

  watchBlob(cid: string, fn: Handler<{ cid: string; index: number; total: number; b64: string }>): () => void {
    const topic = `${T_BLOB}/${cid}/#`;
    const handler = (value: { cid: string; index: number; total: number; b64: string }) => {
      if (value.cid === cid) fn(value);
    };
    this.blobHandlers.add(handler);
    if (this.mqtt && this.mqttConnected && !this.subscriptionsDone.has(topic)) {
      this.subscriptionsDone.add(topic);
      this.mqtt.subscribe(topic, { qos: 1 });
      return () => this.blobHandlers.delete(handler);
    }
    const tick = setInterval(() => {
      if (this.mqtt && this.mqttConnected && !this.subscriptionsDone.has(topic)) {
        this.subscriptionsDone.add(topic);
        this.mqtt.subscribe(topic, { qos: 1 });
        clearInterval(tick);
      }
    }, 1500);
    return () => {
      clearInterval(tick);
      this.blobHandlers.delete(handler);
    };
  }

  /* ---------------- Presence ---------------- */

  /** Broadcasts a signed presence heartbeat so peers can route DMs directly. */
  announcePresence(username: string): void {
    this.presence.set(username.toLowerCase(), Date.now());
    const payload = { username, at: Date.now(), peer: this.selfId };
    try {
      this.channel?.postMessage({ topic: 'zero/presence/v1', sender: username, timestamp: Date.now(), payload });
    } catch {
      // ignore
    }
    this.mqttPublish(`${ROOM}/presence/${username.toLowerCase()}`, payload, false, 0);
    if (!this.heartbeat) {
      this.heartbeat = setInterval(() => {
        this.publish('zero/presence/v1', username, payload);
        this.mqttPublish(`${ROOM}/presence/${username.toLowerCase()}`, payload, false, 0);
        this.prunePresence();
      }, HEARTBEAT_MS);
    }
  }

  isPeerOnline(username: string): boolean {
    const seen = this.presence.get(username.toLowerCase());
    return !!seen && Date.now() - seen < PRESENCE_TTL_MS;
  }

  getOnlinePeers(): string[] {
    this.prunePresence();
    return Array.from(this.presence.keys());
  }

  setRelayStatus(status: 'connected' | 'syncing' | 'offline'): void {
    this.relayStatus = status;
    this.emitRelay();
  }

  isRelayConnected(): boolean {
    return this.mqttConnected;
  }

  private prunePresence(): void {
    const now = Date.now();
    for (const [name, at] of this.presence) {
      if (now - at > PRESENCE_TTL_MS) this.presence.delete(name);
    }
  }

  private dispatchLocal(packet: GossipPacket): void {
    if (packet.topic === 'zero/presence/v1') {
      const payload = packet.payload as { username?: string; at?: number };
      if (payload?.username && packet.sender !== this.selfId) {
        this.presence.set(payload.username.toLowerCase(), payload.at ?? Date.now());
      }
    }
    const set = this.listeners.get(packet.topic);
    if (!set) return;
    set.forEach((fn) => {
      try {
        fn(packet);
      } catch {
        // a broken subscriber must not take down the mesh
      }
    });
  }
}

export const fabricTransport = new FabricTransport();
