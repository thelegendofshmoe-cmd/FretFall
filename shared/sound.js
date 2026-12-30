// FretFall's own sounds, made on the spot (no sound files): piano, mbira and drums.
(function () {
  'use strict';
  let ac = null, out = null, on = true;
  // Browsers only allow sound after a tap, so call this from a tap or key press.
  function wake() {
    if (!on) return;
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ac = new AC();
      out = ac.createDynamicsCompressor();
      out.connect(ac.destination);
    }
    if (ac.state !== 'running') ac.resume().catch(() => {});
  }
  function setOn(v) { on = v; if (on) wake(); else if (ac) ac.suspend().catch(() => {}); }
  const ready = () => on && ac;
  const freq = midi => 440 * Math.pow(2, (midi - 69) / 12);
  // One ringing tone: parts are [wave, times the pitch, loudness, seconds]
  function ring(f, t, parts, loud) {
    for (const [type, times, level, dur] of parts) {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = type; o.frequency.value = f * times;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(loud * level, t + 0.005);
      g.gain.exponentialRampToValueAtTime(loud * level * 0.35, t + Math.min(0.25, dur / 2));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.05);
    }
  }
  let hiss = null;
  function noise(t, dur, loud, type, hz) {
    if (!hiss) { hiss = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = hiss.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = hiss; f.type = type; f.frequency.value = hz;
    g.gain.setValueAtTime(loud, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random() * 0.4); s.stop(t + dur);
  }
  function piano(midi, wait, len, loud) {
    if (!ready()) return;
    const d = Math.max(0.5, Math.min((len || 0.6) + 0.5, 2.6));
    ring(freq(midi), ac.currentTime + Math.max(0, wait || 0), [['triangle', 1, 1, d], ['sine', 2, 0.35, d], ['sine', 3, 0.1, d]], loud || 0.4);
  }
  // A metal key: a clear note that rings, a high "ting" that dies at once, and a bit of thumb
  function mbira(midi, wait, loud) {
    if (!ready()) return;
    const t = ac.currentTime + Math.max(0, wait || 0), d = Math.max(0.9, 2.6 - (midi - 48) * 0.035);
    ring(freq(midi), t, [['sine', 1, 1, d], ['sine', 2, 0.12, d * 0.5], ['sine', 5.8, 0.14, 0.16]], loud || 0.5);
    noise(t, 0.02, 0.06, 'bandpass', 2500);
  }
  function thud() {
    if (!ready()) return;
    const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
    o.type = 'square'; o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(60, t + 0.25);
    g.gain.setValueAtTime(0.18, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.3);
  }
  addEventListener('touchend', () => { if (ac) wake(); }, { passive: true }); // iPads only allow sound after a finger lifts
  window.FFSound = { wake, setOn, get on() { return on; }, piano, mbira, thud };
})();
