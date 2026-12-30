// The microphone, for every instrument, and the choice of which one to use.
// A guitar or bass plugged in through a USB audio adapter shows up in the same list.
(function () {
  'use strict';
  const KEY = 'fretfall.mic';
  const saved = () => { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } };
  const RAW = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
  const supported = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

  async function getStream() {
    if (!supported()) throw Object.assign(new Error('no mic support'), { name: 'NotSupportedError' });
    const id = saved();
    let stream;
    if (id) {
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: Object.assign({ deviceId: { exact: id } }, RAW) }); }
      catch (e) { if (e.name !== 'OverconstrainedError' && e.name !== 'NotFoundError') throw e; } // unplugged: use the normal mic
    }
    if (!stream) stream = await navigator.mediaDevices.getUserMedia({ audio: RAW });
    refresh(); // the names only show once the mic is allowed
    return stream;
  }
  function explain(e) {
    if (e && e.name === 'NotSupportedError') return 'This browser can\'t use the microphone here. Open FretFall from its web link in Chrome or Safari.';
    if (e && e.name === 'NotFoundError') return 'No microphone was found on this device.';
    if (e && e.name === 'NotReadableError') return 'Another app is using the microphone. Close it and try again.';
    return 'The microphone is blocked. Allow it for this page in your browser\'s settings, then try again.';
  }

  const pickers = [];
  async function refresh() {
    if (!supported() || !navigator.mediaDevices.enumerateDevices) return;
    let list = [];
    try { list = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications'); } catch (e) { return; }
    for (const sel of pickers) {
      sel.replaceChildren(new Option('This device\'s usual mic', ''), ...list.map((d, i) => new Option(d.label || 'Input ' + (i + 1), d.deviceId)));
      const id = saved();
      sel.value = list.some(d => d.deviceId === id) ? id : '';
    }
  }
  // Fills a <select> with the inputs. onChange runs after a new one is picked.
  function picker(sel, onChange) {
    pickers.push(sel);
    sel.replaceChildren(new Option('This device\'s usual mic', ''));
    sel.addEventListener('change', () => { try { localStorage.setItem(KEY, sel.value); } catch (e) { /* storage may be off */ } if (onChange) onChange(); });
    refresh();
  }
  if (supported() && navigator.mediaDevices.addEventListener) navigator.mediaDevices.addEventListener('devicechange', refresh);

  window.FFMic = { getStream, explain, picker, supported };
})();
