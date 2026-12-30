// "Bring in my old songs": copies songs saved by Tab Buddy and Keyfall in this browser into FretFall.
// It only ever reads the old apps' storage. Nothing there is changed or erased.
(function () {
  'use strict';
  const L = window.FFLibrary;

  // Tab Buddy keeps songs in its own database. Opening a database that isn't there would create it, so stop that.
  function tabBuddySongs() {
    return new Promise(done => {
      let r; try { r = indexedDB.open('tabbuddy'); } catch (e) { done([]); return; }
      r.onupgradeneeded = () => r.transaction.abort(); // it wasn't there
      r.onerror = e => { e.preventDefault(); done([]); };
      r.onsuccess = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('songs')) { d.close(); done([]); return; }
        const q = d.transaction('songs', 'readonly').objectStore('songs').getAll();
        q.onsuccess = () => { d.close(); done(q.result || []); };
        q.onerror = () => { d.close(); done([]); };
      };
    });
  }
  function keyfallSongs() {
    try { const a = JSON.parse(localStorage.getItem('keyfall.songs.v1') || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  async function find() {
    const out = [];
    for (const s of await tabBuddySongs()) {
      try {
        const data = s.kind === 'tex' ? new TextEncoder().encode(s.data).buffer : s.data;
        const ext = s.kind === 'tex' ? 'tex' : (s.ext || L.sniffExt(data));
        out.push({ instrument: 'guitar', title: s.name, ext, fileName: L.safeName(s.name) + '.' + ext, added: s.added, data });
      } catch (e) { out.push(null); }
    }
    for (const s of keyfallSongs()) {
      // Keyfall's ids are the time each song was added
      try { out.push({ instrument: 'piano', title: s.name, ext: 'mid', fileName: L.safeName(s.name) + '.mid', added: parseInt(s.id, 36) || 0, data: L.fromBase64(s.b64) }); } catch (e) { out.push(null); }
    }
    return out;
  }
  async function bringIn() {
    const r = { guitar: 0, piano: 0, had: 0, bad: 0 };
    for (const x of await find()) {
      if (!x) { r.bad++; continue; }
      try { if ((await L.add(x)).added) r[x.instrument]++; else r.had++; } catch (e) { r.bad++; }
    }
    return r;
  }
  window.FFOldSongs = { count: async () => (await find()).length, bringIn };
})();
