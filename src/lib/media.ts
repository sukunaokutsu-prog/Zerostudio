/**
 * ZERO-FABRIC media registry.
 *
 * Every image / video / voice note becomes a content-addressed ref `m-<hash>`
 * whose bytes live in the durable blob cache (OPFS → IndexedDB) and are
 * replicated to peers as retained MQTT chunks. Mesh records only ever carry
 * refs — never megabyte data URLs — so state stays small and restarts keep
 * every video.
 *
 * Ref formats understood by resolveMedia:
 *   m-<hex>      content-addressed ZERO media (local cache or mesh fetch)
 *   data:...     inline payload (GIF library, tiny assets)
 *   http(s):...  remote URL (pass-through)
 */

import { useEffect, useState } from 'react';
import { blobCache } from '../fabric/fabric-blobs';
import { fabricTransport } from '../fabric/fabric-transport';

const MEDIA_INDEX_KEY = 'zero_media_index_v1';
const URL_REVOKE_MS = 60_000;

export interface MediaIndexEntry {
  cid: string;
  bytes: number;
  createdAt: number;
}

type MediaIndex = Record<string, MediaIndexEntry>;

const objectUrls = new Map<string, string>();
const resolving = new Map<string, Promise<string | null>>();
const mediaListeners = new Set<() => void>();
let mediaIndex: MediaIndex = {};
let mediaLoaded = false;

function notifyMedia(): void {
  mediaListeners.forEach((fn) => fn());
}

export async function loadMediaIndex(): Promise<void> {
  if (mediaLoaded) return;
  mediaLoaded = true;
  try {
    const { fabricKv } = await import('../fabric/fabric-state');
    const stored = await fabricKv.get<MediaIndex>(MEDIA_INDEX_KEY);
    if (stored) mediaIndex = stored;
  } catch {
    // first boot
  }
  notifyMedia();
}

async function persistMediaIndex(): Promise<void> {
  try {
    const { fabricKv } = await import('../fabric/fabric-state');
    await fabricKv.set(MEDIA_INDEX_KEY, mediaIndex);
  } catch {
    // quota — media still available in the blob cache itself
  }
}

export function isMediaRef(value: string | null | undefined): boolean {
  return !!value && value.startsWith('m-');
}

/** Store bytes durably + announce to the mesh. Returns the media ref. */
export async function persistMedia(bytes: Uint8Array, kind: 'video' | 'image' | 'audio'): Promise<string> {
  const { blake3 } = await import('@noble/hashes/blake3');
  const digest = blake3(bytes);
  let cidFull = '';
  for (const b of digest) cidFull += b.toString(16).padStart(2, '0');
  const cid = `m-${cidFull.slice(0, 24)}`;
  await blobCache.put(cid, bytes);
  mediaIndex[cid] = { cid, bytes: bytes.length, createdAt: Date.now() };
  await persistMediaIndex();
  void kind;
  notifyMedia();
  // Replicate as retained chunks so peers (even offline-later ones) can fetch.
  void replicateMedia(cid, bytes);
  return cid;
}

export async function persistMediaDataUrl(dataUrl: string): Promise<string> {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return persistMedia(bytes, 'image');
}

/** Chunks media to the retained MQTT tier (48 KB chunks, sequential). */
export async function replicateMedia(cid: string, bytes: Uint8Array): Promise<void> {
  if (!fabricTransport.isRelayConnected()) return;
  const CHUNK = 48 * 1024;
  const total = Math.max(1, Math.ceil(bytes.length / CHUNK));
  for (let i = 0; i < total; i++) {
    const start = i * CHUNK;
    const slice = bytes.subarray(start, Math.min(bytes.length, start + CHUNK));
    let binSlice = '';
    for (let j = 0; j < slice.length; j += 32768) {
      binSlice += String.fromCharCode(...slice.subarray(j, j + 32768));
    }
    fabricTransport.publishBlobChunk(cid, i, total, btoa(binSlice));
    if (i % 8 === 7) await new Promise((r) => setTimeout(r, 120)); // be gentle with the public broker
  }
}

