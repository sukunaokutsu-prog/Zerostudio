import { JSDOM } from 'jsdom';
import fs from 'node:fs';

const bundle = fs.readFileSync('/tmp/zero-bundle.js', 'utf8');
const dom = new JSDOM(`<!doctype html><html><body><div id="root"></div></body></html>`, {
  url: 'http://localhost/',
  runScripts: 'outside-only',
  pretendToBeVisual: true,
});
const { window } = dom;

// Polyfills jsdom lacks
window.IntersectionObserver = class {
  constructor(cb) { this.cb = cb; }
  observe() {}
  unobserve() {}
  disconnect() {}
};
window.HTMLCanvasElement.prototype.getContext = function () { return null; };
window.scrollTo = () => {};
window.HTMLElement.prototype.scrollTo = () => {};
window.HTMLElement.prototype.setPointerCapture = () => {};
window.matchMedia = window.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {} }));
if (!window.crypto) window.crypto = (await import('node:crypto')).webcrypto;
window.Response = Response; window.Request = Request; window.Headers = Headers; window.fetch = fetch;
window.URL.createObjectURL = window.URL.createObjectURL || (() => 'blob:stub');
window.URL.revokeObjectURL = window.URL.revokeObjectURL || (() => {});
window.MediaRecorder = undefined;
window.AudioContext = window.AudioContext || function(){ return { createOscillator(){ return { connect(){}, start(){}, stop(){}, onended:null, frequency:{value:0}, type:'' }; }, createGain(){ return { connect(){}, gain:{ setValueAtTime(){}, exponentialRampToValueAtTime(){} } }; }, get currentTime(){ return 0; }, get destination(){ return {}; }, close(){} }; };

const errors = [];
window.addEventListener('error', (e) => errors.push('window error: ' + (e.error?.stack || e.message)));
window.console.error = (...args) => {
  const details = args.map((a) => {
    if (a instanceof Error) return a.stack || a.message;
    if (a && typeof a === 'object') {
      const o = { message: a.message, url: a.url, status: a.status, type: a.type, statusText: a.statusText };
      return JSON.stringify(o);
    }
    return String(a);
  });
  errors.push('console.error: ' + details.join(' | '));
};
window.addEventListener('unhandledrejection', (e) => errors.push('unhandledrejection: ' + (e.reason?.stack || e.reason)));
window.console.warn = () => {};

process.stdout.write('--- eval start\n');
try {
  window.eval(bundle);
  process.stdout.write('--- eval done\n');
} catch (e) {
  errors.push('eval threw: ' + (e?.stack || e));
}

await new Promise((r) => setTimeout(r, 1500));
process.stdout.write('--- wait done\n');
const html = window.document.body.innerHTML;
console.log('--- body length:', html.length);
console.log('--- has ZERO:', html.includes('ZERO'));
console.log('--- has auth CTA:', html.includes('Create indestructible account') || html.includes('Log in'));
fs.writeFileSync('/tmp/smoke-body.html', html);
console.log('--- __ZERO_ERROR__:', (window).__ZERO_ERROR__ || 'none');
console.log('--- body snippet:', html.slice(0, 400));
if (errors.length) {
  console.log('--- ERRORS (' + errors.length + '):');
  for (const e of [...new Set(errors)].slice(0, 15)) console.log(e.slice(0, 800));
} else {
  console.log('--- NO RUNTIME ERRORS');
console.log('--- __ZERO_ERROR__:', (window).__ZERO_ERROR__ || 'none');
}
