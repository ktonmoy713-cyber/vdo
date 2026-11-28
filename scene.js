/**
 * NEON RONIN // SECTOR 09 — Procedural 60fps Canvas 2D Action Engine
 * Articulated character kinematics, Verlet scarf simulation, dynamic camera,
 * bullet-time dilation, hit-stop impact frames, and synchronized audio cues.
 */
(function () {
  "use strict";

  const TOTAL_DURATION = 35.0;
  const VIRTUAL_W = 1280;
  const VIRTUAL_H = 720;
  const GROUND_Y = 552;

  // Math utilities
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smoothstep = (t) => {
    const c = clamp(t, 0, 1);
    return c * c * (3 - 2 * c);
  };
  const easeOutCubic = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
  const easeInOutQuart = (t) => {
    const c = clamp(t, 0, 1);
    return c < 0.5 ? 8 * c * c * c * c : 1 - Math.pow(-2 * c + 2, 4) / 2;
  };
  const rand = (lo, hi) => lo + Math.random() * (hi - lo);

  // ===========================================================================
  // DOM & ENGINE REFERENCES
  // ===========================================================================
  const canvas = document.getElementById("sceneCanvas");
  const ctx = canvas.getContext("2d");
  const meterCanvas = document.getElementById("audioMeter");
  const meterCtx = meterCanvas.getContext("2d");

  const startOverlay = document.getElementById("startOverlay");
  const endOverlay = document.getElementById("endOverlay");
  const btnLaunch = document.getElementById("btnLaunch");
  const btnReplayEnd = document.getElementById("btnReplayEnd");
  const btnPlayPause = document.getElementById("btnPlayPause");
  const btnRestart = document.getElementById("btnRestart");
  const btnSlowMo = document.getElementById("btnSlowMo");
  const btnCamShake = document.getElementById("btnCamShake");
  const btnMute = document.getElementById("btnMute");
  const timelineSlider = document.getElementById("timelineSlider");
  const timeCurrentEl = document.getElementById("timeCurrent");
  const actLabelEl = document.getElementById("actLabel");
  const fpsLabelEl = document.getElementById("fpsLabel");
  const timeScaleLabelEl = document.getElementById("timeScaleLabel");
  const voiceLabelEl = document.getElementById("voiceLabel");
  const volSfxEl = document.getElementById("volSfx");
  const volMusicEl = document.getElementById("volMusic");
  const volAmbEl = document.getElementById("volAmb");

  const audio = new window.ActionAudioEngine();

  // ===========================================================================
  // PLAYBACK & CAMERA STATE
  // ===========================================================================
  const state = {
    started: false,
    playing: false,
    time: 0,
    prevTime: 0,
    manualSlowMo: false,
    camShakeEnabled: true,
    timeScale: 1.0,
    hitStop: 0,
    impactFlash: 0,
    noirHold: 0,
    lightningFlash: 0,

    cam: {
      x: VIRTUAL_W * 0.5,
      y: VIRTUAL_H * 0.5,
      zoom: 1.0,
      shake: 0,
      angle: 0
    }
  };

  // ===========================================================================
  // BACKGROUND CITY SKYLINE & RAIN SETUP
  // ===========================================================================
  const buildings = [];
  for (let layer = 0; layer < 3; layer++) {
    const count = 16 + layer * 4;
    for (let i = 0; i < count; i++) {
      const w = rand(55, 130) * (1 - layer * 0.12);
      const h = rand(180, 440) * (1 - layer * 0.14);
      const x = (i / count) * (VIRTUAL_W + 240) - 120 + rand(-25, 25);
      const neonColor =
        Math.random() < 0.52 ? "#00f0ff" : Math.random() < 0.7 ? "#ff2a85" : "#ffb800";
      const windows = [];
      const cols = Math.floor(w / 14);
      const rows = Math.floor(h / 18);
      for (let r = 1; r < rows - 1; r++) {
        for (let c = 1; c < cols - 1; c++) {
          if (Math.random() < 0.36) {
            windows.push({
              rx: c * 14,
              ry: r * 18,
              color: Math.random() < 0.85 ? "rgba(130, 210, 255, 0.25)" : neonColor
            });
          }
        }
      }
      buildings.push({ layer, x, w, h, neonColor, hasSign: Math.random() < 0.35, windows });
    }
  }

  const rainDrops = [];
  for (let i = 0; i < 220; i++) {
    rainDrops.push({
      x: rand(-100, VIRTUAL_W + 200),
      y: rand(0, VIRTUAL_H),
      len: rand(14, 34),
      speed: rand(780, 1180),
      alpha: rand(0.12, 0.38)
    });
  }

  // ===========================================================================
  // POOLS: PARTICLES, SLASH ARCS, SHOCKWAVES, AFTERIMAGES, PROJECTILES, DEBRIS
  // ===========================================================================
  let particles = [];
  let slashes = [];
  let shockwaves = [];
  let afterimages = [];
  let projectiles = [];
  let debris = [];

  function clearTransientFX() {
    particles = [];
    slashes = [];
    shockwaves = [];
    afterimages = [];
    projectiles = [];
    debris = [];
    state.hitStop = 0;
    state.impactFlash = 0;
    state.noirHold = 0;
    state.cam.shake = 0;
  }

  function spawnSparks(x, y, count, color, speedMin = 140, speedMax = 580, angleCenter = 0, spread = Math.PI * 2) {
    for (let i = 0; i < count; i++) {
      const a = angleCenter + rand(-spread * 0.5, spread * 0.5);
      const sp = rand(speedMin, speedMax);
      particles.push({
        type: "spark",
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: rand(0.22, 0.72),
        maxLife: 0.72,
        size: rand(1.4, 3.2),
        color,
        gravity: 950
      });
    }
  }

  function spawnSmoke(x, y, count, color = "rgba(180,210,240,0.32)") {
    for (let i = 0; i < count; i++) {
      particles.push({
        type: "smoke",
        x: x + rand(-18, 18),
        y: y + rand(-12, 12),
        vx: rand(-55, 55),
        vy: rand(-95, -20),
        life: rand(0.5, 1.3),
        maxLife: 1.3,
        size: rand(12, 34),
        color,
        gravity: -25
      });
    }
  }

  function spawnSlash(x, y, radius, startA, endA, color = "#00f0ff", thickness = 16, life = 0.24) {
    slashes.push({ x, y, radius, startA, endA, color, thickness, life, maxLife: life });
  }

  function spawnShockwave(x, y, maxR, color = "#00f0ff", life = 0.42, lineWidth = 4) {
    shockwaves.push({ x, y, r: 8, maxR, color, life, maxLife: life, lineWidth });
  }

  function spawnExplosion(x, y, scale = 1.0, primaryColor = "#ff6a2a") {
    spawnShockwave(x, y, 160 * scale, "#ffffff", 0.35, 6);
    spawnShockwave(x, y, 240 * scale, primaryColor, 0.55, 4);
    spawnSparks(x, y, Math.floor(42 * scale), "#ffae42", 180, 760 * scale);
    spawnSparks(x, y, Math.floor(24 * scale), "#00f0ff", 140, 520 * scale);
    spawnSmoke(x, y, Math.floor(14 * scale), "rgba(40, 48, 65, 0.65)");
    for (let i = 0; i < Math.floor(10 * scale); i++) {
      debris.push({
        x,
        y,
        vx: rand(-340, 340) * scale,
        vy: rand(-520, -120) * scale,
        rot: rand(0, Math.PI * 2),
        vrot: rand(-12, 12),
        w: rand(6, 16) * scale,
        h: rand(4, 10) * scale,
        color: Math.random() < 0.5 ? "#263244" : "#ff4d6d",
        life: rand(0.9, 1.8)
      });
    }
    state.cam.shake = Math.max(state.cam.shake, 16 * scale);
    state.impactFlash = Math.max(state.impactFlash, 0.35 * Math.min(1.4, scale));
  }

  // ===========================================================================
  // HERO (KAI) + VERLET SCARF PHYSICS
  // ===========================================================================
  const scarfNodes = [];
  for (let i = 0; i < 11; i++) {
    scarfNodes.push({ x: 190 - i * 10, y: 260, px: 190 - i * 10, py: 260 });
  }

  function resetScarf(anchorX, anchorY) {
    for (let i = 0; i < scarfNodes.length; i++) {
      scarfNodes[i].x = anchorX - i * 10;
      scarfNodes[i].y = anchorY;
      scarfNodes[i].px = scarfNodes[i].x;
      scarfNodes[i].py = scarfNodes[i].y;
    }
  }

  function updateScarf(anchorX, anchorY, facing, dt, windStrength = 1.0) {
    if (dt <= 0) return;
    scarfNodes[0].x = anchorX;
    scarfNodes[0].y = anchorY;
    const t = state.time;
    const windX = (-190 * facing + Math.sin(t * 7.5) * 75) * windStrength;
    const windY = Math.cos(t * 9.2) * 55 + 40;

    for (let i = 1; i < scarfNodes.length; i++) {
      const n = scarfNodes[i];
      const vx = (n.x - n.px) * 0.9;
      const vy = (n.y - n.py) * 0.9;
      n.px = n.x;
      n.py = n.y;
      n.x += vx + windX * dt * dt * 18;
      n.y += vy + windY * dt * dt * 18;
    }

    const segLen = 9.5;
    for (let iter = 0; iter < 5; iter++) {
      scarfNodes[0].x = anchorX;
      scarfNodes[0].y = anchorY;
      for (let i = 1; i < scarfNodes.length; i++) {
        const a = scarfNodes[i - 1];
        const b = scarfNodes[i];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 0.001;
        const diff = (dist - segLen) / dist;
        if (i === 1) {
          b.x -= dx * diff;
          b.y -= dy * diff;
        } else {
          a.x += dx * diff * 0.35;
          a.y += dy * diff * 0.35;
          b.x -= dx * diff * 0.65;
          b.y -= dy * diff * 0.65;
        }
      }
    }
  }

  // ===========================================================================
  // DETERMINISTIC HERO POSE & ENEMY CHOREOGRAPHY EVALUATOR
  // ===========================================================================
  function evaluateHero(t) {
    // Default hero descriptor
    const h = {
      x: 190,
      y: 266,
      facing: 1,
      lean: 0.15,
      crouch: 0.55,
      armAngle: -0.6,
      bladeDrawn: false,
      bladeAngle: -0.5,
      bladeGlow: 1.0,
      runCycle: 0,
      airSpin: 0,
      sliding: false,
      sheathing: false
    };

    if (t < 3.6) {
      // Act I: Perched atop left spire, watching drones descend
      h.x = 190;
      h.y = 266;
      h.crouch = 0.62;
      h.lean = 0.25;
      h.armAngle = 0.8;
    } else if (t < 4.35) {
      // Leap off spire + flip to rooftop
      const p = (t - 3.6) / 0.75;
      h.x = lerp(190, 320, smoothstep(p));
      h.y = lerp(266, GROUND_Y, p * p) - Math.sin(p * Math.PI) * 110;
      h.airSpin = p * Math.PI * 2;
      h.crouch = 0.4;
    } else if (t < 6.0) {
      // Superhero landing & unsheathe
      const standUp = smoothstep((t - 4.55) / 0.55);
      h.x = 320;
      h.y = GROUND_Y;
      h.crouch = lerp(0.85, 0.12, standUp);
      h.lean = lerp(0.45, 0.12, standUp);
      h.bladeDrawn = t >= 4.92;
      h.bladeAngle = t < 5.2 ? lerp(2.2, -0.38, smoothstep((t - 4.92) / 0.28)) : -0.38;
      h.armAngle = h.bladeDrawn ? -0.45 : 0.7;
    } else if (t < 9.0) {
      // Act II: Bullet deflection stance (4 rapid parries)
      h.x = lerp(320, 365, smoothstep((t - 6.0) / 2.5));
      h.y = GROUND_Y;
      h.bladeDrawn = true;
      h.crouch = 0.28;
      h.lean = 0.2;
      const swingBeat = Math.sin((t - 6.3) * 14);
      h.bladeAngle = -0.3 + swingBeat * 1.45;
      h.armAngle = h.bladeAngle * 0.7;
    } else if (t < 10.35) {
      // Sprint right toward relay pylon
      const p = (t - 9.0) / 1.35;
      h.x = lerp(365, 1110, easeInOutQuart(p));
      h.y = GROUND_Y;
      h.bladeDrawn = true;
      h.lean = 0.48;
      h.crouch = 0.18;
      h.runCycle = p * 18;
      h.bladeAngle = 2.6; // trailing blade back
      h.armAngle = 2.2;
    } else if (t < 11.2) {
      // Wall-kick vault up pylon
      const p = (t - 10.35) / 0.85;
      h.x = lerp(1110, 1145, Math.sin(p * Math.PI * 0.5));
      h.y = lerp(GROUND_Y, 315, easeOutCubic(p));
      h.facing = -1;
      h.bladeDrawn = true;
      h.crouch = 0.35;
      h.bladeAngle = -2.2;
    } else if (t < 12.1) {
      // Aerial diagonal dash-slash across Drone 3!
      const p = (t - 11.2) / 0.9;
      h.x = lerp(1145, 540, easeOutCubic(p));
      h.y = lerp(315, 225, Math.sin(p * Math.PI) * 0.5 + p * 0.3);
      h.facing = -1;
      h.bladeDrawn = true;
      h.lean = -0.45;
      h.bladeAngle = p > 0.5 ? -2.9 : -1.2;
      h.armAngle = h.bladeAngle;
      h.airSpin = p < 0.4 ? -0.35 : 0.25;
    } else if (t < 13.0) {
      // Land cleanly and turn back right
      const p = (t - 12.1) / 0.9;
      h.x = lerp(540, 480, easeOutCubic(p));
      h.y = lerp(285, GROUND_Y, p * p);
      h.facing = p > 0.65 ? 1 : -1;
      h.bladeDrawn = true;
      h.crouch = p > 0.85 ? 0.5 : 0.2;
      h.bladeAngle = h.facing === 1 ? -0.35 : -2.75;
    } else if (t < 15.5) {
      // Act III: Ready stance as Enforcers drop in
      h.x = lerp(480, 520, smoothstep((t - 13.0) / 1.2));
      h.y = GROUND_Y;
      h.facing = 1;
      h.bladeDrawn = true;
      h.crouch = 0.26;
      h.bladeAngle = -0.42;
      h.armAngle = -0.25;
    } else if (t < 16.9) {
      // Locked parry clash vs Enforcer 1!
      const p = clamp((t - 15.5) / 0.25, 0, 1);
      h.x = lerp(520, 605, p);
      h.y = GROUND_Y;
      h.bladeDrawn = true;
      h.crouch = 0.44;
      h.lean = 0.32;
      h.bladeAngle = -0.78 + Math.sin(t * 60) * 0.04;
      h.armAngle = -0.55;
    } else if (t < 17.9) {
      // Backflip over E1 + downward finisher slash
      const p = (t - 16.9) / 1.0;
      h.x = lerp(605, 430, smoothstep(p));
      h.y = GROUND_Y - Math.sin(p * Math.PI) * 155;
      h.facing = 1;
      h.bladeDrawn = true;
      h.airSpin = -p * Math.PI * 2;
      h.bladeAngle = p > 0.55 ? 0.7 : -0.9;
    } else if (t < 18.55) {
      // Prepare slide
      h.x = lerp(430, 470, smoothstep((t - 17.9) / 0.65));
      h.y = GROUND_Y;
      h.bladeDrawn = true;
      h.crouch = 0.4;
      h.bladeAngle = 2.6;
    } else if (t < 19.65) {
      // Low sparks-flying cyber slide under E2 plasma barrage!
      const p = (t - 18.55) / 1.1;
      h.x = lerp(470, 845, easeOutCubic(p));
      h.y = GROUND_Y + 14;
      h.sliding = true;
      h.bladeDrawn = true;
      h.crouch = 0.92;
      h.lean = -0.85;
      h.bladeAngle = 2.85;
    } else if (t < 22.0) {
      // Pop up and cross-slash E2
      const p = clamp((t - 19.65) / 0.7, 0, 1);
      h.x = lerp(845, 815, p);
      h.y = GROUND_Y;
      h.bladeDrawn = true;
      h.crouch = 0.22;
      h.lean = 0.25;
      if (t < 20.1) h.bladeAngle = lerp(-1.8, 0.9, smoothstep((t - 19.75) / 0.35));
      else if (t < 20.5) h.bladeAngle = lerp(0.9, -1.6, smoothstep((t - 20.1) / 0.35));
      else h.bladeAngle = -0.35;
    } else if (t < 23.6) {
      // Act IV: Backstep bracing as Warden Mech rises
      const p = smoothstep((t - 22.0) / 1.0);
      h.x = lerp(815, 290, p);
      h.y = GROUND_Y;
      h.facing = 1;
      h.bladeDrawn = true;
      h.runCycle = p < 0.95 ? p * 12 : 0;
      h.crouch = 0.35;
      h.bladeAngle = -0.45;
    } else if (t < 25.3) {
      // Sprint + leap slicing incoming missiles!
      const p = (t - 23.6) / 1.7;
      h.x = lerp(290, 560, smoothstep(p));
      h.y = GROUND_Y - Math.sin(clamp((t - 24.0) / 1.1, 0, 1) * Math.PI) * 145;
      h.bladeDrawn = true;
      h.lean = 0.4;
      h.bladeAngle = Math.sin(t * 18) * 1.3;
    } else if (t < 26.35) {
      // Brace against railgun charge
      h.x = lerp(560, 420, smoothstep((t - 25.3) / 0.8));
      h.y = GROUND_Y;
      h.bladeDrawn = true;
      h.crouch = 0.55;
      h.lean = -0.15;
      h.bladeAngle = -0.7;
    } else if (t < 27.3) {
      // Aerial dodge above crimson railgun beam!
      const p = (t - 26.35) / 0.95;
      h.x = lerp(420, 240, smoothstep(p));
      h.y = GROUND_Y - Math.sin(p * Math.PI) * 185;
      h.bladeDrawn = true;
      h.crouch = 0.4;
      h.bladeAngle = 2.4;
    } else if (t < 28.02) {
      // Coiled Iaido Overdrive crouch on left!
      h.x = 240;
      h.y = GROUND_Y;
      h.facing = 1;
      h.bladeDrawn = true;
      h.crouch = 0.78;
      h.lean = 0.55;
      h.bladeAngle = 2.95;
      h.bladeGlow = 2.2;
    } else if (t < 30.5) {
      // Instant dash-cut to far right behind the Mech!
      const p = clamp((t - 28.02) / 0.14, 0, 1);
      h.x = lerp(240, 1140, easeOutCubic(p));
      h.y = GROUND_Y;
      h.facing = -1; // facing left back toward exploding Mech
      h.bladeDrawn = true;
      h.crouch = lerp(0.75, 0.22, smoothstep((t - 28.7) / 0.8));
      h.lean = -0.35;
      h.bladeAngle = -2.85;
      h.bladeGlow = 1.6;
    } else {
      // Act V: Aftermath — flick blade & sheathe
      h.x = 1110;
      h.y = GROUND_Y;
      h.facing = -1;
      h.crouch = 0.08;
      h.lean = 0.02;
      if (t < 31.8) {
        h.bladeDrawn = true;
        h.bladeAngle = lerp(-2.85, -3.5, smoothstep((t - 30.7) / 0.5));
      } else if (t < 32.3) {
        h.bladeDrawn = true;
        h.sheathing = true;
        h.bladeAngle = lerp(-3.5, -1.9, smoothstep((t - 31.8) / 0.45));
      } else {
        h.bladeDrawn = false;
      }
    }
    return h;
  }

  // ===========================================================================
  // DETERMINISTIC AUDIO & FX CUE TIMELINE
  // ===========================================================================
  const CUES = [
    { t: 0.25, fn: () => { audio.playThunder(); state.lightningFlash = 0.9; } },
    { t: 4.35, fn: () => {
      audio.playLanding(1.1);
      spawnShockwave(320, GROUND_Y + 4, 150, "#00f0ff", 0.45, 5);
      spawnSparks(320, GROUND_Y + 2, 26, "#8de8ff", 90, 340, -Math.PI * 0.5, Math.PI * 0.9);
      state.cam.shake = 12;
    }},
    { t: 4.92, fn: () => {
      audio.playUnsheathe();
      spawnShockwave(335, GROUND_Y - 38, 70, "#00f0ff", 0.3, 3);
      spawnSparks(335, GROUND_Y - 38, 16, "#ffffff", 80, 260);
    }},
    // Act II: 4 plasma shots + bullet-time deflections
    { t: 6.15, fn: () => {
      audio.playLaserShot(1.0);
      projectiles.push({ x: 860, y: 310, vx: -920, vy: 390, color: "#ff2a85", deflected: false, target: 0 });
    }},
    { t: 6.38, fn: () => { audio.playSlowMo(true); } },
    { t: 6.55, fn: () => {
      audio.playLaserShot(1.12);
      projectiles.push({ x: 990, y: 245, vx: -960, vy: 430, color: "#ff2a85", deflected: false, target: 1 });
    }},
    { t: 6.95, fn: () => {
      audio.playLaserShot(0.95);
      projectiles.push({ x: 860, y: 310, vx: -880, vy: 365, color: "#ff2a85", deflected: false, target: 0 });
    }},
    { t: 7.35, fn: () => {
      audio.playLaserShot(1.18);
      projectiles.push({ x: 990, y: 245, vx: -950, vy: 420, color: "#ff2a85", deflected: false, target: 1 });
    }},
    { t: 8.65, fn: () => { audio.playSlowMo(false); } },
    { t: 8.85, fn: () => {
      audio.playExplosion(0.95);
      spawnExplosion(860, 310, 0.95, "#ff2a85");
    }},
    { t: 9.25, fn: () => {
      audio.playExplosion(0.95);
      spawnExplosion(990, 245, 0.95, "#ff2a85");
    }},
    { t: 9.45, fn: () => audio.playFootstep() },
    { t: 9.75, fn: () => audio.playFootstep() },
    { t: 10.05, fn: () => audio.playFootstep() },
    { t: 10.42, fn: () => {
      audio.playLanding(0.8);
      spawnShockwave(1140, 350, 95, "#00f0ff", 0.35, 3);
      spawnSparks(1140, 350, 18, "#00f0ff", 120, 360, Math.PI, Math.PI);
    }},
    { t: 11.55, fn: () => {
      audio.playSlash(true);
      spawnSlash(810, 235, 130, -2.8, -0.4, "#00f0ff", 22, 0.32);
      state.hitStop = 0.08;
      state.impactFlash = 0.35;
      spawnSparks(800, 230, 34, "#ffffff", 200, 620);
    }},
    { t: 12.25, fn: () => {
      audio.playExplosion(1.0);
      spawnExplosion(780, 245, 1.0, "#00f0ff");
    }},
    { t: 13.0, fn: () => {
      audio.playLanding(0.7);
      spawnSparks(480, GROUND_Y + 2, 14, "#8de8ff", 70, 240, -Math.PI * 0.5, Math.PI * 0.8);
    }},
    // Act III: Enforcers drop & parry clash
    { t: 14.32, fn: () => {
      audio.playLanding(1.2);
      spawnShockwave(735, GROUND_Y + 4, 130, "#ff2a85", 0.4, 4);
      state.cam.shake = 10;
    }},
    { t: 14.62, fn: () => {
      audio.playLanding(1.2);
      spawnShockwave(955, GROUND_Y + 4, 130, "#ff2a85", 0.4, 4);
      state.cam.shake = 10;
    }},
    { t: 15.72, fn: () => {
      audio.playParryClash();
      spawnShockwave(645, GROUND_Y - 52, 130, "#ffffff", 0.38, 5);
      spawnSparks(645, GROUND_Y - 52, 42, "#ffd166", 200, 680);
      state.cam.shake = 11;
    }},
    { t: 17.42, fn: () => {
      audio.playSlash(true);
      spawnSlash(655, GROUND_Y - 60, 115, -1.9, 0.7, "#00f0ff", 18, 0.28);
      state.hitStop = 0.075;
      spawnSparks(675, GROUND_Y - 55, 32, "#00f0ff", 180, 560);
    }},
    { t: 17.85, fn: () => {
      audio.playExplosion(0.85);
      spawnExplosion(685, GROUND_Y - 45, 0.85, "#ff2a85");
    }},
    { t: 18.6, fn: () => {
      audio.playLaserShot(0.82);
      projectiles.push({ x: 920, y: GROUND_Y - 72, vx: -860, vy: 0, color: "#ff2a85", deflected: false, target: -1 });
    }},
    { t: 18.95, fn: () => {
      audio.playLaserShot(0.86);
      projectiles.push({ x: 920, y: GROUND_Y - 78, vx: -860, vy: 15, color: "#ff2a85", deflected: false, target: -1 });
    }},
    { t: 19.78, fn: () => {
      audio.playSlash(false);
      spawnSlash(895, GROUND_Y - 58, 105, -2.2, 0.5, "#00f0ff", 15, 0.24);
      spawnSparks(920, GROUND_Y - 58, 22, "#ffffff", 160, 480);
    }},
    { t: 20.18, fn: () => {
      audio.playSlash(true);
      spawnSlash(910, GROUND_Y - 52, 112, 1.1, -1.5, "#ff2a85", 16, 0.28);
      state.hitStop = 0.07;
      spawnSparks(925, GROUND_Y - 54, 28, "#00f0ff", 180, 550);
    }},
    { t: 20.65, fn: () => {
      audio.playExplosion(1.05);
      spawnExplosion(955, GROUND_Y - 50, 1.05, "#ff2a85");
    }},
    // Act IV: Warden Mech Boss
    { t: 22.3, fn: () => {
      audio.playThunder();
      state.cam.shake = 13;
    }},
    { t: 23.25, fn: () => {
      audio.playMissileLaunch();
      for (let i = 0; i < 4; i++) {
        projectiles.push({
          type: "missile",
          x: 990 + (i % 2) * 35,
          y: 260 + i * 24,
          vx: -460 - i * 45,
          vy: (i - 1.5) * 85,
          color: "#ffb800",
          deflected: false,
          sliced: false
        });
      }
    }},
    { t: 24.45, fn: () => {
      audio.playSlash(false);
      spawnSlash(445, 420, 95, -1.8, 0.8, "#00f0ff", 15, 0.22);
      spawnSparks(460, 415, 24, "#ffb800", 160, 480);
    }},
    { t: 24.85, fn: () => {
      audio.playSlash(true);
      spawnSlash(535, 405, 100, 1.2, -1.4, "#00f0ff", 16, 0.25);
      audio.playExplosion(0.7);
      spawnExplosion(550, 405, 0.65, "#ffb800");
    }},
    { t: 25.32, fn: () => {
      audio.playRailgunCharge();
    }},
    { t: 26.38, fn: () => {
      audio.playRailgunBeam();
      state.cam.shake = 18;
      state.impactFlash = 0.3;
    }},
    { t: 27.32, fn: () => {
      audio.playSlowMo(true);
    }},
    { t: 28.02, fn: () => {
      // OVERDRIVE IAIDO CUT — Noir silhouette impact frame!
      audio.playOverdriveCut();
      state.noirHold = 0.62;
      state.impactFlash = 0.75;
      state.cam.shake = 22;
      spawnSlash(690, 445, 520, -0.14, 0.14, "#00f0ff", 28, 0.55);
      spawnSparks(1010, 395, 65, "#00f0ff", 240, 880);
    }},
    { t: 28.82, fn: () => {
      audio.playExplosion(1.55);
      spawnExplosion(1025, 385, 1.55, "#ff2a85");
    }},
    { t: 29.25, fn: () => {
      audio.playExplosion(1.25);
      spawnExplosion(965, 445, 1.2, "#ffb800");
    }},
    { t: 29.65, fn: () => {
      audio.playExplosion(1.1);
      spawnExplosion(1080, 325, 1.1, "#00f0ff");
    }},
    // Act V: Sheathe & Thunder
    { t: 31.1, fn: () => {
      audio.playSlash(false);
      spawnSparks(1065, GROUND_Y - 40, 14, "#00f0ff", 80, 260, Math.PI * 0.75, 0.8);
    }},
    { t: 32.02, fn: () => {
      audio.playSheathe();
      spawnShockwave(1095, GROUND_Y - 42, 46, "#ffffff", 0.25, 2.5);
    }},
    { t: 33.1, fn: () => {
      audio.playThunder();
      state.lightningFlash = 0.55;
    }}
  ];

  function triggerCuesBetween(prevT, currT) {
    if (currT <= prevT) return;
    for (let i = 0; i < CUES.length; i++) {
      const c = CUES[i];
      if (c.t > prevT && c.t <= currT) {
        c.fn();
      }
    }
  }

  // ===========================================================================
  // TIME DILATION & CAMERA CHOREOGRAPHY
  // ===========================================================================
  function getAutoTimeScale(t) {
    if (state.manualSlowMo) return 0.35;
    if (t >= 6.38 && t <= 8.65) return 0.26; // Bullet deflection bullet-time
    if (t >= 27.32 && t <= 28.00) return 0.28; // Iaido coil slow-mo
    return 1.0;
  }

  function evaluateCamera(t, hero) {
    let targetX = VIRTUAL_W * 0.5;
    let targetY = VIRTUAL_H * 0.5;
    let targetZoom = 1.0;

    if (t < 2.6) {
      // Pan down from skyscrapers toward Kai on spire
      const p = smoothstep(t / 2.6);
      targetX = lerp(420, 340, p);
      targetY = lerp(220, 325, p);
      targetZoom = lerp(1.18, 1.12, p);
    } else if (t < 6.0) {
      targetX = lerp(340, 560, smoothstep((t - 2.6) / 2.5));
      targetY = lerp(325, 405, smoothstep((t - 2.6) / 2.5));
      targetZoom = 1.08;
    } else if (t < 9.0) {
      // Wide frame showing Kai deflecting bolts back to drones
      targetX = 635;
      targetY = 385;
      targetZoom = 1.04;
    } else if (t < 13.0) {
      // Track Kai's pylon vault & aerial slice
      targetX = clamp(hero.x * 0.55 + 290, 480, 780);
      targetY = clamp(hero.y * 0.45 + 170, 280, 410);
      targetZoom = 1.12;
    } else if (t >= 15.5 && t < 17.0) {
      // Tight zoom on blade-vs-lance parry clash!
      targetX = 635;
      targetY = GROUND_Y - 58;
      targetZoom = 1.48;
    } else if (t < 22.0) {
      targetX = clamp(hero.x * 0.45 + 370, 540, 720);
      targetY = 395;
      targetZoom = 1.08;
    } else if (t < 27.3) {
      // Boss confrontation wide framing
      targetX = 665;
      targetY = 370;
      targetZoom = 0.98;
    } else if (t < 28.02) {
      // Tight focus on coiled Kai
      targetX = 360;
      targetY = GROUND_Y - 65;
      targetZoom = 1.38;
    } else if (t < 30.5) {
      // Wide impact shot on exploding Mech
      targetX = 690;
      targetY = 375;
      targetZoom = 1.02;
    } else {
      // Act V: Pull back to atmospheric city horizon
      const p = smoothstep((t - 30.5) / 3.5);
      targetX = lerp(740, VIRTUAL_W * 0.5, p);
      targetY = lerp(395, VIRTUAL_H * 0.5 - 15, p);
      targetZoom = lerp(1.06, 0.95, p);
    }

    return { targetX, targetY, targetZoom };
  }

  // ===========================================================================
  // DRAWING HELPERS (CHARACTERS, WEAPONS, MECHS, FX)
  // ===========================================================================
  function drawArticulatedHero(hero, noirMode) {
    ctx.save();
    ctx.translate(hero.x, hero.y);

    // Subtle puddle reflection under hero when near ground
    if (!noirMode && hero.y > GROUND_Y - 65) {
      ctx.save();
      ctx.scale(1, -0.35);
      ctx.globalAlpha = 0.18;
      ctx.fillStyle = "#00f0ff";
      ctx.beginPath();
      ctx.ellipse(0, 0, 20, 48, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.rotate(hero.airSpin);
    ctx.scale(hero.facing, 1);

    const crouchY = hero.crouch * 26;
    const bodyColor = noirMode ? "#000000" : "#0b1220";
    const trimColor = noirMode ? "#00f0ff" : "#00f0ff";
    const hipY = -44 + crouchY;
    const shoulderX = hero.lean * 24;
    const shoulderY = hipY - 34 + crouchY * 0.25;

    // Legs (two articulated segments each)
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    const stride = Math.sin(hero.runCycle);
    const knee1X = hero.sliding ? 26 : 12 + stride * 18 + hero.crouch * 14;
    const knee1Y = hero.sliding ? -6 : -22 + crouchY * 0.6;
    const foot1X = hero.sliding ? 48 : 16 + stride * 24;
    const foot1Y = hero.sliding ? -4 : 0;

    const knee2X = hero.sliding ? -12 : -12 - stride * 18 - hero.crouch * 10;
    const knee2Y = hero.sliding ? -12 : -22 + crouchY * 0.6;
    const foot2X = hero.sliding ? -22 : -18 - stride * 24;
    const foot2Y = hero.sliding ? -2 : 0;

    // Back leg
    ctx.strokeStyle = noirMode ? "#000" : "#080d18";
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(0, hipY);
    ctx.lineTo(knee2X, knee2Y);
    ctx.lineTo(foot2X, foot2Y);
    ctx.stroke();

    // Front leg
    ctx.strokeStyle = bodyColor;
    ctx.lineWidth = 9.5;
    ctx.beginPath();
    ctx.moveTo(0, hipY);
    ctx.lineTo(knee1X, knee1Y);
    ctx.lineTo(foot1X, foot1Y);
    ctx.stroke();

    // Cyber knee trim
    ctx.fillStyle = trimColor;
    ctx.fillRect(knee1X - 2, knee1Y - 2, 4, 4);

    // Torso
    ctx.strokeStyle = bodyColor;
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(0, hipY);
    ctx.lineTo(shoulderX, shoulderY);
    ctx.stroke();

    // Tactical chest neon strip
    ctx.strokeStyle = trimColor;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(shoulderX * 0.2 + 3, hipY - 6);
    ctx.lineTo(shoulderX + 4, shoulderY + 3);
    ctx.stroke();

    // Head + Glowing Cyber Visor
    const headX = shoulderX + hero.lean * 6 + 2;
    const headY = shoulderY - 14;
    ctx.fillStyle = bodyColor;
    ctx.beginPath();
    ctx.arc(headX, headY, 9.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.shadowColor = "#00f0ff";
    ctx.shadowBlur = 14;
    ctx.fillStyle = "#00f0ff";
    ctx.fillRect(headX + 1, headY - 3, 9.5, 3.6);
    ctx.restore();

    // Scabbard on hip
    ctx.strokeStyle = "#1d2b44";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-18, hipY - 6);
    ctx.lineTo(12, hipY + 10);
    ctx.stroke();

    // Arm + Katana
    const handX = shoulderX + Math.cos(hero.armAngle) * 22;
    const handY = shoulderY + Math.sin(hero.armAngle) * 22;

    ctx.strokeStyle = bodyColor;
    ctx.lineWidth = 7.5;
    ctx.beginPath();
    ctx.moveTo(shoulderX, shoulderY);
    ctx.lineTo(handX, handY);
    ctx.stroke();

    if (hero.bladeDrawn) {
      const localBladeAngle = hero.facing === -1 ? Math.PI - hero.bladeAngle : hero.bladeAngle;
      const bladeLen = 78;
      const tipX = handX + Math.cos(localBladeAngle) * bladeLen;
      const tipY = handY + Math.sin(localBladeAngle) * bladeLen;

      ctx.save();
      ctx.shadowColor = "#00f0ff";
      ctx.shadowBlur = 18 * hero.bladeGlow;
      ctx.strokeStyle = "#00f0ff";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(handX, handY);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();

      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      ctx.moveTo(handX, handY);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  function drawScarf(noirMode) {
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (let i = 0; i < scarfNodes.length - 1; i++) {
      const a = scarfNodes[i];
      const b = scarfNodes[i + 1];
      const t = 1 - i / scarfNodes.length;
      ctx.strokeStyle = noirMode
        ? i < 3 ? "#00f0ff" : "#001d29"
        : `rgba(0, ${Math.floor(195 + t * 45)}, 255, ${0.42 + t * 0.52})`;
      ctx.lineWidth = 2 + t * 6.5;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawStrikeDrone(x, y, hoverPhase, locked, alive, splitProgress = 0) {
    if (!alive && splitProgress >= 1) return;
    ctx.save();
    ctx.translate(x, y + Math.sin(hoverPhase) * 6);

    if (splitProgress > 0) {
      // Bisected halves drifting apart
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(side * splitProgress * 32, splitProgress * 55);
        ctx.rotate(side * splitProgress * 0.9);
        ctx.globalAlpha = 1 - splitProgress;
        ctx.fillStyle = "#162033";
        ctx.strokeStyle = "#ff2a85";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, -14);
        ctx.lineTo(side * 24, 0);
        ctx.lineTo(side * 12, 14);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
      return;
    }

    // Thruster glow
    ctx.fillStyle = "rgba(0, 240, 255, 0.35)";
    ctx.beginPath();
    ctx.ellipse(0, 16, 12, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Armored chassis
    ctx.fillStyle = "#141d2e";
    ctx.strokeStyle = "#486080";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-26, -4);
    ctx.lineTo(-12, -16);
    ctx.lineTo(14, -16);
    ctx.lineTo(26, -2);
    ctx.lineTo(16, 12);
    ctx.lineTo(-16, 12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Crimson optic sensor
    ctx.save();
    ctx.shadowColor = "#ff2a85";
    ctx.shadowBlur = 14;
    ctx.fillStyle = "#ff2a85";
    ctx.beginPath();
    ctx.arc(-8, -1, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (locked) {
      ctx.strokeStyle = "rgba(255, 42, 133, 0.48)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(-8, -1, 15 + Math.sin(hoverPhase * 3) * 3, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawCyberEnforcer(x, y, lean, hasLance, alive, t) {
    if (!alive) return;
    ctx.save();
    ctx.translate(x, y);

    // Heavy armored legs & torso
    ctx.fillStyle = "#161c2b";
    ctx.strokeStyle = "#3a4b68";
    ctx.lineWidth = 2;

    // Legs
    ctx.fillRect(-18, -48, 12, 48);
    ctx.fillRect(6, -48, 12, 48);

    // Torso
    ctx.save();
    ctx.rotate(lean);
    ctx.beginPath();
    ctx.roundRect(-24, -104, 48, 60, 8);
    ctx.fill();
    ctx.stroke();

    // Shoulder pauldrons
    ctx.fillStyle = "#212b40";
    ctx.fillRect(-30, -104, 16, 22);
    ctx.fillRect(14, -104, 16, 22);

    // Visor
    ctx.save();
    ctx.shadowColor = "#ff2a85";
    ctx.shadowBlur = 12;
    ctx.fillStyle = "#ff2a85";
    ctx.fillRect(-15, -118, 22, 5);
    ctx.restore();

    // Head dome
    ctx.strokeStyle = "#3a4b68";
    ctx.beginPath();
    ctx.arc(0, -114, 12, Math.PI, 0);
    ctx.stroke();

    if (hasLance) {
      // Shock-lance extended left toward Kai
      ctx.save();
      ctx.shadowColor = "#ff2a85";
      ctx.shadowBlur = 16;
      ctx.strokeStyle = "#ff2a85";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(-16, -78);
      ctx.lineTo(-96, -54 + Math.sin(t * 24) * 1.5);
      ctx.stroke();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.restore();
    } else {
      // Arm cannon
      ctx.fillStyle = "#2c3750";
      ctx.fillRect(-48, -82, 34, 15);
      ctx.fillStyle = "#ff2a85";
      ctx.fillRect(-52, -79, 6, 9);
    }

    ctx.restore();
    ctx.restore();
  }

  function drawWardenMech(t, noirMode) {
    if (t < 21.8 || t > 29.8) return;
    const rise = smoothstep((t - 21.8) / 1.4);
    const baseY = lerp(740, GROUND_Y + 4, rise);
    const baseX = 1030;
    const split = t >= 28.75 ? clamp((t - 28.75) / 0.9, 0, 1) : 0;

    ctx.save();
    ctx.translate(baseX, baseY);

    const drawMechBody = (isTopHalf) => {
      ctx.save();
      if (split > 0) {
        ctx.translate(isTopHalf ? split * 45 : -split * 20, isTopHalf ? -split * 40 : split * 25);
        ctx.rotate(isTopHalf ? split * 0.28 : -split * 0.08);
        ctx.globalAlpha = 1 - split * 0.85;
      }

      const hull = noirMode ? "#000000" : "#111827";
      const rim = noirMode ? "#00f0ff" : "#3b4c6b";

      // Legs
      if (!isTopHalf || split === 0) {
        ctx.fillStyle = hull;
        ctx.strokeStyle = rim;
        ctx.lineWidth = 3;
        ctx.fillRect(-75, -130, 38, 130);
        ctx.strokeRect(-75, -130, 38, 130);
        ctx.fillRect(30, -130, 38, 130);
        ctx.strokeRect(30, -130, 38, 130);
      }

      // Massive Upper Chassis
      if (isTopHalf || split === 0) {
        ctx.fillStyle = hull;
        ctx.strokeStyle = rim;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-98, -135);
        ctx.lineTo(-115, -245);
        ctx.lineTo(-65, -295);
        ctx.lineTo(65, -295);
        ctx.lineTo(115, -245);
        ctx.lineTo(95, -135);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Twin Missile Pods
        ctx.fillStyle = noirMode ? "#00141f" : "#1d273b";
        ctx.fillRect(-132, -285, 36, 52);
        ctx.fillRect(96, -285, 36, 52);

        // Glowing Railgun Core
        const charging = t >= 25.3 && t < 26.4;
        const chargeR = charging ? 18 + ((t - 25.3) / 1.1) * 26 : 18;
        ctx.save();
        ctx.shadowColor = noirMode ? "#00f0ff" : "#ff2a85";
        ctx.shadowBlur = charging ? 38 : 20;
        ctx.fillStyle = noirMode ? "#00f0ff" : "#ff2a85";
        ctx.beginPath();
        ctx.arc(-18, -195, chargeR, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(-18, -195, chargeR * 0.45, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Crimson optic slit
        ctx.fillStyle = noirMode ? "#00f0ff" : "#ff2a85";
        ctx.fillRect(-52, -262, 54, 9);
      }
      ctx.restore();
    };

    if (split > 0) {
      drawMechBody(false);
      drawMechBody(true);
    } else {
      drawMechBody(true);
    }

    // Railgun charge pull-in rays
    if (t >= 25.3 && t < 26.38) {
      const p = (t - 25.3) / 1.08;
      ctx.strokeStyle = `rgba(255, 42, 133, ${0.4 + p * 0.5})`;
      ctx.lineWidth = 2;
      for (let i = 0; i < 8; i++) {
        const a = t * 6 + (i * Math.PI) / 4;
        const dist = (1 - p) * 140 + 22;
        ctx.beginPath();
        ctx.moveTo(-18 + Math.cos(a) * dist, -195 + Math.sin(a) * dist);
        ctx.lineTo(-18 + Math.cos(a) * (dist * 0.35), -195 + Math.sin(a) * (dist * 0.35));
        ctx.stroke();
      }
    }

    // Screen-wide Crimson Railgun Beam! (26.38s - 27.25s)
    if (t >= 26.38 && t <= 27.25) {
      const beamAlpha = 1 - smoothstep((t - 27.0) / 0.25);
      const beamH = 44 + Math.sin(t * 70) * 8;
      ctx.save();
      ctx.globalAlpha = beamAlpha;
      ctx.shadowColor = "#ff2a85";
      ctx.shadowBlur = 35;
      ctx.fillStyle = "#ff2a85";
      ctx.fillRect(-1300, -195 - beamH * 0.5, 1300, beamH);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(-1300, -195 - beamH * 0.22, 1300, beamH * 0.44);
      ctx.restore();
    }

    ctx.restore();
  }

  // ===========================================================================
  // ENVIRONMENT RENDERING (SKYLINE, BILLBOARDS, ROOFTOP, RAIN)
  // ===========================================================================
  function drawEnvironment(t, noirMode, camX) {
    if (noirMode) {
      ctx.fillStyle = "#02050a";
      ctx.fillRect(0, 0, VIRTUAL_W, VIRTUAL_H);
    } else {
      // Stormy cyber night sky
      const sky = ctx.createLinearGradient(0, 0, 0, VIRTUAL_H);
      sky.addColorStop(0, "#050914");
      sky.addColorStop(0.55, "#0b1428");
      sky.addColorStop(1, "#131c33");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, VIRTUAL_W, VIRTUAL_H);

      // Lightning illumination
      if (state.lightningFlash > 0.01) {
        ctx.fillStyle = `rgba(170, 230, 255, ${state.lightningFlash * 0.28})`;
        ctx.fillRect(0, 0, VIRTUAL_W, VIRTUAL_H);
      }

      // Sweeping searchlight beams
      for (let i = 0; i < 2; i++) {
        const bx = 280 + i * 680;
        const ang = -Math.PI * 0.5 + Math.sin(t * (0.7 + i * 0.3) + i * 2) * 0.35;
        ctx.save();
        ctx.translate(bx, GROUND_Y);
        ctx.rotate(ang);
        const beamGrad = ctx.createLinearGradient(0, 0, 620, 0);
        beamGrad.addColorStop(0, i === 0 ? "rgba(0, 240, 255, 0.14)" : "rgba(255, 42, 133, 0.12)");
        beamGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
        ctx.fillStyle = beamGrad;
        ctx.beginPath();
        ctx.moveTo(0, -12);
        ctx.lineTo(650, -95);
        ctx.lineTo(650, 95);
        ctx.lineTo(0, 12);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      // Parallax City Buildings
      for (let layer = 0; layer < 3; layer++) {
        const parallax = (camX - VIRTUAL_W * 0.5) * (0.28 - layer * 0.08);
        const baseAlpha = 0.45 + layer * 0.18;
        for (let i = 0; i < buildings.length; i++) {
          const b = buildings[i];
          if (b.layer !== layer) continue;
          const bx = b.x - parallax;
          const by = GROUND_Y - b.h;
          ctx.fillStyle = layer === 0 ? "#060b16" : layer === 1 ? "#091020" : "#0d162b";
          ctx.fillRect(bx, by, b.w, b.h + 120);

          // Neon roof trim
          ctx.fillStyle = b.neonColor;
          ctx.globalAlpha = baseAlpha * 0.65;
          ctx.fillRect(bx, by, b.w, 2.5);

          // Windows
          for (let w = 0; w < b.windows.length; w++) {
            const win = b.windows[w];
            ctx.fillStyle = win.color;
            ctx.fillRect(bx + win.rx, by + win.ry, 6, 8);
          }

          // Vertical holo sign
          if (b.hasSign && layer >= 1) {
            ctx.fillStyle = b.neonColor;
            ctx.globalAlpha = 0.22;
            ctx.fillRect(bx + b.w - 14, by + 28, 8, 52);
          }
          ctx.globalAlpha = 1;
        }
      }
    }

    // Left Spire Antenna (where Kai starts)
    ctx.fillStyle = noirMode ? "#000" : "#101829";
    ctx.strokeStyle = noirMode ? "#00f0ff" : "#283956";
    ctx.lineWidth = 2;
    ctx.fillRect(148, 268, 84, GROUND_Y - 268);
    ctx.strokeRect(148, 268, 84, GROUND_Y - 268);
    // Spire beacon
    ctx.fillStyle = "#ff2a85";
    ctx.fillRect(187, 228, 4, 40);

    // Right Relay Pylon (used for wall-kick in Act II)
    ctx.fillStyle = noirMode ? "#000" : "#111b2f";
    ctx.fillRect(1148, 270, 56, GROUND_Y - 270);
    ctx.strokeRect(1148, 270, 56, GROUND_Y - 270);
    ctx.fillStyle = "#00f0ff";
    ctx.fillRect(1152, 290, 5, 110);

    // Rooftop Deck + Wet Reflective Surface
    ctx.fillStyle = noirMode ? "#000000" : "#0b111e";
    ctx.fillRect(-300, GROUND_Y, VIRTUAL_W + 600, 300);

    ctx.strokeStyle = "#00f0ff";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-300, GROUND_Y);
    ctx.lineTo(VIRTUAL_W + 300, GROUND_Y);
    ctx.stroke();

    if (!noirMode) {
      // Wet puddle neon reflections
      const refl = ctx.createLinearGradient(0, GROUND_Y, 0, VIRTUAL_H);
      refl.addColorStop(0, "rgba(0, 240, 255, 0.14)");
      refl.addColorStop(0.5, "rgba(255, 42, 133, 0.08)");
      refl.addColorStop(1, "rgba(4, 7, 14, 0.95)");
      ctx.fillStyle = refl;
      ctx.fillRect(-300, GROUND_Y + 2, VIRTUAL_W + 600, 170);
    }
  }

  function drawRain(dt, timeScale) {
    ctx.save();
    ctx.strokeStyle = "rgba(175, 225, 255, 0.35)";
    ctx.lineWidth = 1.2;
    const step = dt * timeScale;
    for (let i = 0; i < rainDrops.length; i++) {
      const r = rainDrops[i];
      r.x -= r.speed * 0.24 * step;
      r.y += r.speed * step;
      if (r.y > GROUND_Y + 8) {
        r.y = rand(-80, -10);
        r.x = rand(-80, VIRTUAL_W + 260);
      }
      ctx.globalAlpha = r.alpha;
      ctx.beginPath();
      ctx.moveTo(r.x, r.y);
      ctx.lineTo(r.x - r.len * 0.24, r.y + r.len);
      ctx.stroke();
    }
    ctx.restore();
  }

  // ===========================================================================
  // UPDATE & RENDER LOOP
  // ===========================================================================
  function updateProjectiles(dtReal, timeScale, hero) {
    const dt = dtReal * timeScale;
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const p = projectiles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (p.type === "missile" && Math.random() < 0.7) {
        spawnSmoke(p.x + 12, p.y, 1, "rgba(200,210,225,0.28)");
      }

      // Check Kai's bullet-time deflection in Act II!
      if (!p.deflected && p.type !== "missile" && state.time >= 6.2 && state.time <= 8.8 && p.x <= hero.x + 48) {
        p.deflected = true;
        p.color = "#00f0ff";
        const tx = p.target === 0 ? 860 : 990;
        const ty = p.target === 0 ? 310 : 245;
        const ang = Math.atan2(ty - p.y, tx - p.x);
        const speed = 1350;
        p.vx = Math.cos(ang) * speed;
        p.vy = Math.sin(ang) * speed;

        audio.playDeflect(p.target);
        spawnSlash(hero.x + 28, hero.y - 44, 58, -1.3, 1.1, "#00f0ff", 12, 0.22);
        spawnShockwave(hero.x + 38, hero.y - 44, 48, "#ffffff", 0.22, 3);
        spawnSparks(hero.x + 38, hero.y - 44, 18, "#00f0ff", 160, 480);
        state.cam.shake = Math.max(state.cam.shake, 6);
      }

      // Missile slicing in Act IV
      if (p.type === "missile" && !p.sliced && state.time >= 24.3 && p.x <= hero.x + 65) {
        p.sliced = true;
        spawnSparks(p.x, p.y, 16, "#ffb800", 140, 420);
        projectiles.splice(i, 1);
        continue;
      }

      if (p.x < -200 || p.x > VIRTUAL_W + 250 || p.y < -150 || p.y > VIRTUAL_H + 100) {
        projectiles.splice(i, 1);
      }
    }
  }

  function updateFX(dtReal, timeScale) {
    const dt = dtReal * timeScale;
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.type === "spark" && p.y > GROUND_Y) {
        p.y = GROUND_Y;
        p.vy *= -0.45;
        p.vx *= 0.72;
      }
    }

    for (let i = slashes.length - 1; i >= 0; i--) {
      slashes[i].life -= dt;
      if (slashes[i].life <= 0) slashes.splice(i, 1);
    }

    for (let i = shockwaves.length - 1; i >= 0; i--) {
      const s = shockwaves[i];
      s.life -= dt;
      if (s.life <= 0) {
        shockwaves.splice(i, 1);
        continue;
      }
      const p = 1 - s.life / s.maxLife;
      s.r = lerp(8, s.maxR, easeOutCubic(p));
    }

    for (let i = afterimages.length - 1; i >= 0; i--) {
      afterimages[i].life -= dtReal;
      if (afterimages[i].life <= 0) afterimages.splice(i, 1);
    }

    for (let i = debris.length - 1; i >= 0; i--) {
      const d = debris[i];
      d.life -= dt;
      if (d.life <= 0) {
        debris.splice(i, 1);
        continue;
      }
      d.vy += 980 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.rot += d.vrot * dt;
      if (d.y > GROUND_Y) {
        d.y = GROUND_Y;
        d.vy *= -0.38;
        d.vx *= 0.7;
      }
    }

    state.impactFlash = Math.max(0, state.impactFlash - dtReal * 2.4);
    state.lightningFlash = Math.max(0, state.lightningFlash - dtReal * 1.9);
    state.cam.shake = Math.max(0, state.cam.shake - dtReal * 28);
  }

  function drawFX() {
    // Afterimages
    for (let i = 0; i < afterimages.length; i++) {
      const a = afterimages[i];
      ctx.save();
      ctx.globalAlpha = (a.life / a.maxLife) * 0.34;
      ctx.fillStyle = "#00f0ff";
      ctx.beginPath();
      ctx.ellipse(a.x, a.y - 42, 14, 38, a.lean * 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Projectiles
    for (let i = 0; i < projectiles.length; i++) {
      const p = projectiles[i];
      ctx.save();
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 14;
      if (p.type === "missile") {
        ctx.fillStyle = "#e2e8f0";
        ctx.translate(p.x, p.y);
        ctx.rotate(Math.atan2(p.vy, p.vx));
        ctx.fillRect(-12, -3.5, 24, 7);
        ctx.fillStyle = "#ffb800";
        ctx.fillRect(-16, -2.5, 6, 5);
      } else {
        const ang = Math.atan2(p.vy, p.vx);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - Math.cos(ang) * 32, p.y - Math.sin(ang) * 32);
        ctx.stroke();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.restore();
    }

    // Slash Arcs
    for (let i = 0; i < slashes.length; i++) {
      const s = slashes[i];
      const alpha = clamp(s.life / s.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.shadowColor = s.color;
      ctx.shadowBlur = 22;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.thickness * alpha;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.radius, s.startA, s.endA, s.endA < s.startA);
      ctx.stroke();

      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = Math.max(2, s.thickness * 0.35 * alpha);
      ctx.stroke();
      ctx.restore();
    }

    // Shockwaves
    for (let i = 0; i < shockwaves.length; i++) {
      const w = shockwaves[i];
      const alpha = clamp(w.life / w.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = w.color;
      ctx.lineWidth = w.lineWidth * alpha;
      ctx.beginPath();
      ctx.arc(w.x, w.y, w.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Debris
    for (let i = 0; i < debris.length; i++) {
      const d = debris[i];
      ctx.save();
      ctx.translate(d.x, d.y);
      ctx.rotate(d.rot);
      ctx.fillStyle = d.color;
      ctx.fillRect(-d.w * 0.5, -d.h * 0.5, d.w, d.h);
      ctx.restore();
    }

    // Sparks & Smoke
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const alpha = clamp(p.life / p.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      if (p.type === "spark") {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.size;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.025, p.y - p.vy * 0.025);
        ctx.stroke();
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1.4 - alpha * 0.4), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawSceneOverlayHUD(t, noirMode) {
    // Subtle 2.39:1 letterbox bars
    const barH = t >= 27.3 && t <= 29.0 ? 52 : 34;
    ctx.fillStyle = "#020308";
    ctx.fillRect(0, 0, VIRTUAL_W, barH);
    ctx.fillRect(0, VIRTUAL_H - barH, VIRTUAL_W, barH);

    // Impact flash
    if (state.impactFlash > 0.01) {
      ctx.fillStyle = `rgba(215, 248, 255, ${state.impactFlash * 0.65})`;
      ctx.fillRect(0, 0, VIRTUAL_W, VIRTUAL_H);
    }

    // Overdrive razor cut line during noir hold
    if (noirMode) {
      ctx.save();
      ctx.shadowColor = "#00f0ff";
      ctx.shadowBlur = 28;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(160, GROUND_Y - 45);
      ctx.lineTo(1220, 345);
      ctx.stroke();
      ctx.restore();
    }

    // Bullet-time vignette
    if (state.timeScale < 0.65) {
      const vig = ctx.createRadialGradient(
        VIRTUAL_W * 0.5,
        VIRTUAL_H * 0.5,
        VIRTUAL_W * 0.25,
        VIRTUAL_W * 0.5,
        VIRTUAL_H * 0.5,
        VIRTUAL_W * 0.65
      );
      vig.addColorStop(0, "rgba(0,0,0,0)");
      vig.addColorStop(1, "rgba(0, 240, 255, 0.22)");
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, VIRTUAL_W, VIRTUAL_H);
    }
  }

  function renderScene(dtReal) {
    const t = state.time;
    const noirMode = state.noirHold > 0;
    const hero = evaluateHero(t);

    // Spawn afterimage trail during fast dashes
    if (state.playing && state.hitStop <= 0 && ((t >= 9.0 && t <= 12.2) || (t >= 28.0 && t <= 28.35))) {
      if (Math.random() < 0.72) {
        afterimages.push({ x: hero.x, y: hero.y, lean: hero.lean, life: 0.22, maxLife: 0.22 });
      }
    }

    // Continuous parry sparks during locked clash!
    if (state.playing && t >= 15.72 && t <= 16.82) {
      spawnSparks(642, GROUND_Y - 52, 3, Math.random() < 0.5 ? "#ffd166" : "#00f0ff", 140, 520);
    }

    // Slide floor sparks
    if (state.playing && hero.sliding && Math.random() < 0.85) {
      spawnSparks(hero.x - 10, GROUND_Y, 2, "#ffb800", 80, 260, -Math.PI * 0.85, 0.6);
    }

    // Scarf anchor
    const scarfAnchorX = hero.x + hero.facing * (hero.lean * 22 - 4);
    const scarfAnchorY = hero.y - 76 + hero.crouch * 28;
    updateScarf(scarfAnchorX, scarfAnchorY, hero.facing, Math.min(dtReal, 0.033) * state.timeScale, t < 5 ? 1.35 : 1.0);

    // Camera smoothing
    const { targetX, targetY, targetZoom } = evaluateCamera(t, hero);
    const camLerp = 1 - Math.exp(-dtReal * 7.5);
    state.cam.x = lerp(state.cam.x, targetX, camLerp);
    state.cam.y = lerp(state.cam.y, targetY, camLerp);
    state.cam.zoom = lerp(state.cam.zoom, targetZoom, camLerp);

    const shakeMag = state.camShakeEnabled ? state.cam.shake : 0;
    const sx = (Math.random() - 0.5) * shakeMag * 2;
    const sy = (Math.random() - 0.5) * shakeMag * 2;

    // Resize canvas cleanly to container
    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.max(320, Math.floor(rect.width * dpr));
    const ch = Math.max(180, Math.floor(rect.height * dpr));
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }

    ctx.save();
    // Fit 1280x720 nicely inside canvas
    const scale = Math.max(cw / VIRTUAL_W, ch / VIRTUAL_H);
    ctx.translate(cw * 0.5, ch * 0.5);
    ctx.scale(scale, scale);

    // Virtual Camera Transform
    ctx.scale(state.cam.zoom, state.cam.zoom);
    ctx.translate(-state.cam.x + sx, -state.cam.y + sy);

    drawEnvironment(t, noirMode, state.cam.x);

    // Drones (Act I & II)
    if (t >= 2.2 && t < 13.0) {
      const entry = smoothstep((t - 2.2) / 1.8);
      const d1x = lerp(1180, 860, entry);
      const d1y = lerp(-40, 310, entry);
      const d2x = lerp(1260, 990, entry);
      const d2y = lerp(-70, 245, entry);
      const d3x = lerp(1320, 780, smoothstep((t - 2.4) / 2.2));
      const d3y = lerp(-90, 245, smoothstep((t - 2.4) / 2.2));

      drawStrikeDrone(d1x, d1y, t * 4, t > 3.0 && t < 8.8, t < 8.85);
      drawStrikeDrone(d2x, d2y, t * 4.4 + 1, t > 3.1 && t < 9.2, t < 9.25);
      const d3Split = t >= 11.55 ? clamp((t - 11.55) / 0.75, 0, 1) : 0;
      drawStrikeDrone(d3x, d3y, t * 3.8 + 2, t > 3.3 && t < 11.55, t < 12.25, d3Split);

      // Red targeting laser beams in Act I
      if (t >= 2.75 && t <= 4.3 && !noirMode) {
        ctx.save();
        ctx.strokeStyle = "rgba(255, 42, 133, 0.55)";
        ctx.lineWidth = 1.4;
        ctx.setLineDash([8, 6]);
        ctx.beginPath();
        ctx.moveTo(d1x - 8, d1y);
        ctx.lineTo(hero.x + 8, hero.y - 54);
        ctx.moveTo(d2x - 8, d2y);
        ctx.lineTo(hero.x + 8, hero.y - 54);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Cyber Enforcers (Act III)
    if (t >= 13.9 && t < 21.0) {
      const e1Drop = smoothstep((t - 13.9) / 0.42);
      const e2Drop = smoothstep((t - 14.2) / 0.42);
      const e1Charge = smoothstep((t - 14.9) / 0.8);
      const e1x = lerp(745, 705, e1Charge);
      const e1y = lerp(-80, GROUND_Y, e1Drop * e1Drop);
      const e2x = 955;
      const e2y = lerp(-80, GROUND_Y, e2Drop * e2Drop);

      drawCyberEnforcer(e1x, e1y, -0.14, true, t < 17.85, t);
      drawCyberEnforcer(e2x, e2y, -0.05, false, t < 20.65, t);
    }

    // Boss: Warden Mech (Act IV)
    drawWardenMech(t, noirMode);

    // Hero + Scarf
    drawScarf(noirMode);
    drawArticulatedHero(hero, noirMode);

    // FX & Rain
    drawFX();
    drawRain(dtReal, state.timeScale);

    ctx.restore();

    // Screen-space letterbox + flash + overdrive line
    ctx.save();
    ctx.scale(cw / VIRTUAL_W, ch / VIRTUAL_H);
    drawSceneOverlayHUD(t, noirMode);
    ctx.restore();
  }

  // ===========================================================================
  // AUDIO FREQUENCY SPECTRUM MINI-VISUALIZER
  // ===========================================================================
  const spectrumData = new Uint8Array(48);
  function drawAudioMeter() {
    const w = meterCanvas.width;
    const h = meterCanvas.height;
    meterCtx.clearRect(0, 0, w, h);

    const hasAudio = audio.getSpectrum(spectrumData);
    const bars = 24;
    const barW = (w - 12) / bars;
    for (let i = 0; i < bars; i++) {
      const val = hasAudio ? spectrumData[i] / 255 : 0.08 + Math.sin(performance.now() * 0.004 + i * 0.5) * 0.04;
      const bh = Math.max(3, val * (h - 8));
      meterCtx.fillStyle = i < 8 ? "#ff2a85" : "#00f0ff";
      meterCtx.fillRect(6 + i * barW, h - 4 - bh, barW - 2, bh);
    }
  }

  // ===========================================================================
  // HUD & ACT LABELS
  // ===========================================================================
  function getActInfo(t) {
    if (t >= 30.5) return "ACT V — AFTERMATH";
    if (t >= 22.0) return "ACT IV — WARDEN MECH";
    if (t >= 14.0) return "ACT III — PARRY CLASH";
    if (t >= 6.0) return "ACT II — BLADE DEFLECTION";
    return "ACT I — INFILTRATION";
  }

  let fpsFrames = 0;
  let fpsTimer = 0;

  function updateHUD(dtReal) {
    fpsFrames++;
    fpsTimer += dtReal;
    if (fpsTimer >= 0.4) {
      const fps = Math.round(fpsFrames / fpsTimer);
      fpsLabelEl.textContent = `${fps} FPS`;
      fpsFrames = 0;
      fpsTimer = 0;
    }

    timelineSlider.value = state.time.toFixed(2);
    timeCurrentEl.textContent = `${state.time.toFixed(1).padStart(4, "0")}s`;
    actLabelEl.textContent = getActInfo(state.time);
    timeScaleLabelEl.textContent = `${state.timeScale.toFixed(2)}x`;
    voiceLabelEl.textContent = audio.initialized
      ? audio.muted
        ? "AUDIO: MUTED"
        : `AUDIO: ${audio.activeVoices} VOICES`
      : "AUDIO: STANDBY";
  }

  // ===========================================================================
  // MAIN RAF LOOP
  // ===========================================================================
  let lastTimestamp = performance.now();

  function tick(now) {
    const dtReal = Math.min(0.05, (now - lastTimestamp) / 1000);
    lastTimestamp = now;

    if (state.playing) {
      if (state.noirHold > 0) {
        state.noirHold = Math.max(0, state.noirHold - dtReal);
      }

      if (state.hitStop > 0) {
        state.hitStop = Math.max(0, state.hitStop - dtReal);
      } else {
        const targetScale = getAutoTimeScale(state.time);
        state.timeScale = lerp(state.timeScale, targetScale, 1 - Math.exp(-dtReal * 12));

        state.prevTime = state.time;
        state.time += dtReal * state.timeScale;

        triggerCuesBetween(state.prevTime, state.time);
        updateProjectiles(dtReal, state.timeScale, evaluateHero(state.time));
        updateFX(dtReal, state.timeScale);

        if (state.time >= TOTAL_DURATION) {
          state.time = TOTAL_DURATION;
          state.playing = false;
          audio.setPlaying(false);
          btnPlayPause.innerHTML = "&#9654; Play";
          endOverlay.classList.remove("hidden");
        }
      }
    } else {
      state.timeScale = getAutoTimeScale(state.time);
      updateFX(dtReal * 0.4, 1.0);
    }

    audio.update(state.time, dtReal, state.timeScale, state.playing);
    renderScene(dtReal);
    drawAudioMeter();
    updateHUD(dtReal);

    requestAnimationFrame(tick);
  }

  // ===========================================================================
  // USER CONTROLS & EVENTS
  // ===========================================================================
  function startOrResume(restart = false) {
    audio.init();
    if (restart) {
      seekTo(0);
    }
    state.started = true;
    state.playing = true;
    startOverlay.classList.add("hidden");
    endOverlay.classList.add("hidden");
    audio.setPlaying(true);
    btnPlayPause.innerHTML = "&#10074;&#10074; Pause";
  }

  function togglePlayPause() {
    if (!state.started) {
      startOrResume(false);
      return;
    }
    if (state.time >= TOTAL_DURATION) {
      startOrResume(true);
      return;
    }
    state.playing = !state.playing;
    audio.init();
    audio.setPlaying(state.playing);
    btnPlayPause.innerHTML = state.playing ? "&#10074;&#10074; Pause" : "&#9654; Play";
  }

  function seekTo(targetTime) {
    const clamped = clamp(targetTime, 0, TOTAL_DURATION);
    clearTransientFX();
    state.time = clamped;
    state.prevTime = clamped;
    const h = evaluateHero(clamped);
    resetScarf(h.x, h.y - 76 + h.crouch * 28);
    audio.resetSequencer(clamped);
    endOverlay.classList.add("hidden");
  }

  btnLaunch.addEventListener("click", () => startOrResume(true));
  btnReplayEnd.addEventListener("click", () => startOrResume(true));
  btnPlayPause.addEventListener("click", togglePlayPause);
  btnRestart.addEventListener("click", () => startOrResume(true));

  btnSlowMo.addEventListener("click", () => {
    state.manualSlowMo = !state.manualSlowMo;
    btnSlowMo.classList.toggle("active", state.manualSlowMo);
    if (audio.initialized) audio.playSlowMo(state.manualSlowMo);
  });

  btnCamShake.addEventListener("click", () => {
    state.camShakeEnabled = !state.camShakeEnabled;
    btnCamShake.classList.toggle("active", state.camShakeEnabled);
  });

  btnMute.addEventListener("click", () => {
    const nextMute = !audio.muted;
    audio.setMuted(nextMute);
    btnMute.innerHTML = nextMute ? "&#128263; Muted" : "&#128266; Audio On";
    btnMute.classList.toggle("active", nextMute);
  });

  timelineSlider.addEventListener("input", (e) => {
    seekTo(parseFloat(e.target.value));
  });

  document.querySelectorAll(".act-marker").forEach((btn) => {
    btn.addEventListener("click", () => {
      const t = parseFloat(btn.dataset.time);
      if (!state.started) startOrResume(false);
      seekTo(t);
    });
  });

  const syncVolumes = () => {
    audio.setVolumes({
      sfx: parseFloat(volSfxEl.value),
      music: parseFloat(volMusicEl.value),
      amb: parseFloat(volAmbEl.value)
    });
  };
  volSfxEl.addEventListener("input", syncVolumes);
  volMusicEl.addEventListener("input", syncVolumes);
  volAmbEl.addEventListener("input", syncVolumes);

  window.addEventListener("keydown", (e) => {
    if (e.code === "Space") {
      e.preventDefault();
      togglePlayPause();
    } else if (e.key === "r" || e.key === "R") {
      startOrResume(true);
    } else if (e.key === "s" || e.key === "S") {
      btnSlowMo.click();
    } else if (e.key === "m" || e.key === "M") {
      btnMute.click();
    }
  });

  // Boot loop (renders live rainy rooftop behind start overlay immediately)
  resetScarf(190, 190);
  requestAnimationFrame(tick);
})();
