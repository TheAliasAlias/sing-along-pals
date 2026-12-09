// Canvas characters (DESIGN §9): original chunky blob animals drawn
// procedurally with Canvas 2D (so the stage can be captured as video).
// One parametric drawCharacter() drives every species/accessory/viseme:
// species changes ears/tuft only, colors are data. Mouth openness and
// vowel shape come from the visual state main.js derives from timeline
// cues (audio-clock synced). Respect prefers-reduced-motion by not
// hopping/spawning notes (main.js passes reducedMotion).

export const BODY_COLORS = [
  "#f4a259", // orange
  "#7fb069", // green
  "#5aa9e6", // blue
  "#ef6f6c", // coral
  "#b388d9", // purple
  "#f2cd7e", // sunny yellow
  "#a47148", // brown
  "#6ec1b6", // teal
];

const INK = "#33302e";
const MOUTH_FILL = "#5b2d1e";
const BLUSH = "rgba(239, 111, 108, 0.55)";

function ellipse(ctx, x, y, rx, ry, rotation = 0) {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rotation, 0, Math.PI * 2);
  ctx.fill();
}

function drawEars(ctx, species, cx, topY, rx, ry, color) {
  ctx.fillStyle = color;
  if (species === "bear") {
    for (const side of [-1, 1]) {
      ellipse(ctx, cx + side * rx * 0.72, topY + ry * 0.28, rx * 0.3, rx * 0.3);
    }
    ctx.fillStyle = "rgba(255,255,255,0.5)";
    for (const side of [-1, 1]) {
      ellipse(ctx, cx + side * rx * 0.72, topY + ry * 0.28, rx * 0.17, rx * 0.17);
    }
  } else if (species === "bunny") {
    for (const side of [-1, 1]) {
      ellipse(ctx, cx + side * rx * 0.38, topY - ry * 0.55, rx * 0.2, ry * 0.62, side * -0.18);
    }
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    for (const side of [-1, 1]) {
      ellipse(ctx, cx + side * rx * 0.38, topY - ry * 0.55, rx * 0.11, ry * 0.45, side * -0.18);
    }
  } else if (species === "bird") {
    // Little head tuft instead of ears.
    ctx.fillStyle = color;
    for (const [dx, dy, rot] of [[-0.18, -0.12, -0.5], [0, -0.2, 0], [0.18, -0.12, 0.5]]) {
      ellipse(ctx, cx + dx * rx, topY + dy * ry, rx * 0.13, ry * 0.3, rot);
    }
  } else {
    // cat (default)
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx + side * rx * 0.82, topY + ry * 0.42);
      ctx.lineTo(cx + side * rx * 0.52, topY - ry * 0.28);
      ctx.lineTo(cx + side * rx * 0.12, topY + ry * 0.18);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = "rgba(255,255,255,0.5)";
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx + side * rx * 0.66, topY + ry * 0.3);
      ctx.lineTo(cx + side * rx * 0.52, topY - ry * 0.08);
      ctx.lineTo(cx + side * rx * 0.36, topY + ry * 0.2);
      ctx.closePath();
      ctx.fill();
    }
  }
}

function drawEyes(ctx, cx, cy, rx, ry, { blink, squint }) {
  ctx.fillStyle = INK;
  for (const side of [-1, 1]) {
    const ex = cx + side * rx * 0.38;
    const ey = cy - ry * 0.12;
    if (squint) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = Math.max(2, rx * 0.045);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(ex, ey + ry * 0.05, rx * 0.13, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    } else if (blink) {
      ellipse(ctx, ex, ey, rx * 0.1, rx * 0.025);
    } else {
      ellipse(ctx, ex, ey, rx * 0.085, rx * 0.13);
      ctx.fillStyle = "rgba(255,255,255,0.9)";
      ellipse(ctx, ex + rx * 0.03, ey - rx * 0.05, rx * 0.028, rx * 0.04);
      ctx.fillStyle = INK;
    }
  }
}

function visemeShape(vowel) {
  // Returns [widthFactor, heightFactor] relative to head radii.
  switch (vowel) {
    case "a":
      return [0.3, 0.34];
    case "e":
    case "i":
      return [0.3, 0.13];
    case "o":
    case "u":
      return [0.2, 0.22];
    default:
      return [0.22, 0.16];
  }
}

