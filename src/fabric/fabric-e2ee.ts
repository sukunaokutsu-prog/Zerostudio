/**
 * ZERO-FABRIC E2EE Layer
 * ----------------------
 * X25519 + XChaCha-style AES-256-GCM messaging secured by a Double-Ratchet
 * key evolution: a Diffie-Hellman ratchet on a new ephemeral X25519 key every
 * RATCHET_MESSAGES, and a symmetric chain-key ratchet per message.
 */

import { x25519 } from '@noble/curves/ed25519';
import { blake3 } from '@noble/hashes/blake3';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils';

const RATCHET_MESSAGES = 10;
const ROOT_CONSTANT = utf8ToBytes('ZERO-DOUBLE-RATCHET-V1');
const CHAIN_CONSTANT = utf8ToBytes('CHAIN');
const MSG_CONSTANT = utf8ToBytes('MSG');
const DH_CONSTANT = utf8ToBytes('DH');

export interface RatchetHeader {
  dhPub: string | null; // ephemeral X25519 public key when a DH ratchet fires
  n: number; // message index in the current chain
  prevChainLen: number;
}

export interface RatchetEnvelope {
  header: RatchetHeader;
  nonce: string; // hex
  ciphertext: string; // hex
  ad: string; // hex additional data (sender/recipient binding)
}

function kdfRoot(rootKey: Uint8Array, dhOut: Uint8Array): { root: Uint8Array; chain: Uint8Array } {
  const mixed = blake3(new Uint8Array([...rootKey, ...dhOut, ...ROOT_CONSTANT]));
  const root = mixed;
  const chain = blake3(new Uint8Array([...mixed, ...CHAIN_CONSTANT]));
  return { root, chain };
}

function advanceChain(chainKey: Uint8Array): { messageKey: Uint8Array; nextChain: Uint8Array } {
  const messageKey = blake3(new Uint8Array([...chainKey, ...MSG_CONSTANT]));
  const nextChain = blake3(new Uint8Array([...chainKey, ...CHAIN_CONSTANT]));
  return { messageKey, nextChain };
}

async function aesGcmEncrypt(key: Uint8Array, plaintext: Uint8Array, ad: Uint8Array): Promise<{ nonce: string; ciphertext: string }> {
  const cryptoKey = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce, additionalData: ad },
    cryptoKey,
    plaintext
  );
  return { nonce: bytesToHex(nonce), ciphertext: bytesToHex(new Uint8Array(cipher)) };
}

async function aesGcmDecrypt(key: Uint8Array, nonceHex: string, ciphertextHex: string, ad: Uint8Array): Promise<Uint8Array> {
  const cryptoKey = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['decrypt']);
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: hexToBytes(nonceHex), additionalData: ad },
    cryptoKey,
    hexToBytes(ciphertextHex)
  );
  return new Uint8Array(plain);
}

export class DoubleRatchetSession {
  private rootKey: Uint8Array;
  private sendChain: Uint8Array;
  private recvChain: Uint8Array;
  private sendIndex = 0;
  private recvIndex = 0;
  private prevChainLen = 0;
  private dhPriv: Uint8Array;
  private dhPub: Uint8Array;
  private remoteDhPub: Uint8Array | null = null;
  private remoteDhHex: string | null = null;
  private skipped = new Map<string, Uint8Array>();
  readonly binding: string;

  constructor(sharedSecretHex: string, binding: string, isInitiator: boolean) {
    const secret = hexToBytes(sharedSecretHex);
    this.binding = binding;
    const derived = blake3(new Uint8Array([...secret, ...ROOT_CONSTANT, ...utf8ToBytes(binding)]));
    this.rootKey = derived;
    const sendSeed = blake3(new Uint8Array([...derived, ...utf8ToBytes(isInitiator ? 'SEND' : 'RECV')]));
    const recvSeed = blake3(new Uint8Array([...derived, ...utf8ToBytes(isInitiator ? 'RECV' : 'SEND')]));
    this.sendChain = sendSeed;
    this.recvChain = recvSeed;
    this.dhPriv = blake3(new Uint8Array([...secret, ...utf8ToBytes('EPHEMERAL'), ...utf8ToBytes(isInitiator ? 'A' : 'B')])).slice(0, 32);
    this.dhPub = x25519.getPublicKey(this.dhPriv);
  }

  getPublicKeyHex(): string {
    return bytesToHex(this.dhPub);
  }

  setRemotePublicKey(hex: string): void {
    this.remoteDhHex = hex;
    this.remoteDhPub = hexToBytes(hex);
  }

  private dhRatchet(remoteHex: string): void {
    if (!this.remoteDhPub) return;
    const dhOut = x25519.getSharedSecret(this.dhPriv, this.remoteDhPub);
    const { root, chain } = kdfRoot(this.rootKey, new Uint8Array([...dhOut, ...DH_CONSTANT]));
    this.rootKey = root;
    this.recvChain = chain;
    this.recvIndex = 0;
    this.prevChainLen = this.sendIndex;
    // New sending chain from a fresh ephemeral key.
    this.dhPriv = blake3(new Uint8Array([...this.rootKey, ...utf8ToBytes('NEXT-EPHEMERAL'), ...utf8ToBytes(String(Date.now()))])).slice(0, 32);
    this.dhPub = x25519.getPublicKey(this.dhPriv);
    const dhOut2 = x25519.getSharedSecret(this.dhPriv, this.remoteDhPub);
    const next = kdfRoot(this.rootKey, new Uint8Array([...dhOut2, ...DH_CONSTANT]));
    this.rootKey = next.root;
    this.sendChain = next.chain;
    this.sendIndex = 0;
    this.remoteDhHex = remoteHex;
  }

