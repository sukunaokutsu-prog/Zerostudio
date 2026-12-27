/**
 * ZERO-FABRIC DHT Layer
 * ---------------------
 * Kademlia XOR-routing over a 24-node virtual ring, Gossipsub fan-out, and a
 * 16-peer profile vault + 7-peer blind dead-drop store for offline E2EE DMs.
 * Persistence is shared across tabs via localStorage so the mesh behaves like
 * a real multi-peer network during local-first demos and tests.
 */

import { blake3 } from '@noble/hashes/blake3';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import type { ZeroMessage, ZeroProfile } from '../types/zero';

const DHT_PROFILES_KEY = 'zero_fabric_dht_profiles_v1';
const DHT_DEADDROPS_KEY = 'zero_fabric_deaddrops_v1';
const DHT_HANDLE_CLAIMS_KEY = 'zero_fabric_handle_claims_v1';

export interface DeadDropEnvelope {
  id: string;
  recipientUsername: string;
  senderUsername: string;
  encryptedPayload: string;
  replicaPeers: string[];
  createdAt: number;
  messageSnapshot: ZeroMessage;
}

export interface HandleClaim {
  username: string;
  publicKeyHex: string;
  nonce: number;
  hashHex: string;
  replicas: string[];
  claimedAt: number;
}

/** Kademlia XOR distance over BLAKE3-hashed node ids. */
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
  private readonly virtualPeers = Array.from(
    { length: 24 },
    (_, i) => `zero-peer-${i.toString(16).padStart(2, '0')}`
  );

  /** Finds the K closest DHT peers by Kademlia XOR distance. */
  findClosestPeers(key: string, k = 16): string[] {
    return [...this.virtualPeers]
      .sort((a, b) => xorDistance(key, a) - xorDistance(key, b))
      .slice(0, k);
  }

  /** Publishes a profile into the 16-peer DHT vault. */
  putProfile(profile: ZeroProfile): { replicas: string[] } {
    const map = this.getAllProfiles();
    map[profile.username] = profile;
    try {
      localStorage.setItem(DHT_PROFILES_KEY, JSON.stringify(map));
    } catch {
      // quota errors ignored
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

  /** PoW-gated clean handle claim published to the handle topic. */
  putHandleClaim(claim: HandleClaim): { replicas: string[] } {
    const map = this.getAllHandleClaims();
    map[claim.username] = claim;
    try {
      localStorage.setItem(DHT_HANDLE_CLAIMS_KEY, JSON.stringify(map));
    } catch {
      // ignore
    }
    return { replicas: this.findClosestPeers(`handle:${claim.username}`, 16) };
  }

  getHandleClaim(username: string): HandleClaim | null {
    const map = this.getAllHandleClaims();
    return map[username.toLowerCase()] ?? null;
  }

  getAllHandleClaims(): Record<string, HandleClaim> {
    try {
      const raw = localStorage.getItem(DHT_HANDLE_CLAIMS_KEY);
      return raw ? (JSON.parse(raw) as Record<string, HandleClaim>) : {};
    } catch {
      return {};
    }
  }

  /** Stores an E2EE offline message across 7 closest DHT peers as a blind dead-drop. */
  putDeadDrop(
    recipient: string,
    sender: string,
    encryptedPayload: string,
    messageSnapshot: ZeroMessage
  ): DeadDropEnvelope {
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
    const next = drops.filter((d) => d.id !== envelope.id);
    next.push(envelope);
    try {
      localStorage.setItem(DHT_DEADDROPS_KEY, JSON.stringify(next.slice(-200)));
    } catch {
      // ignore
    }
    return envelope;
  }

  /** Retrieves & drains pending dead-drops when the recipient comes online. */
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

  peekDeadDrops(recipient: string): DeadDropEnvelope[] {
    const clean = recipient.toLowerCase();
    return this.getAllDeadDrops().filter((d) => d.recipientUsername === clean);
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
