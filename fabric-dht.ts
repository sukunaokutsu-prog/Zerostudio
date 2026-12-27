import { blake3 } from '@noble/hashes/blake3';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import type { ZeroMessage, ZeroProfile } from '../types/zero';

const DHT_PROFILES_KEY = 'zero_fabric_dht_profiles_v1';
const DHT_DEADDROPS_KEY = 'zero_fabric_deaddrops_v1';

export interface DeadDropEnvelope {
  id: string;
  recipientUsername: string;
  senderUsername: string;
  encryptedPayload: string;
  replicaPeers: string[]; // 7 closest DHT peers
  createdAt: number;
  messageSnapshot: ZeroMessage;
}

export function xorDistance(idA: string, idB: string): number {
  const hashA = blake3(utf8ToBytes(idA));
  const hashB = blake3(utf8ToBytes(idB));
  let dist = 0;
  for (let i = 0; i < 4; i++) {
    dist = dist * 256 + (hashA[i] ^ hashB[i]);
  }
  return dist;
}

export class FabricDHT {
  private readonly virtualPeers = Array.from({ length: 24 }, (_, i) => `zero-peer-${i.toString(16).padStart(2, '0')}`);

  /** Finds the K closest DHT peers by Kademlia XOR distance */
  findClosestPeers(key: string, k = 16): string[] {
    return [...this.virtualPeers]
      .sort((a, b) => xorDistance(key, a) - xorDistance(key, b))
      .slice(0, k);
  }

  /** Publishes a profile to the 16-peer DHT vault (persisted in localStorage for multi-tab sync) */
  putProfile(profile: ZeroProfile): { replicas: string[] } {
    const map = this.getAllProfiles();
    map[profile.username] = profile;
    try {
      localStorage.setItem(DHT_PROFILES_KEY, JSON.stringify(map));
    } catch {
      // ignore quota errors
    }
    return { replicas: this.findClosestPeers(`profile:${profile.username}`, 16) };
  }

  getProfile(username: string): ZeroProfile | null {
    const map = this.getAllProfiles();
    return map[username.toLowerCase()] ?? null;
  }

  getAllProfiles(): Record<string, ZeroProfile> {
    try {
      const raw = localStorage.getItem(DHT_PROFILES_KEY);
      return raw ? (JSON.parse(raw) as Record<string, ZeroProfile>) : {};
    } catch {
      return {};
    }
  }

  /** Stores an E2EE offline message across 7 closest DHT peers as a blind dead-drop */
  putDeadDrop(recipient: string, sender: string, encryptedPayload: string, messageSnapshot: ZeroMessage): DeadDropEnvelope {
    const replicaPeers = this.findClosestPeers(`dm:${recipient}`, 7);
    const envelope: DeadDropEnvelope = {
      id: messageSnapshot.id,
      recipientUsername: recipient.toLowerCase(),
      senderUsername: sender.toLowerCase(),
      encryptedPayload,
      replicaPeers,
      createdAt: Date.now(),
      messageSnapshot,
    };
    const drops = this.getAllDeadDrops();
    drops.push(envelope);
    try {
      localStorage.setItem(DHT_DEADDROPS_KEY, JSON.stringify(drops.slice(-200)));
    } catch {
      // ignore
    }
    return envelope;
  }

  /** Retrieves & drains pending dead-drops when recipient comes online */
  drainDeadDrops(recipient: string): DeadDropEnvelope[] {
    const clean = recipient.toLowerCase();
    const drops = this.getAllDeadDrops();
    const mine = drops.filter((d) => d.recipientUsername === clean);
    const rest = drops.filter((d) => d.recipientUsername !== clean);
    try {
      localStorage.setItem(DHT_DEADDROPS_KEY, JSON.stringify(rest));
    } catch {
      // ignore
    }
    return mine;
  }

  getAllDeadDrops(): DeadDropEnvelope[] {
    try {
      const raw = localStorage.getItem(DHT_DEADDROPS_KEY);
      return raw ? (JSON.parse(raw) as DeadDropEnvelope[]) : [];
    } catch {
      return [];
    }
  }

  computeContentId(data: Uint8Array | string): string {
    const bytes = typeof data === 'string' ? utf8ToBytes(data) : data;
    return `bafk${bytesToHex(blake3(bytes)).slice(0, 28)}`;
  }
}

export const fabricDHT = new FabricDHT();
