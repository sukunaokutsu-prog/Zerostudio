/**
 * ZERO brand asset generator — deterministic SVG → PNG via sharp.
 * Carved white-pencil `0` on matte obsidian. Pure monochrome.
 */
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';

const WHITE = '#FFFFFF';
const BLACK = '#000000';

/** The carved `0`: two slightly-rotated ellipse strokes + pencil slash. */
function carvedZero({ size, strokeScale = 1, center = size / 2 }) {
  const rx = size * 0.155;
  const ry = size * 0.21;
  const sw1 = size * 0.018 * strokeScale;
  const sw2 = size * 0.011 * strokeScale;
  const slash = size * 0.11;
  return `
  <g transform="rotate(-4 ${center} ${center})">
    <ellipse cx="${center}" cy="${center}" rx="${rx}" ry="${ry}" fill="none"
      stroke="${WHITE}" stroke-width="${sw1}" stroke-linecap="round"/>
    <ellipse cx="${center + size * 0.004}" cy="${center}" rx="${rx * 0.985}" ry="${ry * 0.985}" fill="none"
      stroke="${WHITE}" stroke-width="${sw2}" opacity="0.85" stroke-linecap="round"/>
    <line x1="${center + rx * 0.42}" y1="${center - ry * 0.52}" x2="${center - rx * 0.38}" y2="${center + ry * 0.55}"
      stroke="${WHITE}" stroke-width="${sw2}" opacity="0.9" stroke-linecap="round"/>
    <line x1="${center + slash * 0.05}" y1="${center - ry * 1.18}" x2="${center - slash * 0.28}" y2="${center - ry * 1.18}"
      stroke="${WHITE}" stroke-width="${sw2 * 0.5}" opacity="0.45" stroke-linecap="round"/>
    <line x1="${center + slash * 0.05}" y1="${center + ry * 1.18}" x2="${center - slash * 0.28}" y2="${center + ry * 1.18}"
      stroke="${WHITE}" stroke-width="${sw2 * 0.5}" opacity="0.45" stroke-linecap="round"/>
  </g>`;
}

function squirclePath(size) {
  // superellipse-like squircle via corner radius 22.5%
  const r = size * 0.225;
  return `M0,${r} Q0,0 ${r},0 H${size - r} Q${size},0 ${size},${r} V${size - r} Q${size},${size} ${size - r},${size} H${r} Q0,${size} 0,${size - r} Z`;
}

function logoSvg(size) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <path d="${squirclePath(size)}" fill="${BLACK}"/>
  ${carvedZero({ size })}
</svg>`;
}

/** Adaptive-icon foreground: transparent background, 0 inside the safe zone. */
function foregroundSvg(px) {
  const c = px / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 ${px} ${px}">
  ${carvedZero({ size: px, strokeScale: 1.25, center: c })}
</svg>`;
}

/** Splash: pure black canvas, small carved 0 centered. */
function splashSvg(w, h) {
  const u = Math.min(w, h);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <rect width="${w}" height="${h}" fill="${BLACK}"/>
  <g transform="translate(${w / 2 - u * 0.09} ${h / 2 - u * 0.12})">${carvedZero({ size: u * 0.24, center: u * 0.12 })}</g>
</svg>`;
}

async function render(svg, out, size = null) {
  let img = sharp(Buffer.from(svg));
  if (size) img = img.resize(size, size);
  await img.png({ compressionLevel: 9 }).toFile(out);
  const meta = await sharp(out).metadata();
  const stats = await sharp(out).stats();
  const label = stats.isOpaque ? 'opaque' : 'alpha';
  console.log(`${out}  ${meta.width}x${meta.height} ${label} white-mean=${stats.channels[0].mean.toFixed(1)}`);
}

const RES = 'android/app/src/main/res';

// In-app logo master
mkdirSync('public/assets/logo', { recursive: true });
await render(logoSvg(1024), 'public/assets/logo/zero-logo-1024.png');

// Launcher icons (square + round) across densities
const densities = [
  ['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192],
];
for (const [dpi, px] of densities) {
  mkdirSync(`${RES}/mipmap-${dpi}`, { recursive: true });
  await render(logoSvg(px), `${RES}/mipmap-${dpi}/ic_launcher.png`, px);
  await render(logoSvg(px), `${RES}/mipmap-${dpi}/ic_launcher_round.png`, px);
}
// Adaptive foreground (safe zone) — transparent background layer
const fgSizes = [['mdpi', 108], ['hdpi', 162], ['xhdpi', 216], ['xxhdpi', 324], ['xxxhdpi', 432]];
for (const [dpi, px] of fgSizes) {
  await render(foregroundSvg(px), `${RES}/mipmap-${dpi}/ic_launcher_foreground.png`, px);
}

// Splash drawables
const splashSets = [
  ['drawable', 800, 480],
  ['drawable-port-mdpi', 320, 480], ['drawable-land-mdpi', 480, 320],
  ['drawable-port-hdpi', 480, 800], ['drawable-land-hdpi', 800, 480],
  ['drawable-port-xhdpi', 720, 960], ['drawable-land-xhdpi', 960, 720],
  ['drawable-port-xxhdpi', 1080, 1440], ['drawable-land-xxhdpi', 1440, 1080],
  ['drawable-port-xxxhdpi', 1440, 1920], ['drawable-land-xxxhdpi', 1920, 1440],
];
for (const [dir, w, h] of splashSets) {
  mkdirSync(`${RES}/${dir}`, { recursive: true });
  await render(splashSvg(w, h), `${RES}/${dir}/splash.png`, null);
}

// Notification status icon stays a vector (ic_stat_zero.xml) — already correct.
console.log('done');
