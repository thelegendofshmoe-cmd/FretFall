// Things every FretFall page does: work offline, and offer to install.
(function () {
  'use strict';
  const root = new URL('../', document.currentScript.src);
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register(new URL('sw.js', root)).catch(() => { /* still works without it */ });
  }
  let evt = null; const watchers = [];
  const tell = () => watchers.forEach(f => f(!!evt));
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); evt = e; tell(); });
  addEventListener('appinstalled', () => { evt = null; tell(); });
  window.FFApp = {
    // f(true) when this browser can install FretFall right now
    onInstallable(f) { watchers.push(f); f(!!evt); },
    async install() { if (!evt) return; const e = evt; evt = null; e.prompt(); try { await e.userChoice; } catch (x) { /* closed */ } tell(); },
    hasUsbKeys: 'requestMIDIAccess' in navigator
  };
})();
