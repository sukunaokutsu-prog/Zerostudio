export function uid(prefix = 'id'): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `${prefix}-${Date.now().toString(36)}-${hex}`;
}

export function threadIdFor(a: string, b: string): string {
  const [x, y] = [a.toLowerCase(), b.toLowerCase()].sort();
  return `thread-${x}-${y}`;
}

export function randomHex(bytes = 16): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function isGifUrl(url: string): boolean {
  return /(^data:image\/gif)|(gif$)|(\.gif(\?|$))/i.test(url) || url.includes('image/gif');
}

export function isImageUrl(url: string): boolean {
  return /^(data:image\/|blob:|https?:\/\/.*\.(png|jpe?g|webp|gif|avif))/i.test(url);
}

export function fileToDataUrl(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('read failed'));
    reader.onload = () => resolve(reader.result as string);
    reader.readAsDataURL(file);
  });
}
