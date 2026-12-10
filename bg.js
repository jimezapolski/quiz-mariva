/* Fondo animado: cortina de luces doradas que cuelgan desde arriba + bokeh de escenario. */
(function () {
  const script = document.currentScript;
  const density = Number(script && script.dataset.density) || 1;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const bg = document.createElement('div'); bg.className = 'stage-bg';
  const c = document.createElement('canvas'); c.id = 'bg-canvas';
  document.body.prepend(c); document.body.prepend(bg);
  const ctx = c.getContext('2d');

  let W, H, DPR, strands = [], bokeh = [];
  const rand = (a, b) => a + Math.random() * (b - a);

  function build() {
    DPR = Math.min(2, devicePixelRatio || 1);
    W = c.width = innerWidth * DPR; H = c.height = innerHeight * DPR;
    const nStrands = Math.round((innerWidth / 9) * density);
    strands = Array.from({ length: nStrands }, () => {
      const len = H * rand(.12, .55) * (Math.random() < .2 ? 1.4 : 1);
      const n = Math.round(len / (rand(6, 11) * DPR));
      return {
        x: rand(0, W), len, n,
        drops: Array.from({ length: n }, (_, i) => ({ y: (i / n) * len + rand(-3, 3) * DPR, r: rand(.5, 1.7) * DPR, ph: rand(0, 6.28), sp: rand(.6, 2.4) })),
        alpha: rand(.25, .85),
      };
    });
    const nB = Math.round(26 * density);
    bokeh = Array.from({ length: nB }, () => ({
      x: rand(0, W), y: rand(H * .35, H), r: rand(10, 46) * DPR,
      a: rand(.05, .22), vx: rand(-.08, .08) * DPR, vy: rand(-.12, -.02) * DPR, ph: rand(0, 6.28),
    }));
  }

  function frame(t) {
    t = t / 1000;
    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';

    for (const b of bokeh) {
      b.x += b.vx; b.y += b.vy;
      if (b.y < H * .25) { b.y = H + b.r; b.x = rand(0, W); }
      const a = b.a * (.7 + .3 * Math.sin(t * .8 + b.ph));
      const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r);
      g.addColorStop(0, `rgba(240,180,110,${a})`);
      g.addColorStop(.7, `rgba(220,140,70,${a * .5})`);
      g.addColorStop(1, 'rgba(220,140,70,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 6.283); ctx.fill();
    }

    for (const s of strands) {
      // hilo tenue
      const lg = ctx.createLinearGradient(0, 0, 0, s.len);
      lg.addColorStop(0, `rgba(232,170,100,${.18 * s.alpha})`);
      lg.addColorStop(1, 'rgba(232,170,100,0)');
      ctx.strokeStyle = lg; ctx.lineWidth = .6 * DPR;
      ctx.beginPath(); ctx.moveTo(s.x, 0); ctx.lineTo(s.x, s.len); ctx.stroke();
      // gotas de luz que titilan
      for (const d of s.drops) {
        const fade = 1 - d.y / s.len;
        const tw = .45 + .55 * Math.sin(t * d.sp + d.ph);
        const a = s.alpha * fade * tw;
        if (a < .04) continue;
        ctx.fillStyle = `rgba(255,${190 + 40 * tw | 0},${120 + 50 * tw | 0},${a})`;
        ctx.beginPath(); ctx.arc(s.x, d.y, d.r * (1 + tw * .6), 0, 6.283); ctx.fill();
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    if (!reduce) requestAnimationFrame(frame);
  }

  build();
  addEventListener('resize', () => { build(); if (reduce) frame(0); });
  requestAnimationFrame(frame);
})();
