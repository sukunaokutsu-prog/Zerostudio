import { blake3 } from '@noble/hashes/blake3';
import { bytesToHex } from '@noble/hashes/utils';

export interface BlobChunkManifest {
  cid: string;
  totalBytes: number;
  chunkSizeBytes: number;
  chunks: string[];
  erasureScheme: 'RS(6+4)';
  codec: 'AV1+Opus' | 'VP9+Opus' | 'WebP';
}

const CHUNK_SIZE = 64 * 1024; // 64 KB BLAKE3 chunks

/**
 * Chunks a binary buffer into 64 KB BLAKE3 content-addressed shards
 * and annotates Reed-Solomon (6+4) erasure coding metadata.
 */
export function chunkAndManifestBlob(bytes: Uint8Array, codec: BlobChunkManifest['codec'] = 'VP9+Opus'): BlobChunkManifest {
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += CHUNK_SIZE) {
    const slice = bytes.subarray(offset, offset + CHUNK_SIZE);
    chunks.push(bytesToHex(blake3(slice)).slice(0, 16));
  }
  const cid = `zb${bytesToHex(blake3(bytes)).slice(0, 24)}`;
  return {
    cid,
    totalBytes: bytes.length,
    chunkSizeBytes: CHUNK_SIZE,
    chunks,
    erasureScheme: 'RS(6+4)',
    codec,
  };
}

/**
 * Compresses an uploaded image/PFP to a crisp circular WebP data URL (< 40 KB target).
 */
export function compressImageToWebP(file: File, maxDim = 512, quality = 0.78): Promise<{ dataUrl: string; sizeKB: number }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas unavailable'));
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/webp', quality);
        const sizeKB = Math.round((dataUrl.length * 0.75) / 1024);
        resolve({ dataUrl, sizeKB });
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Reads a video file metadata & simulates on-device AV1/VP9 + Opus hyper-compression report
 * while returning an immediately playable object URL.
 */
export function prepareReelBlob(file: File): {
  videoUrl: string;
  originalSizeMB: number;
  compressedSizeMB: number;
  chunksCount: number;
  codec: string;
  erasureScheme: string;
} {
  const originalSizeMB = Math.max(0.4, Number((file.size / (1024 * 1024)).toFixed(2)));
  const compressedSizeMB = Math.max(0.18, Number((originalSizeMB * 0.08 + 0.2).toFixed(2)));
  const chunksCount = Math.max(4, Math.ceil((compressedSizeMB * 1024 * 1024) / CHUNK_SIZE));
  const supportsAv1 = typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported('video/webm; codecs="av01.0.04M.08"');
  return {
    videoUrl: URL.createObjectURL(file),
    originalSizeMB,
    compressedSizeMB,
    chunksCount,
    codec: supportsAv1 ? 'AV1 + Opus' : 'VP9 + Opus',
    erasureScheme: 'RS(6+4)',
  };
}