function bytesToDataUrl(bytes: Uint8Array, mime: string): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 32768) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 32768));
  }
  return `data:${mime};base64,${btoa(bin)}`;
}

/** Fetch a missing media ref from the retained mesh tier. */
async function fetchFromMesh(cid: string): Promise<Uint8Array | null> {
  return new Promise((resolve) => {
    const received = new Map<number, string>();
    let total = 0;
    let settled = false;
    const finish = (result: Uint8Array | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stop();
      resolve(result);
    };
    const stop = fabricTransport.watchBlob(cid, ({ index, total: t, b64 }) => {
      if (t > 0) total = t;
      received.set(index, b64);
      if (total > 0 && received.size >= total) {
        const ordered: string[] = [];
        for (let i = 0; i < total; i++) {
          const chunk = received.get(i);
          if (!chunk) return finish(null);
          ordered.push(chunk);
        }
        try {
          const bin = atob(ordered.join(''));
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          finish(bytes);
        } catch {
          finish(null);
        }
      }
    });
    const timer = setTimeout(() => finish(null), 8000);
    // Retained chunks arrive immediately after subscribe; a second request
    // nudge is unnecessary because the tier keeps them.
  });
}

/** Resolve any ref to a playable URL (never throws). */
export async function resolveMedia(ref: string | null | undefined): Promise<string | null> {
  if (!ref) return null;
  if (ref.startsWith('data:') || ref.startsWith('http')) return ref;
  if (!ref.startsWith('m-')) return null;
  await loadMediaIndex();
  const cached = objectUrls.get(ref);
  if (cached) return cached;
  const inFlight = resolving.get(ref);
  if (inFlight) return inFlight;
  const task = (async () => {
    try {
      let bytes = await blobCache.get(ref);
      if (!bytes) bytes = await fetchFromMesh(ref);
      if (!bytes) return null;
      await blobCache.put(ref, bytes);
      mediaIndex[ref] = { cid: ref, bytes: bytes.length, createdAt: Date.now() };
      void persistMediaIndex();
      const mime = sniffMime(bytes);
      const url = URL.createObjectURL(new Blob([bytes.buffer as ArrayBuffer], { type: mime }));
      objectUrls.set(ref, url);
      setTimeout(() => {
        // keep URL alive for the session; revoke only if replaced
        if (objectUrls.get(ref) === url) objectUrls.delete(ref);
        void url;
      }, URL_REVOKE_MS * 60);
      notifyMedia();
      return url;
    } catch {
      return null;
    } finally {
      resolving.delete(ref);
    }
  })();
  resolving.set(ref, task);
  return task;
}

function sniffMime(bytes: Uint8Array): string {
  if (bytes.length > 12 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return 'video/webm';
  }
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return 'image/webp';
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
  if (bytes[0] === 0x47 && bytes[1] === 0x49) return 'image/gif';
  if (bytes.length > 12 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79) return 'video/mp4';
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) return 'audio/mpeg';
  return 'application/octet-stream';
}

/** React hook: ref → playable URL, with mesh fetch + cache invalidation. */
export function useMediaUrl(ref: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(() => {
    if (!ref) return null;
    if (ref.startsWith('data:') || ref.startsWith('http')) return ref;
    return objectUrls.get(ref) ?? null;
  });
  useEffect(() => {
    if (!ref) {
      setUrl(null);
      return;
    }
    if (ref.startsWith('data:') || ref.startsWith('http')) {
      setUrl(ref);
      return;
    }
    let alive = true;
    const update = () => {
      void resolveMedia(ref).then((next) => {
        if (alive) setUrl(next);
      });
    };
    update();
    mediaListeners.add(update);
    return () => {
      alive = false;
      mediaListeners.delete(update);
    };
  }, [ref]);
  return url;
}

export function mediaUsageMB(): number {
  return Object.values(mediaIndex).reduce((sum, e) => sum + e.bytes, 0) / (1024 * 1024);
}
