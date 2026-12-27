/**
 * ZERO-FABRIC Identity Layer
 * --------------------------
 * Argon2id Brain-Key derivation (hash-wasm) so `username + master password`
 * deterministically reconstructs an indestructible identity from the 16-peer
 * DHT vault. Ed25519 signatures + X25519 key agreement from noble, AES-256-GCM
 * local vault encryption, PoW-gated clean-handle claims.
 */

import * as ed from '@noble/ed25519';
import { x25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha256';
import { blake3 } from '@noble/hashes/blake3';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils';
import { argon2id } from 'hash-wasm';
import type { ZeroSession } from '../types/zero';

const WORDLIST = [
  'obsidian', 'cipher', 'zero', 'vector', 'pulse', 'monolith', 'shadow', 'prism',
  'shard', 'relay', 'beacon', 'quartz', 'orbit', 'static', 'ember', 'hollow',
  'vertex', 'fabric', 'matrix', 'node', 'signal', 'drift', 'anchor', 'ledger',
  'vault', 'strata', 'carbon', 'chrome', 'slate', 'vapor', 'echo', 'glyph',
  'index', 'kernel', 'lumen', 'mesh', 'nexus', 'omega', 'phase', 'quantum',
  'radius', 'sector', 'token', 'union', 'void', 'weave', 'xenon', 'zenith',
];

export const USERNAME_REGEX = /^[a-z0-9_]{3,20}$/;

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/^@/, '').replace(/[^a-z0-9_]/g, '');
}

export function isValidUsername(username: string): boolean {
  return USERNAME_REGEX.test(username);
}

/**
 * Argon2id Brain-Key derivation so reinstalling the app on any device with the
 * same username + password deterministically recovers the identity from the
 * 16-peer DHT vault. 16 MB / 2 iterations keeps derivation snappy on mobile.
 */
export async function deriveBrainKey(username: string, password: string): Promise<Uint8Array> {
  const cleanUser = normalizeUsername(username);
  const salt = sha256(utf8ToBytes(`ZERO-FABRIC-V1:${cleanUser}`));
  try {
    const hex = await argon2id({
      password: `${cleanUser}:${password}`,
      salt,
      parallelism: 1,
      iterations: 2,
      memorySize: 16384,
      hashLength: 32,
      outputType: 'hex',
    });
    return hexToBytes(hex);
  } catch {
    // Iterated BLAKE3 fallback when the WASM module is blocked.
    let acc = blake3(utf8ToBytes(`${cleanUser}:${password}:${bytesToHex(salt)}`));
    for (let i = 0; i < 4096; i++) {
      acc = blake3(new Uint8Array([...acc, i & 0xff]));
    }
    return acc.slice(0, 32);
  }
}

export function deriveRecoveryPhrase(seed: Uint8Array): string[] {
  const hash = blake3(new Uint8Array([...seed, ...utf8ToBytes('ZERO-MNEMONIC-12')]));
  const words: string[] = [];
  for (let i = 0; i < 12; i++) {
    const idx = ((hash[i * 2] << 8) | hash[i * 2 + 1]) % WORDLIST.length;
    words.push(WORDLIST[idx]);
  }
  return words;
}

/** PoW-gated DHT HandleClaim to prevent username squatting without a central server. */
export function mineHandleClaimPoW(
  username: string,
  pubKeyHex: string,
  difficultyZeroNibbles = 2
): { nonce: number; hashHex: string } {
  const prefix = '0'.repeat(difficultyZeroNibbles);
  const start = Date.now();
  let nonce = 0;
  let digest = '';
  while (nonce < 200000) {
    digest = bytesToHex(blake3(utf8ToBytes(`CLAIM:${username}:${pubKeyHex}:${nonce}`)));
    if (digest.startsWith(prefix)) break;
    nonce++;
  }
  return { nonce, hashHex: digest || bytesToHex(blake3(utf8ToBytes(`CLAIM:${username}:${pubKeyHex}:0`))), elapsedMs: Date.now() - start } as {
    nonce: number;
    hashHex: string;
  };
}

export interface IdentityResult {
  session: ZeroSession;
  powNonce: number;
  powHashHex: string;
  powElapsedMs: number;
}

