// FretFall's song library on this device.
// One list for every instrument. Each song keeps its original file exactly as it was added.
// A song: { id, instrument, title, artist, fileName, ext, tempo, data (ArrayBuffer), size, hash, added, addedBy }
// The old apps' songs (Tab Buddy, Keyfall) live in their own storage and are never touched from here.
(function () {
  'use strict';
  const DB_NAME = 'fretfall', STORE = 'songs', OPENED = 'fretfall.opened';
  let dbp = null;

  function open() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => {
        const s = r.result.createObjectStore(STORE, { keyPath: 'id' });
        s.createIndex('instrument', 'instrument');
      };
      r.onsuccess = () => {
        const d = r.result;
        d.onversionchange = () => { d.close(); dbp = null; };
        res(d);
      };
      r.onerror = () => rej(r.error);
    });
    dbp.catch(() => { dbp = null; });
    return dbp;
  }
  function run(mode, fn) {
    return open().then(d => new Promise((res, rej) => {
      const tx = d.transaction(STORE, mode), req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => res(req ? req.result : undefined);
      tx.onerror = () => rej(tx.error);
      tx.onabort = () => rej(tx.error || new Error('The song could not be saved.'));
    }));
  }

  async function fingerprint(buf) {
    const h = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
    return Array.from(h, b => b.toString(16).padStart(2, '0')).join('');
  }
  function newId() {
    const u = crypto.getRandomValues(new Uint8Array(12));
    return Array.from(u, b => b.toString(36).padStart(2, '0')).join('').slice(0, 20);
  }
  const clip = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n); // also turns odd spaces into normal ones
  const extOf = name => ((String(name).match(/\.([^.]+)$/) || [, ''])[1]).toLowerCase();
  const stemOf = name => String(name).replace(/\.[^.]+$/, '');
  // A file name that is safe on Windows, Android and iPads
  const safeName = s => String(s || 'song').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 110) || 'song';

  const all = async instrument => (await run('readonly', s => instrument ? s.index('instrument').getAll(instrument) : s.getAll())) || [];
  const get = id => run('readonly', s => s.get(id));

  // Adds a song. The same file added twice for the same instrument is only kept once.
  async function add(x) {
    const data = x.data instanceof ArrayBuffer ? x.data : new Uint8Array(x.data).slice().buffer;
    if (!data.byteLength) throw new Error('That file is empty.');
    const hash = await fingerprint(data);
    const same = (await all(x.instrument)).find(s => s.hash === hash);
    if (same) return { song: same, added: false };
    const ext = clip(x.ext || extOf(x.fileName), 10).toLowerCase();
    const title = clip(x.title, 200) || 'Untitled';
    const song = {
      id: newId(), instrument: x.instrument, title, artist: clip(x.artist, 200),
      fileName: clip(x.fileName, 200) || safeName(title) + (ext ? '.' + ext : ''), ext,
      tempo: Number(x.tempo) || null, data, size: data.byteLength, hash,
      added: Number(x.added) || Date.now(), addedBy: x.addedBy || null
    };
    await run('readwrite', s => s.put(song));
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    return { song, added: true };
  }
  // Changes a song this device added: { title, tempo, data }
  async function update(id, x) {
    const s = await get(id);
    if (!s) throw new Error('That song is gone.');
    if (x.title) s.title = clip(x.title, 200);
    if (x.tempo) s.tempo = Number(x.tempo) || s.tempo;
    if (x.data) { s.data = x.data instanceof ArrayBuffer ? x.data : new Uint8Array(x.data).slice().buffer; s.size = s.data.byteLength; s.hash = await fingerprint(s.data); }
    await run('readwrite', q => q.put(s));
    return s;
  }
  const remove = id => run('readwrite', s => s.delete(id));

  // When each song was last opened. Kept per device.
  function opened() { try { return JSON.parse(localStorage.getItem(OPENED)) || {}; } catch (e) { return {}; } }
  function markOpened(id) { try { const o = opened(); o[id] = Date.now(); localStorage.setItem(OPENED, JSON.stringify(o)); } catch (e) { /* storage may be off */ } }
  function newestFirst(songs) { const o = opened(); return songs.slice().sort((a, b) => (o[b.id] || b.added) - (o[a.id] || a.added)); }

  function toBase64(buf) {
    const u = new Uint8Array(buf); let s = '';
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function fromBase64(b) {
    const s = atob(b), u = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
    return u.buffer;
  }

  // ---------- one-file backups ----------
  async function makeBackup() {
    const songs = await all();
    return {
      count: songs.length,
      text: JSON.stringify({ app: 'FretFall', format: 1, saved: new Date().toISOString(),
        songs: songs.map(s => ({ instrument: s.instrument, title: s.title, artist: s.artist, fileName: s.fileName, ext: s.ext, tempo: s.tempo, added: s.added, data: toBase64(s.data) })) })
    };
  }
  // Tab Buddy didn't always save a file's type, so work it out from the first bytes.
  function sniffExt(buf) {
    const head = String.fromCharCode.apply(null, new Uint8Array(buf, 0, Math.min(64, buf.byteLength)));
    const m = head.match(/FICHIER GUITAR PRO v(\d)/);
    if (m) return 'gp' + m[1];
    if (head.startsWith('BCF')) return 'gpx';
    if (/<\?xml|<score-/.test(head)) return 'xml';
    return 'gp';
  }
  // Reads a FretFall backup or an old Tab Buddy one. Returns null if it is neither.
  async function openBackup(text) {
    let d; try { d = JSON.parse(text); } catch (e) { return null; }
    if (!d || !Array.isArray(d.songs) || (d.app !== 'FretFall' && d.app !== 'Tab Buddy')) return null;
    const out = { added: 0, had: 0, bad: 0 };
    for (const s of d.songs) {
      try {
        if (typeof s.data !== 'string') throw new Error('no data');
        let x;
        if (d.app === 'FretFall') {
          if (!['guitar', 'piano', 'bass', 'mbira', 'drums'].includes(s.instrument)) throw new Error('unknown instrument');
          x = Object.assign({}, s, { data: fromBase64(s.data) });
        } else {
          const data = s.kind === 'tex' ? new TextEncoder().encode(s.data).buffer : fromBase64(s.data);
          const ext = s.kind === 'tex' ? 'tex' : (s.ext || sniffExt(data));
          x = { instrument: 'guitar', title: s.name, ext, fileName: safeName(s.name) + '.' + ext, added: s.added, data };
        }
        if ((await add(x)).added) out.added++; else out.had++;
      } catch (e) { out.bad++; }
    }
    return out;
  }
  function download(name, data, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data], { type: type || 'application/octet-stream' }));
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  async function saveBackup() {
    const b = await makeBackup();
    if (b.count) download('fretfall-backup-' + new Date().toISOString().slice(0, 10) + '.json', b.text, 'application/json');
    return b.count;
  }

  window.FFLibrary = { all, get, add, update, remove, markOpened, newestFirst, saveBackup, makeBackup, openBackup, download, sniffExt, fromBase64, safeName, extOf, stemOf };
})();
