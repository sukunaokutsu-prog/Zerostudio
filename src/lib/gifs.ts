/**
 * Built-in monochrome GIF picker. URLs are animated SVG data URIs so the picker
 * works fully offline inside the mesh; native keyboard GIFs arrive as image/gif
 * blobs through the paste / commitContent bridge.
 */

export interface GifItem {
  id: string;
  label: string;
  url: string;
}

function svgGif(bg: string, body: string, label: string): string {
  return (
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="140" viewBox="0 0 240 140"><rect width="240" height="140" fill="${bg}"/>${body}<text x="120" y="128" fill="#9e9e9e" font-family="monospace" font-size="11" text-anchor="middle">${label}</text></svg>`
    )
  );
}

export const GIF_LIBRARY: GifItem[] = [
  {
    id: 'gif-sync',
    label: 'NODE SYNC',
    url: svgGif(
      '#0c0c0c',
      `<circle cx="120" cy="66" r="34" fill="none" stroke="#fff" stroke-width="2" stroke-dasharray="6 4"><animateTransform attributeName="transform" type="rotate" from="0 120 66" to="360 120 66" dur="6s" repeatCount="indefinite"/></circle><text x="120" y="71" fill="#fff" font-family="monospace" font-size="13" font-weight="bold" text-anchor="middle">0</text>`,
      'NODE SYNC'
    ),
  },
  {
    id: 'gif-signal',
    label: 'PURE SIGNAL',
    url: svgGif(
      '#0a0a0a',
      `<path d="M16 66 Q60 20 120 66 T224 66" fill="none" stroke="#fff" stroke-width="3"><animate attributeName="stroke-dasharray" values="0 240;240 0" dur="1.6s" repeatCount="indefinite"/></path>`,
      'PURE SIGNAL'
    ),
  },
  {
    id: 'gif-mesh',
    label: 'MESH',
    url: svgGif(
      '#000000',
      `<g stroke="#fff" stroke-width="1.5"><line x1="40" y1="40" x2="120" y2="70"><animate attributeName="opacity" values="1;0.2;1" dur="2s" repeatCount="indefinite"/></line><line x1="200" y1="40" x2="120" y2="70"><animate attributeName="opacity" values="0.2;1;0.2" dur="2s" repeatCount="indefinite"/></line><line x1="40" y1="100" x2="120" y2="70"/><line x1="200" y1="100" x2="120" y2="70"/></g><circle cx="120" cy="70" r="9" fill="#fff"/><circle cx="40" cy="40" r="5" fill="#fff"/><circle cx="200" cy="40" r="5" fill="#fff"/><circle cx="40" cy="100" r="5" fill="#fff"/><circle cx="200" cy="100" r="5" fill="#fff"/>`,
      'MESH'
    ),
  },
  {
    id: 'gif-heart',
    label: 'CARVED HEART',
    url: svgGif(
      '#000000',
      `<path d="M120 108 C86 84 64 66 64 48 C64 34 76 26 88 26 C100 26 112 34 120 46 C128 34 140 26 152 26 C164 26 176 34 176 48 C176 66 154 84 120 108 Z" fill="none" stroke="#fff" stroke-width="3" stroke-linejoin="round"><animateTransform attributeName="transform" type="scale" values="1;1.08;1" dur="0.9s" repeatCount="indefinite" additive="sum"/></path>`,
      'CARVED HEART'
    ),
  },
  {
    id: 'gif-zero',
    label: 'ZERO',
    url: svgGif(
      '#050505',
      `<text x="120" y="96" fill="#fff" font-family="Syne, sans-serif" font-size="86" font-weight="800" text-anchor="middle">0</text>`,
      'ZERO'
    ),
  },
  {
    id: 'gif-static',
    label: 'STATIC',
    url: svgGif(
      '#0d0d0d',
      `<g fill="#fff"><rect x="30" y="34" width="3" height="3"><animate attributeName="opacity" values="0;1;0" dur="0.7s" repeatCount="indefinite"/></rect><rect x="90" y="52" width="2" height="2"><animate attributeName="opacity" values="1;0;1" dur="0.5s" repeatCount="indefinite"/></rect><rect x="150" y="30" width="3" height="3"><animate attributeName="opacity" values="0;1;0" dur="0.9s" repeatCount="indefinite"/></rect><rect x="190" y="60" width="2" height="2"><animate attributeName="opacity" values="1;0;1" dur="0.6s" repeatCount="indefinite"/></rect><rect x="60" y="80" width="2" height="2"><animate attributeName="opacity" values="0;1;0" dur="0.8s" repeatCount="indefinite"/></rect><rect x="170" y="86" width="3" height="3"><animate attributeName="opacity" values="1;0;1" dur="0.4s" repeatCount="indefinite"/></rect></g>`,
      'STATIC'
    ),
  },
];

export function findGif(id: string): GifItem | undefined {
  return GIF_LIBRARY.find((g) => g.id === id);
}
