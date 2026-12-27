import { JSDOM } from 'jsdom';
import fs from 'node:fs';

const bundle = fs.readFileSync('/tmp/zero-bundle-b.js', 'utf8');
const dom = new JSDOM(`<!doctype html><html><body><div id="root"></div></body></html>`, {
  url: 'http://localhost/',
  runScripts: 'outside-only',
  pretendToBeVisual: true,
});
const { window } = dom;

window.IntersectionObserver = class {
  constructor(cb) { this.cb = cb; }
  observe() {}
  unobserve() {}
  disconnect() {}
};
window.ResizeObserver = window.ResizeObserver || class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
window.HTMLCanvasElement.prototype.getContext = function () { return null; };
window.scrollTo = () => {};
window.HTMLElement.prototype.scrollTo = () => {};
window.HTMLElement.prototype.setPointerCapture = () => {};
window.matchMedia = window.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {} }));
Object.defineProperty(window, 'crypto', { value: (await import('node:crypto')).webcrypto, configurable: true });
window.Response = Response; window.Request = Request; window.Headers = Headers; window.fetch = fetch;
window.URL.createObjectURL = window.URL.createObjectURL || (() => 'blob:stub');
window.URL.revokeObjectURL = window.URL.revokeObjectURL || (() => {});
window.AudioContext = window.AudioContext || function () {
  return {
    createOscillator() { return { connect() {}, start() {}, stop() {}, onended: null, frequency: { value: 0 }, type: '' }; },
    createGain() { return { connect() {}, gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} } }; },
    get currentTime() { return 0; },
    get destination() { return {}; },
    close() {},
  };
};

const errors = [];
window.addEventListener('error', (e) => errors.push('window error: ' + (e.error?.stack || e.message)));
window.console.error = (...args) => {
  const details = args.map((a) => {
    if (a instanceof Error) return a.stack || a.message;
    if (a && typeof a === 'object') return JSON.stringify({ message: a.message, url: a.url, status: a.status, type: a.type });
    return String(a);
  });
  errors.push('console.error: ' + details.join(' | '));
};
window.console.warn = () => {};

process.stdout.write('--- eval start\n');
try {
  window.eval(bundle);
  process.stdout.write('--- eval done\n');
} catch (e) {
  errors.push('eval threw: ' + (e?.stack || e));
}
await new Promise((r) => setTimeout(r, 1200));
process.stdout.write('--- boot done\n');

const flow = window.__ZERO_FLOW__;
if (typeof flow !== 'function') {
  console.log('--- FLOW HOOK MISSING');
} else {
  const steps = ['/home', '/reels', '/search', '/notifications', '/messages', '/settings', '/profile/void_arch', '/auth'];
  const results = await flow(steps);
  console.log('--- FLOW RESULTS:');
  for (const line of results) console.log(line);
}

const html = window.document.body.innerHTML;
console.log('--- body length:', html.length);
if (errors.length) {
  console.log('--- NOISE ERRORS (' + errors.length + '):');
  for (const e of [...new Set(errors)].slice(0, 12)) console.log(e.slice(0, 500));
} else {
  console.log('--- NO NOISE ERRORS');
}
process.exit(0);
