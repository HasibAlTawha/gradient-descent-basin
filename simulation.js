(() => {
  const TAU = Math.PI * 2;
  const SCATTER = 90;
  const canvas = document.getElementById("scene");
  const ctx = canvas.getContext("2d");
  const themeBtn = document.getElementById("themeBtn");
  const speedSlider = document.getElementById("speedSlider");
  const speedVal = document.getElementById("speedVal");
  const pauseBtn = document.getElementById("pauseBtn");
  const resetBtn = document.getElementById("resetBtn");

  function rng(seed) {
    let a = seed | 0;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  class Batch {
    constructor() { this.b = new Map(); }
    add(color, alpha, x, y, r, ptr) {
      if (alpha <= 0.02 || r <= 0.2) return;
      if (ptr.k > 0) {
        const dx = x - ptr.x, dy = y - ptr.y, d2 = dx * dx + dy * dy;
        if (d2 < SCATTER * SCATTER) {
          const d = Math.sqrt(d2) || 1;
          const f = (1 - d / SCATTER) ** 2 * 24 * ptr.k;
          x += (dx / d) * f;
          y += (dy / d) * f;
        }
      }
      const key = color + "|" + Math.round(Math.min(1, alpha) * 20) / 20;
      let arr = this.b.get(key);
      if (!arr) this.b.set(key, (arr = []));
      arr.push(x, y, r);
    }
    flush(c) {
      for (const [key, arr] of this.b) {
        const [color, a] = key.split("|");
        c.globalAlpha = Number(a);
        c.fillStyle = color;
        c.beginPath();
        for (let i = 0; i < arr.length; i += 3) {
          c.moveTo(arr[i] + arr[i + 2], arr[i + 1]);
          c.arc(arr[i], arr[i + 1], arr[i + 2], 0, TAU);
        }
        c.fill();
      }
      c.globalAlpha = 1;
      this.b.clear();
    }
  }

  const inLens = (x, y, g, pad = 1.0) => (x - g.px) ** 2 + (y - g.py) ** 2 < (g.R * pad) ** 2;
  const inCardZone = (x, y, g) => g.w >= 640 && x < g.w * 0.34 && y > g.h * 0.56;
  function drawHudText(c, text, x, y, color, alpha = 0.85, align = "left") {
    c.save();
    c.globalAlpha = alpha;
    c.fillStyle = color;
    c.font = '500 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    c.textAlign = align;
    c.textBaseline = "top";
    c.fillText(text, x, y);
    c.restore();
  }

  function gradient() {
  let contours = [];
  const batch = new Batch();
  return {
    build(geo) {
      const { px, py, R, g } = geo;
      contours = [];
      for (let k = 0; k < 8; k++) {
        const rx = R * (1.18 + k * 0.24);
        const ry = rx * 0.74;
        const n = Math.round((TAU * rx) / (g * 0.58));
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU;
          contours.push([px + Math.cos(a) * rx, py + Math.sin(a) * ry]);
        }
      }
    },
    draw(ctx, geo, col, t, ptr) {
      const { w, h, px, py, R, g } = geo;
      for (const [x, y] of contours) {
        if (!inCardZone(x, y, geo)) batch.add(col.dot, 0.22, x, y, g * 0.095, ptr);
      }
      const starts = [-2.4, 0.32, 2.35];
      starts.forEach((sa, si) => {
        const prog = (t * 0.32 + si * 0.33) % 1;
        for (let i = 0; i < 24; i++) {
          const u = i / 23;
          if (u > prog) continue;
          const r = R * (2.65 - u * 1.56);
          const a = sa + Math.sin(u * Math.PI * 2.2) * 0.38;
          const x = px + Math.cos(a) * r;
          const y = py + Math.sin(a) * r * 0.78;
          if (inLens(x, y, geo, 1.03) || inCardZone(x, y, geo)) continue;
          const head = 1 - (prog - u);
          batch.add(col.accent, 0.28 + 0.72 * Math.max(0, head), x, y, g * (0.14 + 0.14 * Math.max(0, head)), ptr);
        }
      });
      batch.flush(ctx);
      const gutter = w >= 1024 ? 96 : w >= 768 ? 64 : 24;
      if (h > 260) drawHudText(ctx, `SGD η = 0.04 · ∇L(θ) → 0`, gutter, 28, col.accent, 0.84);
    },
  };
}

  const scene = gradient();
  let geo = { w: 0, h: 0, px: 0, py: 0, R: 80, g: 12 };
  let speed = 1.0, paused = false, simTime = 2.4, lastNow = performance.now();
  const ptr = { x: -1e4, y: -1e4, k: 0, inside: false };

  const getColors = () => {
    const cs = getComputedStyle(document.documentElement);
    return {
      dot: cs.getPropertyValue("--chalk").trim(),
      accent: cs.getPropertyValue("--signal").trim(),
      dim: cs.getPropertyValue("--rule").trim(),
    };
  };

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    const w = rect.width, h = rect.height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const desktop = w >= 720;
    geo = {
      w, h,
      px: desktop ? w * 0.62 : w * 0.5,
      py: desktop ? h * 0.5 : h * 0.42,
      R: Math.min(w, h) * (desktop ? 0.17 : 0.19),
      g: Math.max(10, Math.min(15, Math.min(w, h) / 46)),
    };
    scene.build(geo);
  };

  const frame = (now) => {
    const dt = Math.min(0.05, (now - lastNow) / 1000);
    lastNow = now;
    if (!paused) simTime += dt * speed;
    ptr.k += ((ptr.inside ? 1 : 0) - ptr.k) * 0.12;
    const col = getColors();
    ctx.clearRect(0, 0, geo.w, geo.h);

    ctx.save();
    ctx.strokeStyle = col.dim;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(geo.px, geo.py, geo.R, 0, TAU);
    ctx.stroke();
    ctx.restore();

    scene.draw(ctx, geo, col, simTime, ptr);
    ctx.save();
    ctx.fillStyle = col.accent;
    ctx.beginPath();
    ctx.arc(geo.px, geo.py, 3.2, 0, TAU);
    ctx.fill();
    ctx.restore();

    requestAnimationFrame(frame);
  };

  speedSlider.addEventListener("input", () => {
    speed = Number(speedSlider.value);
    speedVal.textContent = speed.toFixed(1) + "×";
  });
  pauseBtn.addEventListener("click", () => {
    paused = !paused;
    pauseBtn.textContent = paused ? "Resume" : "Pause";
  });
  resetBtn.addEventListener("click", () => {
    speed = 1.0;
    speedSlider.value = "1.0";
    speedVal.textContent = "1.0×";
    simTime = 2.4;
    scene.build(geo);
  });
  themeBtn.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "day" ? "night" : "day";
    document.documentElement.dataset.theme = next;
    themeBtn.textContent = next === "day" ? "Night mode" : "Day mode";
  });
  canvas.addEventListener("pointermove", (e) => {
    const r = canvas.getBoundingClientRect();
    ptr.x = e.clientX - r.left;
    ptr.y = e.clientY - r.top;
    ptr.inside = true;
  });
  canvas.addEventListener("pointerleave", () => { ptr.inside = false; });

  window.addEventListener("resize", resize);
  resize();
  requestAnimationFrame(frame);
})();