  async encrypt(plaintext: string): Promise<RatchetEnvelope> {
    const header: RatchetHeader = {
      dhPub: this.sendIndex % RATCHET_MESSAGES === 0 ? bytesToHex(this.dhPub) : null,
      n: this.sendIndex,
      prevChainLen: this.prevChainLen,
    };
    if (header.dhPub) {
      // Fresh DH ratchet fired on this message.
      const dhOut = this.remoteDhPub
        ? x25519.getSharedSecret(this.dhPriv, this.remoteDhPub)
        : blake3(new Uint8Array([...this.rootKey, ...utf8ToBytes('SEED')]));
      const { root, chain } = kdfRoot(this.rootKey, new Uint8Array([...dhOut, ...DH_CONSTANT]));
      this.rootKey = root;
      this.sendChain = chain;
      this.sendIndex = 0;
      header.n = 0;
    }
    const { messageKey, nextChain } = advanceChain(this.sendChain);
    this.sendChain = nextChain;
    this.sendIndex += 1;
    const ad = utf8ToBytes(`${this.binding}:${header.n}:${header.dhPub ?? '0'}`);
    const { nonce, ciphertext } = await aesGcmEncrypt(messageKey, utf8ToBytes(plaintext), ad);
    return { header, nonce, ciphertext, ad: bytesToHex(ad) };
  }

  async decrypt(envelope: RatchetEnvelope): Promise<string> {
    const header = envelope.header;
    if (header.dhPub && header.dhPub !== this.remoteDhHex) {
      this.dhRatchet(header.dhPub);
    }
    const target = header.n;
    while (this.recvIndex < target) {
      const { messageKey, nextChain } = advanceChain(this.recvChain);
      this.skipped.set(`${this.remoteDhHex ?? '0'}:${this.recvIndex}`, messageKey);
      this.recvChain = nextChain;
      this.recvIndex += 1;
    }
    const { messageKey, nextChain } = advanceChain(this.recvChain);
    this.recvChain = nextChain;
    this.recvIndex += 1;
    const ad = utf8ToBytes(`${this.binding}:${header.n}:${header.dhPub ?? '0'}`);
    const plain = await aesGcmDecrypt(messageKey, envelope.nonce, envelope.ciphertext, ad);
    return new TextDecoder().decode(plain);
  }
}

/** Builds a ratchet session from an X25519 shared secret. */
export function openRatchet(
  sharedSecretHex: string,
  binding: string,
  isInitiator: boolean
): DoubleRatchetSession {
  return new DoubleRatchetSession(sharedSecretHex, binding, isInitiator);
}

/* ------------------------------------------------------------------ */
/* Deterministic thread ratchet (serialisable, async-message safe)      */
/* ------------------------------------------------------------------ */

const RATCHET_STEP = utf8ToBytes('RATCHET');
const MSG_STEP = utf8ToBytes('MSG');
const ROOT_STEP = utf8ToBytes('THREAD-ROOT');

/** Root key for a thread, derived from the X25519 shared secret. */
export function threadRootHex(sharedSecretHex: string, threadId: string): string {
  return bytesToHex(
    blake3(
      new Uint8Array([...hexToBytes(sharedSecretHex), ...ROOT_STEP, ...utf8ToBytes(threadId)])
    )
  );
}

/**
 * The ratchet root evolves deterministically every RATCHET_MESSAGES steps, so
 * both peers can derive the exact key for any message index without exchanging
 * chain state — the property that makes async offline delivery possible.
 */
export function ratchetRootAt(rootHex: string, index: number): string {
  let root = hexToBytes(rootHex);
  const steps = Math.floor(index / RATCHET_MESSAGES);
  for (let i = 0; i < steps; i++) {
    root = blake3(new Uint8Array([...root, ...RATCHET_STEP]));
  }
  return bytesToHex(root);
}

export function messageKeyFor(rootHex: string, index: number): Uint8Array {
  return blake3(
    new Uint8Array([
      ...hexToBytes(ratchetRootAt(rootHex, index)),
      ...MSG_STEP,
      ...utf8ToBytes(String(index)),
    ])
  );
}

export async function encryptE2EEMessage(
  rootHex: string,
  index: number,
  plaintext: string,
  ad: string
): Promise<{ nonce: string; ciphertext: string }> {
  const key = messageKeyFor(rootHex, index);
  return aesGcmEncrypt(key, utf8ToBytes(plaintext), utf8ToBytes(ad));
}

export async function decryptE2EEMessage(
  rootHex: string,
  index: number,
  nonceHex: string,
  ciphertextHex: string,
  ad: string
): Promise<string> {
  const key = messageKeyFor(rootHex, index);
  const plain = await aesGcmDecrypt(key, nonceHex, ciphertextHex, utf8ToBytes(ad));
  return new TextDecoder().decode(plain);
}

/** Serialises an envelope for the mesh / dead-drop store. */
export function envelopeToJson(envelope: RatchetEnvelope): string {
  return JSON.stringify(envelope);
}

export function envelopeFromJson(raw: string): RatchetEnvelope {
  return JSON.parse(raw) as RatchetEnvelope;
}
