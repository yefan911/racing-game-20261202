// Ember Circuit — sound, synthesised with WebAudio: no audio files, nothing
// to load. An engine hum that follows the car's speed, a skid hush when the
// tail steps out, and short blips for the lights, the lap and the finish.

export function createAudio() {
  let ctx = null;
  let engine = null;
  let engineGain = null;
  let skid = null;
  let skidGain = null;
  let muted = false;
  let master = null;

  function ensure() {
    if (ctx) return true;
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return false;
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.5;
      master.connect(ctx.destination);
      // Engine: a saw and a detuned square through a low pass.
      engine = ctx.createOscillator();
      engine.type = 'sawtooth';
      const engine2 = ctx.createOscillator();
      engine2.type = 'square';
      engineGain = ctx.createGain();
      engineGain.gain.value = 0;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 900;
      engine.connect(filter);
      engine2.connect(filter);
      filter.connect(engineGain);
      engineGain.connect(master);
      engine.frequency.value = 70;
      engine2.frequency.value = 71;
      engine.start();
      engine2.start();
      // Skid: looped noise through a band pass, silent until it is needed.
      const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
      skid = ctx.createBufferSource();
      skid.buffer = noise;
      skid.loop = true;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = 1100;
      skidGain = ctx.createGain();
      skidGain.gain.value = 0;
      skid.connect(band);
      band.connect(skidGain);
      skidGain.connect(master);
      skid.start();
      return true;
    } catch {
      ctx = null;
      return false;
    }
  }

  function blip(freq, seconds, when = 0) {
    if (!ensure() || muted) return;
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.25, ctx.currentTime + when);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + when + seconds);
      osc.connect(gain);
      gain.connect(master);
      osc.start(ctx.currentTime + when);
      osc.stop(ctx.currentTime + when + seconds + 0.05);
    } catch {
      // Sound is garnish: a failure here never stops the race.
    }
  }

  return {
    /** Call on the first user gesture: browsers need one before sound starts. */
    unlock() {
      if (ensure() && ctx.state === 'suspended') ctx.resume().catch(() => {});
    },
    /** The engine note follows speed 0..1; skid is 0..1 while the tail is out. */
    engine(speed01, skid01) {
      if (!ensure() || muted) return;
      try {
        const t = ctx.currentTime;
        engineGain.gain.setTargetAtTime(0.05 + speed01 * 0.1, t, 0.08);
        engine.frequency.setTargetAtTime(65 + speed01 * 165, t, 0.08);
        skidGain.gain.setTargetAtTime(skid01 * 0.12, t, 0.06);
      } catch {
        // See above.
      }
    },
    countdown(final) {
      blip(final ? 1320 : 880, final ? 0.5 : 0.18);
    },
    lap() {
      blip(660, 0.12);
      blip(990, 0.2, 0.12);
    },
    finish() {
      [523, 659, 784, 1047].forEach((freq, i) => blip(freq, 0.28, i * 0.14));
    },
    scrape() {
      blip(180, 0.08);
    },
    toggleMute() {
      muted = !muted;
      if (master) master.gain.value = muted ? 0 : 0.5;
      return muted;
    },
    get muted() {
      return muted;
    },
  };
}