function drawMouth(ctx, cx, cy, rx, ry, species, vowel, openness) {
  const o = Math.min(1, Math.max(0, openness));
  if (species === "bird") {
    // Beak: two triangles that part by openness.
    ctx.fillStyle = "#e8873a";
    const w = rx * 0.24;
    const h = ry * 0.16 * (0.3 + o);
    ctx.beginPath();
    ctx.moveTo(cx - w, cy);
    ctx.lineTo(cx + w, cy);
    ctx.lineTo(cx, cy - h);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx - w, cy);
    ctx.lineTo(cx + w, cy);
    ctx.lineTo(cx, cy + h * 0.8);
    ctx.closePath();
    ctx.fill();
    return;
  }
  if (o < 0.08) {
    // Idle closed mouth: a tiny cat-like "w".
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(2, rx * 0.035);
    ctx.lineCap = "round";
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(cx + side * rx * 0.11, cy - ry * 0.02, rx * 0.12, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
    }
    return;
  }
  const [wf, hf] = visemeShape(vowel);
  ctx.fillStyle = MOUTH_FILL;
  ellipse(ctx, cx, cy + ry * 0.03, rx * wf * (0.45 + o * 0.55), ry * hf * o + ry * 0.02);
}

function drawAccessory(ctx, accessory, cx, topY, rx, ry, species) {
  if (accessory === "bow") {
    const bx = cx + rx * 0.55;
    const by = topY + ry * 0.32;
    ctx.fillStyle = "#ef6f6c";
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + side * rx * 0.34, by - ry * 0.18);
      ctx.lineTo(bx + side * rx * 0.34, by + ry * 0.18);
      ctx.closePath();
      ctx.fill();
    }
    ellipse(ctx, bx, by, rx * 0.09, rx * 0.09);
  } else if (accessory === "hat") {
    const hy = topY + ry * 0.22;
    ctx.fillStyle = "#5aa9e6";
    ctx.beginPath();
    ctx.ellipse(cx, hy, rx * 0.62, ry * 0.4, -0.12, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = "#3d7ab5";
    ellipse(ctx, cx, hy + ry * 0.02, rx * 0.78, ry * 0.1, -0.12);
  } else if (accessory === "glasses") {
    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(2, rx * 0.035);
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(cx + side * rx * 0.38, topY + ry * 0.52, rx * 0.2, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx - rx * 0.18, topY + ry * 0.52);
    ctx.lineTo(cx + rx * 0.18, topY + ry * 0.52);
    ctx.stroke();
  }
  void species;
}

/**
 * Draw one character.
 * visual: { openness 0..1, vowel, accent ("!"|"?"|null), squint, tilt,
 *           hopY (px, negative up), singing }
 * pos: { x, y, rx, ry } head center + radii. Returns mouth position.
 */
export function drawCharacter(ctx, pos, character, visual, timeSec) {
  const { x: cx, y: cy, rx, ry } = pos;
  const color = BODY_COLORS[character.colorIndex % BODY_COLORS.length] ?? BODY_COLORS[0];
  const breathe = visual.reducedMotion ? 1 : 1 + Math.sin(timeSec * 1.6 + (visual.seed ?? 0)) * 0.015;
  const hopY = visual.hopY ?? 0;
  const tilt = visual.tilt ?? 0;

  ctx.save();
  ctx.translate(cx, cy + hopY);
  if (tilt) ctx.rotate(tilt);
  ctx.translate(-cx, -(cy + hopY));

  drawEars(ctx, character.species, cx, cy - ry * breathe, rx, ry * breathe, color);

  // Body/head blob.
  ctx.fillStyle = color;
  ellipse(ctx, cx, cy, rx * breathe, ry * breathe);
  // Belly patch.
  ctx.fillStyle = "rgba(255,255,255,0.35)";
  ellipse(ctx, cx, cy + ry * 0.42, rx * 0.55, ry * 0.42);

  // Cheeks (puffed on "!").
  const puff = visual.accent === "!" ? 1.5 : 1;
  ctx.fillStyle = BLUSH;
  for (const side of [-1, 1]) {
    ellipse(ctx, cx + side * rx * 0.58, cy + ry * 0.28, rx * 0.15 * puff, ry * 0.1 * puff);
  }

  drawEyes(ctx, cx, cy, rx, ry, {
    blink: Boolean(visual.blink),
    squint: Boolean(visual.squint),
  });
  drawMouth(ctx, cx, cy + ry * 0.3, rx, ry, character.species, visual.vowel ?? "a", visual.openness ?? 0);
  drawAccessory(ctx, character.accessory, cx, cy - ry, rx, ry, character.species);

  ctx.restore();
  return { mouthX: cx, mouthY: cy + ry * 0.3 + hopY };
}