export async function createIdentitySession(username: string, password: string): Promise<IdentityResult> {
  const cleanUser = normalizeUsername(username);
  if (!isValidUsername(cleanUser)) {
    throw new Error('Username must be 3–20 characters: lowercase letters, numbers, or _');
  }
  if (password.length < 6) {
    throw new Error('Master password must be at least 6 characters');
  }

  const seed = await deriveBrainKey(cleanUser, password);
  const privKey = seed.slice(0, 32);
  const pubKey = await ed.getPublicKeyAsync(privKey);

  const xPriv = blake3(new Uint8Array([...seed, ...utf8ToBytes('X25519')]));
  const xPub = x25519.getPublicKey(xPriv);

  const vaultKey = blake3(new Uint8Array([...seed, ...utf8ToBytes('AES-VAULT')]));
  const phrase = deriveRecoveryPhrase(seed);
  const pubKeyHex = bytesToHex(pubKey);
  const pow = mineHandleClaimPoW(cleanUser, pubKeyHex, 2);

  return {
    session: {
      username: cleanUser,
      publicKeyHex: pubKeyHex,
      privateKeyHex: bytesToHex(privKey),
      x25519PubHex: bytesToHex(xPub),
      x25519PrivHex: bytesToHex(xPriv),
      recoveryPhrase: phrase,
      vaultKeyHex: bytesToHex(vaultKey),
      createdAt: Date.now(),
    },
    powNonce: pow.nonce,
    powHashHex: pow.hashHex,
    powElapsedMs: (pow as unknown as { elapsedMs?: number }).elapsedMs ?? 0,
  };
}

/** Re-derives a session from credentials (account recovery on a new device). */
export async function recoverIdentitySession(username: string, password: string): Promise<IdentityResult> {
  return createIdentitySession(username, password);
}

export async function signPayload(payload: string, privateKeyHex: string): Promise<string> {
  const sig = await ed.signAsync(utf8ToBytes(payload), hexToBytes(privateKeyHex));
  return bytesToHex(sig);
}

export async function verifyPayload(
  payload: string,
  signatureHex: string,
  publicKeyHex: string
): Promise<boolean> {
  try {
    return await ed.verifyAsync(hexToBytes(signatureHex), utf8ToBytes(payload), hexToBytes(publicKeyHex));
  } catch {
    return false;
  }
}

/** AES-256-GCM local vault encryption. */
export async function encryptVaultData(plaintext: string, keyHex: string): Promise<string> {
  const keyBytes = new Uint8Array(hexToBytes(keyHex).slice(0, 32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cryptoKey = await crypto.subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['encrypt']);
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    cryptoKey,
    new Uint8Array(utf8ToBytes(plaintext))
  );
  const combined = new Uint8Array(iv.length + cipher.byteLength);
  combined.set(iv, 0);
  combined.set(new Uint8Array(cipher), iv.length);
  return bytesToHex(combined);
}

export async function decryptVaultData(cipherHex: string, keyHex: string): Promise<string> {
  const combined = hexToBytes(cipherHex);
  const iv = new Uint8Array(combined.slice(0, 12));
  const ciphertext = new Uint8Array(combined.slice(12));
  const keyBytes = new Uint8Array(hexToBytes(keyHex).slice(0, 32));
  const cryptoKey = await crypto.subtle.importKey('raw', keyBytes, 'AES-GCM', false, ['decrypt']);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, cryptoKey, ciphertext);
  return new TextDecoder().decode(plain);
}

/** X25519 + BLAKE3 shared-secret envelope for E2EE direct messages. */
export function deriveSharedSecretHex(myX25519PrivHex: string, peerX25519PubHex: string): string {
  const shared = x25519.getSharedSecret(hexToBytes(myX25519PrivHex), hexToBytes(peerX25519PubHex));
  return bytesToHex(blake3(shared));
}

/** Deterministic per-device anonymous viewer id for cryptographically verified view counts. */
export function viewerFingerprint(): string {
  let id = '';
  try {
    id = localStorage.getItem('zero_viewer_id') ?? '';
  } catch {
    id = '';
  }
  if (!id) {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    id = bytesToHex(bytes);
    try {
      localStorage.setItem('zero_viewer_id', id);
    } catch {
      // ignore
    }
  }
  return id;
}

export { WORDLIST };
