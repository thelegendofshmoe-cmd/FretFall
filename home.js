// FretFall's home screen: pick an instrument, and look after this device's songs.
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const L = window.FFLibrary;

  // To add an instrument: build its folder, then give it an href here.
  const INSTRUMENTS = [
    { id: 'guitar', name: 'Guitar', href: 'guitar/index.html', about: 'Tabs that scroll, slow down and wait for you. Tuner.' },
    { id: 'piano', name: 'Piano', href: 'piano/index.html', about: 'Falling notes by USB, mic or tapping. Has a tile game.' },
    { id: 'mbira', name: 'Mbira', href: 'mbira/index.html', about: 'Kalimba too. Falling notes by mic or thumbs. Tuner.' },
    { id: 'drums', name: 'Drums', href: 'drums/index.html', about: 'Falling beats. Tap the pads or plug in a USB kit.' },
    { id: 'bass', name: 'Bass guitar', text: 'Tabs, a tuner and Listen mode set up for a bass\'s low notes.',
      ways: ['The mic', 'Plugged in with a USB audio adapter', 'Tapping the neck on screen'] }
  ];

  function row(x, i, counts) {
    const el = document.createElement(x.href ? 'a' : 'button');
    el.className = 'string' + (x.href ? '' : ' soon');
    el.style.setProperty('--gauge', (1 + i) + 'px');
    const t = document.createElement('div'); t.className = 't';
    const b = document.createElement('b'); b.textContent = x.name; t.append(b);
    if (x.href) {
      const s = document.createElement('span');
      const n = counts[x.id] || 0;
      s.textContent = x.about + (n ? ' ' + n + ' of your songs.' : '');
      t.append(s);
      el.href = x.href;
      const go = document.createElement('div'); go.className = 'go';
      go.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4.5v15l12-7.5z"/></svg>';
      el.append(t, go);
    } else {
      const tag = document.createElement('div'); tag.className = 'tag'; tag.textContent = 'Coming soon';
      el.type = 'button';
      el.append(t, tag);
      el.addEventListener('click', () => showSoon(x));
    }
    return el;
  }

  const dlg = $('soon');
  function showSoon(x) {
    $('soonH').textContent = 'Coming soon: ' + x.name;
    $('soonText').textContent = x.text;
    $('soonWays').replaceChildren(...x.ways.map(w => { const li = document.createElement('li'); li.textContent = w; return li; }));
    if (dlg.showModal) dlg.showModal(); else { dlg.classList.add('plain'); dlg.setAttribute('open', ''); }
  }
  const closeSoon = () => { if (dlg.close) dlg.close(); else dlg.removeAttribute('open'); };
  $('soonClose').addEventListener('click', closeSoon);
  dlg.addEventListener('click', e => { if (e.target === dlg) closeSoon(); });

  async function refresh() {
    const counts = {}; let songs = [];
    try {
      songs = await L.all();
      for (const s of songs) counts[s.instrument] = (counts[s.instrument] || 0) + 1;
      $('songNote').textContent = songs.length
        ? songs.length + ' added song' + (songs.length === 1 ? '' : 's') + ' on this device. They open with no internet.'
        : 'No added songs yet. Open an instrument to add some, or start with the ones that come with it.';
    } catch (e) { $('songNote').textContent = 'This browser isn\'t letting FretFall keep songs. Private windows often block it.'; }
    $('btnSave').disabled = !songs.length;
    $('btnSave').hidden = !songs.length;
    $('strings').replaceChildren(...INSTRUMENTS.map((x, i) => row(x, i, counts)));
  }

  $('btnSave').addEventListener('click', async () => {
    const n = await L.saveBackup();
    $('msg').textContent = 'Saved a backup of ' + n + ' song' + (n === 1 ? '' : 's') + ' to your Downloads.';
  });
  $('btnOpen').addEventListener('click', () => $('backupFile').click());
  $('backupFile').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    const r = await L.openBackup(await f.text());
    $('msg').textContent = !r ? 'That file isn\'t a FretFall or Tab Buddy backup.'
      : 'Added ' + r.added + ' song' + (r.added === 1 ? '' : 's') + '.' + (r.had ? ' ' + r.had + ' already here.' : '') + (r.bad ? ' ' + r.bad + ' couldn\'t be read.' : '');
    refresh();
  });
  // Songs saved by Tab Buddy and Keyfall in this same browser
  const plural = (n, w) => n + ' ' + w + ' song' + (n === 1 ? '' : 's');
  async function lookForOld() {
    let n = 0; try { n = await window.FFOldSongs.count(); } catch (e) { /* nothing to bring */ }
    let done = false; try { done = Number(localStorage.getItem('fretfall.oldSongs')) >= n; } catch (e) { /* storage may be off */ }
    $('old').hidden = !n || done;
    $('oldText').textContent = 'Found ' + n + ' song' + (n === 1 ? '' : 's') + ' saved in Tab Buddy and Keyfall on this device. They\'ll be copied. The old apps keep theirs.';
  }
  $('btnOld').addEventListener('click', async () => {
    $('btnOld').disabled = true; $('msg').textContent = 'Copying…';
    const n = await window.FFOldSongs.count(), r = await window.FFOldSongs.bringIn();
    $('msg').textContent = 'Brought in ' + plural(r.guitar, 'guitar') + ' and ' + plural(r.piano, 'piano') + '.' + (r.had ? ' ' + r.had + ' already here.' : '') + (r.bad ? ' ' + r.bad + ' couldn\'t be read.' : '');
    if (!r.bad) try { localStorage.setItem('fretfall.oldSongs', n); } catch (e) { /* storage may be off */ }
    $('btnOld').disabled = false; await lookForOld(); refresh();
  });
  lookForOld();

  window.FFApp.onInstallable(ok => { $('btnInstall').hidden = !ok; });
  $('btnInstall').addEventListener('click', () => window.FFApp.install());
  if (!window.FFApp.hasUsbKeys) {
    $('deviceNote').hidden = false;
    $('deviceNote').textContent = 'This browser can\'t connect USB keyboards or pads. The mic and tapping both work. For USB, use Chrome on Android or a computer.';
  }
  addEventListener('pageshow', e => { if (e.persisted) refresh(); });
  refresh();
})();