export function layoutPerformers(width, height, count) {
  const n = Math.max(1, count);
  const centerY = height * 0.54;
  const baseR = Math.min(width, height) * 0.3;
  const spots = {
    1: [{ fx: 0.5, s: 1 }],
    2: [
      { fx: 0.3, s: 0.8 },
      { fx: 0.7, s: 0.8 },
    ],
    3: [
      { fx: 0.22, s: 0.62 },
      { fx: 0.5, s: 0.72 },
      { fx: 0.78, s: 0.62 },
    ],
    4: [
      { fx: 0.16, s: 0.52 },
      { fx: 0.39, s: 0.58 },
      { fx: 0.63, s: 0.58 },
      { fx: 0.86, s: 0.52 },
    ],
  };
  const layout = spots[n] ?? spots[4];
  return layout.map((spot) => ({
    x: spot.fx * width,
    y: centerY,
    rx: baseR * spot.s,
    ry: baseR * spot.s * 0.92,
  }));
}

/**
 * Full stage: backdrop + all performers + nameplates.
 * performers: state.performers; visuals: per-index visual state objects.
 * Returns layout positions (with mouth coords) for particle spawning.
 */
export function drawStage(ctx, width, height, performers, visuals, timeSec, { reducedMotion = false } = {}) {
  ctx.clearRect(0, 0, width, height);

  // Backdrop shapes (kept subtle; CSS gradient shows through edges).
  ctx.fillStyle = "rgba(255, 255, 255, 0.35)";
  for (const [fx, fy, r] of [[0.16, 0.28, 24], [0.84, 0.2, 32], [0.68, 0.74, 18], [0.3, 0.8, 14]]) {
    ellipse(ctx, fx * width, fy * height, r, r * 0.8);
  }

  const spots = layoutPerformers(width, height, performers.length);
  const mouths = [];

  performers.forEach((performer, i) => {
    const pos = spots[i];
    const visual = visuals[i] ?? {};
    // Soft ground shadow.
    ctx.fillStyle = "rgba(51, 48, 46, 0.14)";
    ellipse(ctx, pos.x, pos.y + pos.ry * (visual.hopY && visual.hopY < 0 ? 1.12 : 1.05), pos.rx * 0.85, pos.ry * 0.16);

    const blinkCycle = (timeSec + i * 1.37) % 4.3;
    const mouth = drawCharacter(ctx, pos, performer.character, {
      ...visual,
      seed: i * 1.7,
      reducedMotion,
      blink: !visual.squint && !reducedMotion && blinkCycle > 4.15,
    }, timeSec);
    mouths.push({ ...pos, ...mouth, name: performer.character.name });

    // Nameplate.
    const name = performer.character.name;
    if (name) {
      ctx.font = `600 ${Math.max(11, Math.min(15, pos.rx * 0.16))}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const textW = ctx.measureText(name).width;
      const plateW = textW + 20;
      const plateH = Math.max(20, pos.ry * 0.26);
      const plateX = pos.x - plateW / 2;
      const plateY = pos.y + pos.ry + 10;
      ctx.fillStyle = "rgba(255,255,255,0.75)";
      ctx.fillRect(plateX, plateY, plateW, plateH);
      ctx.fillStyle = INK;
      ctx.fillText(name, pos.x, plateY + plateH / 2 + 1);
    }
  });

  return mouths;
}

/** Floating ♪ particles spawned from singing mouths (skip if reduced motion). */
export class NoteParticles {
  constructor(max = 18) {
    this.items = [];
    this.max = max;
  }

  spawn(x, y) {
    if (this.items.length >= this.max) this.items.shift();
    this.items.push({
      x,
      y,
      vx: (Math.random() - 0.5) * 14,
      vy: -30 - Math.random() * 20,
      age: 0,
      life: 1.1 + Math.random() * 0.5,
      glyph: Math.random() < 0.5 ? "♪" : "♫",
      size: 15 + Math.random() * 11,
    });
  }

  draw(ctx, dtSec) {
    if (this.items.length === 0) return;
    const dt = Math.min(0.05, Math.max(0, dtSec));
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    this.items = this.items.filter((p) => {
      p.age += dt;
      if (p.age >= p.life) return false;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy -= 6 * dt; // gentle float up
      const alpha = Math.max(0, 1 - p.age / p.life) * 0.85;
      ctx.font = `${p.size}px system-ui, sans-serif`;
      ctx.fillStyle = `rgba(122, 59, 6, ${alpha})`;
      ctx.fillText(p.glyph, p.x, p.y);
      return true;
    });
    ctx.restore();
  }

  clear() {
    this.items = [];
  }
}
