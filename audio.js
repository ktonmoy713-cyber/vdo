/**
 * NEON RONIN // SECTOR 09 — Procedural Web Audio Engine
 * Multi-bus synthesizer, algorithmic rooftop reverb, time-dilation filter,
 * 138 BPM reactive cyberpunk action score, and layered combat foley.
 */
(function (global) {
  "use strict";

  class ActionAudioEngine {
    constructor() {
      this.ctx = null;
      this.initialized = false;
      this.muted = false;
      this.playing = false;

      // Volumes
      this.sfxLevel = 0.85;
      this.musicLevel = 0.72;
      this.ambLevel = 0.65;

      // Scene state sync
      this.sceneTime = 0;
      this.timeScale = 1.0;
      this.activeVoices = 0;

      // Music sequencer state
      this.bpm = 138;
      this.stepDur = 60 / this.bpm / 4; // 16th note (~0.1087s)
      this.lastStepIndex = -1;
      this.musicAccumulator = 0;

      // Cached buffers
      this.whiteNoise = null;
      this.pinkNoise = null;
      this.reverbImpulse = null;

      // Continuous ambience nodes
      this.rainGain = null;
      this.droneGain = null;
      this.droneOsc1 = null;
      this.droneOsc2 = null;
    }

    init() {
      if (this.initialized) {
        if (this.ctx && this.ctx.state === "suspended") {
          this.ctx.resume();
        }
        return;
      }

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();

      // Master chain: Buses -> TimeFilter -> Saturator -> Compressor -> MasterGain -> Analyser -> Out
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 128;
      this.analyser.smoothingTimeConstant = 0.78;
      this.freqData = new Uint8Array(this.analyser.frequencyBinCount);

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.92;

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 16;
      this.compressor.ratio.value = 5.5;
      this.compressor.attack.value = 0.004;
      this.compressor.release.value = 0.16;

      this.saturator = this.ctx.createWaveShaper();
      this.saturator.curve = this._makeSaturationCurve(2.2);
      this.saturator.oversample = "2x";

      // Dynamic bullet-time lowpass filters
      this.sfxTimeFilter = this.ctx.createBiquadFilter();
      this.sfxTimeFilter.type = "lowpass";
      this.sfxTimeFilter.frequency.value = 18000;
      this.sfxTimeFilter.Q.value = 1.1;

      this.musicTimeFilter = this.ctx.createBiquadFilter();
      this.musicTimeFilter.type = "lowpass";
      this.musicTimeFilter.frequency.value = 18000;
      this.musicTimeFilter.Q.value = 1.4;

      // Buses
      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = this.sfxLevel;

      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = this.musicLevel;

      this.ambBus = this.ctx.createGain();
      this.ambBus.gain.value = this.ambLevel;

      // Prebuild noise & reverb impulse
      this.whiteNoise = this._createNoiseBuffer(2.5, "white");
      this.pinkNoise = this._createNoiseBuffer(3.0, "pink");
      this.reverbImpulse = this._createReverbImpulse(1.65, 2.8);

      this.reverb = this.ctx.createConvolver();
      this.reverb.buffer = this.reverbImpulse;

      this.reverbReturn = this.ctx.createGain();
      this.reverbReturn.gain.value = 0.24;

      this.sfxReverbSend = this.ctx.createGain();
      this.sfxReverbSend.gain.value = 0.34;

      this.musicReverbSend = this.ctx.createGain();
      this.musicReverbSend.gain.value = 0.22;

      // Routing
      this.sfxBus.connect(this.sfxTimeFilter);
      this.sfxBus.connect(this.sfxReverbSend);
      this.sfxReverbSend.connect(this.reverb);

      this.musicBus.connect(this.musicTimeFilter);
      this.musicBus.connect(this.musicReverbSend);
      this.musicReverbSend.connect(this.reverb);

      this.reverb.connect(this.reverbReturn);
      this.reverbReturn.connect(this.compressor);

      this.sfxTimeFilter.connect(this.saturator);
      this.musicTimeFilter.connect(this.saturator);
      this.saturator.connect(this.compressor);
      this.ambBus.connect(this.compressor);

      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);

      this._startAmbience();
      this.initialized = true;
    }

    _makeSaturationCurve(amount) {
      const n = 2048;
      const curve = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const x = (i * 2) / n - 1;
        curve[i] = ((3 + amount) * x * 20 * (Math.PI / 180)) / (Math.PI + amount * Math.abs(x));
      }
      return curve;
    }

    _createNoiseBuffer(seconds, mode) {
      const len = Math.floor(this.ctx.sampleRate * seconds);
      const buf = this.ctx.createBuffer(2, len, this.ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const data = buf.getChannelData(ch);
        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < len; i++) {
          const white = Math.random() * 2 - 1;
          if (mode === "white") {
            data[i] = white;
          } else {
            // Paul Kellet's pink noise filter
            b0 = 0.99886 * b0 + white * 0.0555179;
            b1 = 0.99332 * b1 + white * 0.0750759;
            b2 = 0.96900 * b2 + white * 0.1538520;
            b3 = 0.86650 * b3 + white * 0.3104856;
            b4 = 0.55000 * b4 + white * 0.5329522;
            b5 = -0.7616 * b5 - white * 0.0168980;
            data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
            b6 = white * 0.115926;
          }
        }
      }
      return buf;
    }

    _createReverbImpulse(duration, decay) {
      const rate = this.ctx.sampleRate;
      const len = Math.floor(rate * duration);
      const impulse = this.ctx.createBuffer(2, len, rate);
      for (let ch = 0; ch < 2; ch++) {
        const data = impulse.getChannelData(ch);
        let lp = 0;
        for (let i = 0; i < len; i++) {
          const env = Math.pow(1 - i / len, decay);
          const n = (Math.random() * 2 - 1) * env;
          // Dampen highs smoothly for wet urban concrete tail
          lp = lp * 0.65 + n * 0.35;
          data[i] = lp;
        }
      }
      return impulse;
    }

    _startAmbience() {
      // Continuous looping rain texture (band-shaped pink noise)
      const rainSrc = this.ctx.createBufferSource();
      rainSrc.buffer = this.pinkNoise;
      rainSrc.loop = true;

      const rainHP = this.ctx.createBiquadFilter();
      rainHP.type = "highpass";
      rainHP.frequency.value = 650;

      const rainLP = this.ctx.createBiquadFilter();
      rainLP.type = "lowpass";
      rainLP.frequency.value = 5400;

      this.rainGain = this.ctx.createGain();
      this.rainGain.gain.value = 0.28;

      rainSrc.connect(rainHP);
      rainHP.connect(rainLP);
      rainLP.connect(this.rainGain);
      this.rainGain.connect(this.ambBus);
      rainSrc.start();

      // Deep urban neon drone (D1 = 36.71 Hz + detuned fifth)
      this.droneOsc1 = this.ctx.createOscillator();
      this.droneOsc1.type = "sawtooth";
      this.droneOsc1.frequency.value = 36.71;

      this.droneOsc2 = this.ctx.createOscillator();
      this.droneOsc2.type = "triangle";
      this.droneOsc2.frequency.value = 55.0;

      const droneFilter = this.ctx.createBiquadFilter();
      droneFilter.type = "lowpass";
      droneFilter.frequency.value = 140;

      this.droneGain = this.ctx.createGain();
      this.droneGain.gain.value = 0.16;

      this.droneOsc1.connect(droneFilter);
      this.droneOsc2.connect(droneFilter);
      droneFilter.connect(this.droneGain);
      this.droneGain.connect(this.ambBus);

      this.droneOsc1.start();
      this.droneOsc2.start();
    }

    _trackVoice(durationSec) {
      this.activeVoices++;
      setTimeout(() => {
        this.activeVoices = Math.max(0, this.activeVoices - 1);
      }, Math.max(40, durationSec * 1000));
    }

    setPlaying(isPlaying) {
      this.playing = isPlaying;
      if (!this.initialized) return;
      if (isPlaying && this.ctx.state === "suspended") {
        this.ctx.resume();
      }
      const now = this.ctx.currentTime;
      this.rainGain.gain.setTargetAtTime(isPlaying ? 0.30 : 0.14, now, 0.15);
      this.droneGain.gain.setTargetAtTime(isPlaying ? 0.17 : 0.07, now, 0.15);
    }

    setMuted(muted) {
      this.muted = muted;
      if (!this.initialized) return;
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.92, this.ctx.currentTime, 0.03);
    }

    setVolumes({ sfx, music, amb }) {
      if (sfx !== undefined) this.sfxLevel = sfx;
      if (music !== undefined) this.musicLevel = music;
      if (amb !== undefined) this.ambLevel = amb;
      if (!this.initialized) return;
      const now = this.ctx.currentTime;
      this.sfxBus.gain.setTargetAtTime(this.sfxLevel, now, 0.04);
      this.musicBus.gain.setTargetAtTime(this.musicLevel, now, 0.04);
      this.ambBus.gain.setTargetAtTime(this.ambLevel, now, 0.04);
    }

    resetSequencer(sceneTime) {
      this.sceneTime = sceneTime;
      this.lastStepIndex = Math.floor(sceneTime / this.stepDur) - 1;
    }

    update(sceneTime, dtReal, timeScale, isPlaying) {
      this.sceneTime = sceneTime;
      this.timeScale = timeScale;
      if (!this.initialized) return;

      // Bullet-time audio time-warp filter!
      const now = this.ctx.currentTime;
      const targetCutoff = timeScale < 0.65 ? 520 + timeScale * 1400 : 18500;
      const targetMusicCutoff = timeScale < 0.65 ? 380 + timeScale * 1100 : 18500;
      this.sfxTimeFilter.frequency.setTargetAtTime(targetCutoff, now, 0.045);
      this.musicTimeFilter.frequency.setTargetAtTime(targetMusicCutoff, now, 0.05);

      if (!isPlaying) return;

      // Step-based reactive soundtrack synchronized to sceneTime
      const currentStep = Math.floor(sceneTime / this.stepDur);
      if (currentStep > this.lastStepIndex) {
        // Avoid burst if scrubbed forward rapidly
        if (currentStep - this.lastStepIndex > 4) {
          this.lastStepIndex = currentStep - 1;
        }
        while (this.lastStepIndex < currentStep) {
          this.lastStepIndex++;
          this._triggerMusicStep(this.lastStepIndex, this.lastStepIndex * this.stepDur);
        }
      }
    }

    getSpectrum(outArray) {
      if (!this.initialized || !this.analyser) return false;
      this.analyser.getByteFrequencyData(this.freqData);
      const len = Math.min(outArray.length, this.freqData.length);
      for (let i = 0; i < len; i++) outArray[i] = this.freqData[i];
      return true;
    }

    // =========================================================================
    // PROCEDURAL 138 BPM CYBERPUNK ACTION SCORE
    // =========================================================================
    _triggerMusicStep(step, tScene) {
      // Silence gap during Act IV Iaido Overdrive freeze-frame (28.05s - 28.65s)
      if (tScene >= 28.02 && tScene <= 28.68) return;

      const s = ((step % 16) + 16) % 16;
      const bar = Math.floor(step / 16);
      const now = this.ctx.currentTime + 0.015;

      // Determine Act intensity
      let act = 1;
      if (tScene >= 30.5) act = 5;
      else if (tScene >= 22.0) act = 4;
      else if (tScene >= 14.0) act = 3;
      else if (tScene >= 6.0) act = 2;

      // Chord progression in D minor (D2, Bb1, G1, C2)
      const roots = [36.71, 36.71, 29.14, 32.70]; // D1, D1, Bb0, C1
      const root = roots[bar % 4];

      // 1. Kick drum
      if (act === 1) {
        if (s === 0) this._musicKick(now, 0.55);
      } else if (act === 2) {
        if (s === 0 || s === 4 || s === 8 || s === 12) this._musicKick(now, 0.85);
      } else if (act === 3) {
        // Heavy half-time industrial groove
        if (s === 0 || s === 6 || s === 10) this._musicKick(now, 0.95);
      } else if (act === 4) {
        // Overdrive double-kick pressure
        if (s === 0 || s === 3 || s === 4 || s === 8 || s === 11 || s === 12 || s === 14) {
          this._musicKick(now, 1.0);
        }
      }

      // 2. Snare / Industrial Clap
      if (act === 2 && (s === 4 || s === 12)) {
        this._musicSnare(now, 0.65);
      } else if (act === 3 && (s === 8)) {
        this._musicSnare(now, 0.95);
      } else if (act === 4 && (s === 4 || s === 12)) {
        this._musicSnare(now, 0.95);
      }

      // 3. Hi-hats
      if (act >= 2 && act <= 4) {
        if (s % 2 === 1) this._musicHat(now, act === 4 ? 0.24 : 0.16, false);
        if (act === 4 && s === 14) this._musicHat(now, 0.28, true);
      }

      // 4. Driving Cyberpunk Bassline
      if (act === 1 && (s % 4 === 0)) {
        this._musicBass(now, root * 2, 0.22, 420);
      } else if (act === 2 || act === 3) {
        const oct = s % 4 === 2 ? 4 : 2;
        this._musicBass(now, root * oct, 0.13, act === 3 ? 1150 : 920);
      } else if (act === 4) {
        const oct = s % 2 === 1 ? 4 : 2;
        this._musicBass(now, root * oct, 0.11, 1600);
      }

      // 5. Tension Arp / Lead Synth
      const arpScale = [1, 1.189, 1.335, 1.498, 1.782, 2.0]; // D minor pentatonic ratios
      if (act === 1 && s % 2 === 0) {
        const note = 293.66 * arpScale[(step / 2) % arpScale.length];
        this._musicArp(now, note, 0.16, 0.12);
      } else if (act === 2 && s % 2 === 0) {
        const pattern = [0, 2, 3, 5, 3, 2, 1, 4];
        const note = 293.66 * arpScale[pattern[(step / 2) % pattern.length]];
        this._musicArp(now, note, 0.14, 0.20);
      } else if (act === 4) {
        const pattern = [0, 3, 4, 5, 4, 5, 2, 3];
        const note = 587.33 * arpScale[pattern[step % pattern.length]];
        this._musicArp(now, note, 0.11, 0.22);
      }

      // 6. Pad swell on bar start (Acts 1, 3, 5)
      if (s === 0 && (act === 1 || act === 5 || (act === 3 && bar % 2 === 0))) {
        this._musicPad(now, root * 4, act === 5 ? 0.26 : 0.18, this.stepDur * 15);
      }
    }

    _musicKick(time, amp) {
      this._trackVoice(0.28);
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(145, time);
      osc.frequency.exponentialRampToValueAtTime(42, time + 0.065);
      osc.frequency.exponentialRampToValueAtTime(28, time + 0.22);

      gain.gain.setValueAtTime(0.65 * amp, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.24);

      osc.connect(gain);
      gain.connect(this.musicBus);
      osc.start(time);
      osc.stop(time + 0.25);
    }

    _musicSnare(time, amp) {
      this._trackVoice(0.22);
      // Noise burst
      const src = this.ctx.createBufferSource();
      src.buffer = this.whiteNoise;
      const bp = this.ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 1850;
      bp.Q.value = 0.9;

      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.36 * amp, time);
      nGain.gain.exponentialRampToValueAtTime(0.001, time + 0.18);

      src.connect(bp);
      bp.connect(nGain);
      nGain.connect(this.musicBus);
      src.start(time);
      src.stop(time + 0.19);

      // Punch body
      const osc = this.ctx.createOscillator();
      const oGain = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(210, time);
      osc.frequency.exponentialRampToValueAtTime(95, time + 0.09);
      oGain.gain.setValueAtTime(0.28 * amp, time);
      oGain.gain.exponentialRampToValueAtTime(0.001, time + 0.1);
      osc.connect(oGain);
      oGain.connect(this.musicBus);
      osc.start(time);
      osc.stop(time + 0.11);
    }

    _musicHat(time, amp, open) {
      this._trackVoice(open ? 0.18 : 0.06);
      const src = this.ctx.createBufferSource();
      src.buffer = this.whiteNoise;
      const hp = this.ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 7200;

      const g = this.ctx.createGain();
      const dur = open ? 0.15 : 0.045;
      g.gain.setValueAtTime(amp, time);
      g.gain.exponentialRampToValueAtTime(0.001, time + dur);

      src.connect(hp);
      hp.connect(g);
      g.connect(this.musicBus);
      src.start(time);
      src.stop(time + dur + 0.01);
    }

    _musicBass(time, freq, dur, cutoff) {
      this._trackVoice(dur + 0.04);
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      osc1.type = "sawtooth";
      osc2.type = "square";
      osc1.frequency.setValueAtTime(freq, time);
      osc2.frequency.setValueAtTime(freq * 1.004, time);

      const filter = this.ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(cutoff, time);
      filter.frequency.exponentialRampToValueAtTime(140, time + dur);
      filter.Q.value = 3.2;

      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.26, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + dur + 0.02);

      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(gain);
      gain.connect(this.musicBus);
      osc1.start(time);
      osc2.start(time);
      osc1.stop(time + dur + 0.03);
      osc2.stop(time + dur + 0.03);
    }

    _musicArp(time, freq, dur, amp) {
      this._trackVoice(dur + 0.05);
      const osc = this.ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(freq, time);

      const lp = this.ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(3400, time);
      lp.frequency.exponentialRampToValueAtTime(650, time + dur);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(amp, time);
      g.gain.exponentialRampToValueAtTime(0.001, time + dur);

      osc.connect(lp);
      lp.connect(g);
      g.connect(this.musicBus);
      osc.start(time);
      osc.stop(time + dur + 0.02);
    }

    _musicPad(time, freq, amp, dur) {
      this._trackVoice(dur);
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      osc1.type = "sawtooth";
      osc2.type = "sawtooth";
      osc1.frequency.setValueAtTime(freq, time);
      osc2.frequency.setValueAtTime(freq * 1.498, time); // Fifth

      const lp = this.ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 900;

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, time);
      g.gain.linearRampToValueAtTime(amp, time + 0.25);
      g.gain.exponentialRampToValueAtTime(0.001, time + dur);

      osc1.connect(lp);
      osc2.connect(lp);
      lp.connect(g);
      g.connect(this.musicBus);
      osc1.start(time);
      osc2.start(time);
      osc1.stop(time + dur + 0.05);
      osc2.stop(time + dur + 0.05);
    }

    // =========================================================================
    // LAYERED COMBAT FOLEY & CINEMA SFX
    // =========================================================================
    playThunder() {
      if (!this.initialized) return;
      const now = this.ctx.currentTime;
      this._trackVoice(2.4);

      const src = this.ctx.createBufferSource();
      src.buffer = this.pinkNoise;

      const lp = this.ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(480, now);
      lp.frequency.exponentialRampToValueAtTime(75, now + 2.1);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.85, now + 0.08);
      g.gain.exponentialRampToValueAtTime(0.002, now + 2.3);

      src.connect(lp);
      lp.connect(g);
      g.connect(this.sfxBus);
      src.start(now);
      src.stop(now + 2.35);
    }

    playLanding(intensity = 1.0) {
      if (!this.initialized) return;
      const now = this.ctx.currentTime;
      this._trackVoice(0.45);

      // Concrete sub impact
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(115, now);
      osc.frequency.exponentialRampToValueAtTime(32, now + 0.24);
      g.gain.setValueAtTime(0.7 * intensity, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(g);
      g.connect(this.sfxBus);
      osc.start(now);
      osc.stop(now + 0.3);

      // Wet puddle splash noise
      const src = this.ctx.createBufferSource();
      src.buffer = this.whiteNoise;
      const bp = this.ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(2400, now);
      bp.frequency.exponentialRampToValueAtTime(700, now + 0.26);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.32 * intensity, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      src.connect(bp);
      bp.connect(ng);
      ng.connect(this.sfxBus);
      src.start(now);
      src.stop(now + 0.3);
    }

    playFootstep() {
      if (!this.initialized) return;
      const now = this.ctx.currentTime;
      this._trackVoice(0.12);

      const src = this.ctx.createBufferSource();
      src.buffer = this.whiteNoise;
      const bp = this.ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 1450 + Math.random() * 400;
      bp.Q.value = 1.6;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.16, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.sfxBus);
      src.start(now);
      src.stop(now + 0.09);
    }

    playUnsheathe() {
      if (!this.initialized) return;
      const now = this.ctx.currentTime;
      this._trackVoice(0.85);

      // Metallic scrape sweep (FM harmonic)
      const mod = this.ctx.createOscillator();
      const car = this.ctx.createOscillator();
      const modGain = this.ctx.createGain();
      const outGain = this.ctx.createGain();

      car.type = "sine";
      mod.type = "triangle";
      car.frequency.setValueAtTime(1450, now);
      car.frequency.exponentialRampToValueAtTime(3400, now + 0.22);
      mod.frequency.setValueAtTime(2180, now);
      modGain.gain.setValueAtTime(950, now);
      modGain.gain.exponentialRampToValueAtTime(80, now + 0.65);

      outGain.gain.setValueAtTime(0.001, now);
      outGain.gain.linearRampToValueAtTime(0.35, now + 0.04);
      outGain.gain.exponentialRampToValueAtTime(0.001, now + 0.78);

      mod.connect(modGain);
      modGain.connect(car.frequency);
      car.connect(outGain);
      outGain.connect(this.sfxBus);
      mod.start(now);
      car.start(now);
      mod.stop(now + 0.8);
      car.stop(now + 0.8);

      // Plasma blade ignition hum
      const hum = this.ctx.createOscillator();
      const humG = this.ctx.createGain();
      hum.type = "sawtooth";
      hum.frequency.setValueAtTime(140, now + 0.05);
      hum.frequency.exponentialRampToValueAtTime(420, now + 0.28);
      humG.gain.setValueAtTime(0.001, now + 0.05);
      humG.gain.linearRampToValueAtTime(0.18, now + 0.14);
      humG.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
      hum.connect(humG);
      humG.connect(this.sfxBus);
      hum.start(now + 0.05);
      hum.stop(now + 0.58);
    }

    playSheathe() {
      if (!this.initialized) return;
      const now = this.ctx.currentTime;
      this._trackVoice(0.5);

      // Slide + crisp latch click
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(2900, now + 0.16);
      osc.frequency.exponentialRampToValueAtTime(1600, now + 0.22);
      g.gain.setValueAtTime(0.32, now + 0.16);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
      osc.connect(g);
      g.connect(this.sfxBus);
      osc.start(now + 0.16);
      osc.stop(now + 0.46);

      const src = this.ctx.createBufferSource();
      src.buffer = this.whiteNoise;
      const hp = this.ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 3400;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.18, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      src.connect(hp);
      hp.connect(ng);
      ng.connect(this.sfxBus);
      src.start(now);
      src.stop(now + 0.2);
    }

    playSlash(heavy = false) {
      if (!this.initialized) return;
      const now = this.ctx.currentTime;
      const dur = heavy ? 0.34 : 0.22;
      this._trackVoice(dur + 0.05);

      // Air whoosh
      const src = this.ctx.createBufferSource();
      src.buffer = this.whiteNoise;
      const bp = this.ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.Q.value = 1.9;
      bp.frequency.setValueAtTime(heavy ? 1800 : 2800, now);
      bp.frequency.exponentialRampToValueAtTime(heavy ? 320 : 520, now + dur);

      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.01, now);
      ng.gain.linearRampToValueAtTime(heavy ? 0.58 : 0.42, now + 0.03);
      ng.gain.exponentialRampToValueAtTime(0.001, now + dur);

      src.connect(bp);
      bp.connect(ng);
      ng.connect(this.sfxBus);
      src.start(now);
      src.stop(now + dur + 0.02);

      // Plasma blade Doppler whine
      const osc = this.ctx.createOscillator();
      const og = this.ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(heavy ? 620 : 880, now);
      osc.frequency.exponentialRampToValueAtTime(heavy ? 160 : 240, now + dur);
      og.gain.setValueAtTime(heavy ? 0.24 : 0.16, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(og);
      og.connect(this.sfxBus);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    }

    playLaserShot(pitchScale = 1.0) {
      if (!this.initialized) return;
      const now = this.ctx.currentTime;
      this._trackVoice(0.2);

      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(1650 * pitchScale, now);
      osc.frequency.exponentialRampToValueAtTime(165 * pitchScale, now + 0.15);

      const lp = this.ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 4200;

      g.gain.setValueAtTime(0.24, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

      osc.connect(lp);
      lp.connect(g);
      g.connect(this.sfxBus);
      osc.start(now);
      osc.stop(now + 0.18);
    }

    playDeflect(index = 0) {
      if (!this.initialized) return;
      const now = this.ctx.currentTime;
      this._trackVoice(0.32);

      const base = 1900 + (index % 4) * 260;
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      osc1.type = "sine";
      osc2.type = "triangle";
      osc1.frequency.setValueAtTime(base, now);
      osc1.frequency.exponentialRampToValueAtTime(base * 1.45, now + 0.06);
      osc1.frequency.exponentialRampToValueAtTime(900, now + 0.25);

      osc2.frequency.setValueAtTime(base * 1.52, now);
      osc2.frequency.exponentialRampToValueAtTime(720, now + 0.24);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.36, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

      osc1.connect(g);
      osc2.connect(g);
      g.connect(this.sfxBus);
      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + 0.3);
      osc2.stop(now + 0.3);
    }

    playParryClash() {
      if (!this.initialized) return;
      const now = this.ctx.currentTime;
      this._trackVoice(0.8);

      // Screaming FM metallic lock + electric crackle
      const car = this.ctx.createOscillator();
      const mod = this.ctx.createOscillator();
      const modG = this.ctx.createGain();
      const g = this.ctx.createGain();

      car.type = "sawtooth";
      mod.type = "square";
      car.frequency.setValueAtTime(1240, now);
      car.frequency.linearRampToValueAtTime(1780, now + 0.35);
      mod.frequency.setValueAtTime(340, now);
      modG.gain.setValueAtTime(680, now);

      g.gain.setValueAtTime(0.38, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.72);

      mod.connect(modG);
      modG.connect(car.frequency);
      car.connect(g);
      g.connect(this.sfxBus);
      mod.start(now);
      car.start(now);
      mod.stop(now + 0.75);
      car.stop(now + 0.75);

      // Sub impact punch
      this.playLanding(0.85);
    }

    playMissileLaunch() {
      if (!this.initialized) return;
      const now = this.ctx.currentTime;
      this._trackVoice(0.45);

      const src = this.ctx.createBufferSource();
      src.buffer = this.whiteNoise;
      const bp = this.ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(700, now);
      bp.frequency.exponentialRampToValueAtTime(2200, now + 0.28);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.26, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);

      src.connect(bp);
      bp.connect(g);
      g.connect(this.sfxBus);
      src.start(now);
      src.stop(now + 0.4);
    }

    playRailgunCharge() {
      if (!this.initialized) return;
      const now = this.ctx.currentTime;
      this._trackVoice(1.2);

      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(110, now);
      osc.frequency.exponentialRampToValueAtTime(1480, now + 1.05);

      const lp = this.ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(400, now);
      lp.frequency.exponentialRampToValueAtTime(5200, now + 1.05);

      g.gain.setValueAtTime(0.01, now);
      g.gain.linearRampToValueAtTime(0.36, now + 0.95);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.15);

      osc.connect(lp);
      lp.connect(g);
      g.connect(this.sfxBus);
      osc.start(now);
      osc.stop(now + 1.18);
    }

    playRailgunBeam() {
      if (!this.initialized) return;
      const now = this.ctx.currentTime;
      this._trackVoice(1.1);

      const osc = this.ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(185, now);
      osc.frequency.exponentialRampToValueAtTime(62, now + 0.9);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.45, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.95);

      osc.connect(g);
      g.connect(this.sfxBus);
      osc.start(now);
      osc.stop(now + 1.0);

      // Roaring plasma noise
      const src = this.ctx.createBufferSource();
      src.buffer = this.pinkNoise;
      const bp = this.ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 1100;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.55, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
      src.connect(bp);
      bp.connect(ng);
      ng.connect(this.sfxBus);
      src.start(now);
      src.stop(now + 0.98);
    }

    playExplosion(size = 1.0) {
      if (!this.initialized) return;
      const now = this.ctx.currentTime;
      const dur = 0.75 + size * 0.65;
      this._trackVoice(dur);

      // Deep sub-bass boom
      const sub = this.ctx.createOscillator();
      const subG = this.ctx.createGain();
      sub.type = "sine";
      sub.frequency.setValueAtTime(135, now);
      sub.frequency.exponentialRampToValueAtTime(24, now + dur * 0.8);
      subG.gain.setValueAtTime(0.85 * Math.min(1.4, size), now);
      subG.gain.exponentialRampToValueAtTime(0.001, now + dur * 0.9);
      sub.connect(subG);
      subG.connect(this.sfxBus);
      sub.start(now);
      sub.stop(now + dur);

      // Crunchy debris blast
      const src = this.ctx.createBufferSource();
      src.buffer = this.pinkNoise;
      const lp = this.ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(4800, now);
      lp.frequency.exponentialRampToValueAtTime(130, now + dur);

      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.75 * Math.min(1.3, size), now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + dur);
      src.connect(lp);
      lp.connect(ng);
      ng.connect(this.sfxBus);
      src.start(now);
      src.stop(now + dur + 0.05);
    }

    playSlowMo(entering = true) {
      if (!this.initialized) return;
      const now = this.ctx.currentTime;
      this._trackVoice(0.65);

      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = "sine";
      if (entering) {
        osc.frequency.setValueAtTime(280, now);
        osc.frequency.exponentialRampToValueAtTime(34, now + 0.45);
        g.gain.setValueAtTime(0.55, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
      } else {
        osc.frequency.setValueAtTime(42, now);
        osc.frequency.exponentialRampToValueAtTime(320, now + 0.25);
        g.gain.setValueAtTime(0.05, now);
        g.gain.linearRampToValueAtTime(0.35, now + 0.2);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      }
      osc.connect(g);
      g.connect(this.sfxBus);
      osc.start(now);
      osc.stop(now + 0.6);
    }

    playOverdriveCut() {
      if (!this.initialized) return;
      const now = this.ctx.currentTime;
      this._trackVoice(1.1);

      // Razor high-frequency anime flash chime + sub snap
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(3600, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.55);
      g.gain.setValueAtTime(0.45, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
      osc.connect(g);
      g.connect(this.sfxBus);
      osc.start(now);
      osc.stop(now + 0.68);

      this.playSlash(true);
    }
  }

  global.ActionAudioEngine = ActionAudioEngine;
})(window);
