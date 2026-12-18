(() => {
  'use strict';
  const LOST = 900, EXIT = 380, MAX_TRACKS = 48, MAX_TRAIL = 24;
  const point = b => [b.x + b.w / 2, b.y + b.h / 2];
  const rect = ({x,y,w,h}) => ({x,y,w,h});
  const limit = x => Math.min(1, Math.max(0, x));
  const ms = (x, fallback) => Number.isFinite(x) ? Math.max(0, x) : fallback;

  // Costs use motion, overlap and size only. The tracker never retains the input objects.
  function cost(s, b, t) {
    const dt = t - s.last, ahead = Math.min(dt, 310);
    const p = s.rect, x = p.x + s.vx * ahead, y = p.y + s.vy * ahead;
    const dx = b.x - x + (b.w - p.w) / 2, dy = b.y - y + (b.h - p.h) / 2;
    const dw = Math.abs(Math.log(b.w / p.w)), dh = Math.abs(Math.log(b.h / p.h));
    const gate = Math.min(0.18, dt * 0.00052) + (s.missing ? 0.025 : 0);
    const dist = Math.hypot(dx / (0.063 + 0.83 * p.w + gate), dy / (0.053 + 0.7 * p.h + gate));
    if (!Number.isFinite(dist + dw + dh) || dist > 1 || dw + dh > 1.55) return 2;
    const ix = Math.max(0, Math.min(b.x + b.w, x + p.w) - Math.max(b.x, x));
    const iy = Math.max(0, Math.min(b.y + b.h, y + p.h) - Math.max(b.y, y));
    const iou = ix * iy / (b.w * b.h + p.w * p.h - ix * iy);
    return 0.61 * dist + 0.25 * (1 - iou) + 0.16 * (dw + dh)
      + 0.12 * dt / LOST + (s.confirmed ? 0 : 0.04);
  }

  // Minimum-cost one-to-one assignment, with a fresh-ID option for every person.
  function assign(people, pool, t) {
    const n = people.length, m = pool.length + n;
    const u = new Float64Array(n + 1), v = new Float64Array(m + 1);
    const row = new Int32Array(m + 1), prev = new Int32Array(m + 1);
    const costs = people.map(b => pool.map(s => cost(s, b, t)));
    for (let i = 1; i <= n; i++) {
      const best = new Float64Array(m + 1).fill(Infinity), seen = new Uint8Array(m + 1);
      let j = 0;
      row[0] = i;
      do {
        seen[j] = 1;
        const r = row[j];
        let next = 0, step = Infinity;
        for (let k = 1; k <= m; k++) if (!seen[k]) {
          const d = (costs[r - 1][k - 1] ?? 0.94) - u[r] - v[k];
          if (d < best[k]) { best[k] = d; prev[k] = j; }
          if (best[k] < step) { step = best[k]; next = k; }
        }
        for (let k = 0; k <= m; k++) {
          if (seen[k]) { u[row[k]] += step; v[k] -= step; }
          else best[k] -= step;
        }
        j = next;
      } while (row[j]);
      while (j) { const k = prev[j]; row[j] = row[k]; j = k; }
    }
    const matched = new Array(n);
    pool.forEach((s, k) => { if (row[k + 1]) matched[row[k + 1] - 1] = s; });
    return matched;
  }

  function clearZone(s) {
    s.inside = s.dwellAlerted = s.previousHit = false;
    s.dwell = 0;
    s.outAt = null;
  }

  function zone(s, hit, t, dt, opts, emit) {
    if (opts.enabled === false) { clearZone(s); return; }
    if (!hit) {
      if (!s.inside) clearZone(s);
      else {
        s.outAt ??= t;
        if (t - s.outAt >= EXIT) { emit('exit', s); clearZone(s); }
      }
    } else {
      s.outAt = null;
      if (s.previousHit && !s.missing) s.dwell += dt;
      if (!s.inside && s.confirmed && s.dwell >= ms(opts.enterMs, 220)) {
        s.inside = true;
        emit('enter', s);
      }
      if (s.inside && !s.dwellAlerted && opts.dwellMs > 0 && s.dwell >= opts.dwellMs) {
        s.dwellAlerted = true;
        emit('dwell', s);
      }
    }
    s.previousHit = hit;
  }

  class AynTracker {
    constructor() { this.reset(); }
    reset() { this.pool = []; this.next = 1; this.time = -Infinity; }
    update(people, t, opts = {}) {
      if (!Number.isFinite(t)) throw new TypeError('Expected time in milliseconds');
      if (t < this.time) this.reset();
      this.time = t;
      const events = [];
      const emit = (type, s) => events.push({type, id:s.id, dwellMs:s.dwell, elapsedMs:s.last - s.first});
      const pool = this.pool.filter(s => {
        if (!s.confirmed && s.missing) return false;
        if (t - s.last <= LOST) return true;
        if (s.confirmed) emit('lost', s);
        return false;
      });
      const matched = assign(people, pool, t), active = new Set(matched);
      const tracks = people.map((box, i) => {
        const s = matched[i] || {id:this.next++, first:t, last:t, vx:0, vy:0, path:[], confirmed:false, dwell:0, inside:false, dwellAlerted:false};
        const dt = t - s.last, [x,y] = point(box);
        if (s.rect && dt > 0) {
          const [px,py] = point(s.rect), w = Math.min(0.77, dt / 97);
          s.vx += w * ((x - px) / dt - s.vx);
          s.vy += w * ((y - py) / dt - s.vy);
        }
        s.last = t;
        s.rect = rect(box);
        if (!s.confirmed && t - s.first >= 80) {
          s.confirmed = true;
          emit('arrive', s);
        }
        zone(s, !!box.inZone, t, dt, opts, emit);
        s.missing = false;
        if (!matched[i]) pool.push(s);
        active.add(s);
        if (s.path.length > 1 && t - s.path[s.path.length-2][0] < 42) s.path.pop();
        s.path.push([t, limit(x), limit(y)]);
        while (s.path.length > MAX_TRAIL || s.path[0][0] < t - 740) s.path.shift();
        const dx = x - s.path[0][1];
        const direction = Math.abs(dx) < Math.max(0.024, box.w * 0.105) ? 'still' : dx > 0 ? 'right' : 'left';
        return {id:s.id, box, inside:s.inside, dwellMs:s.dwell, elapsedMs:t-s.first, direction,
          trail:s.path.map(([,cx,cy]) => [cx,cy]), confirmed:s.confirmed, dwellAlerted:s.dwellAlerted};
      });
      for (const s of pool) if (!active.has(s)) {
        s.missing = true;
        s.outAt = null;
        if (!s.inside || opts.enabled === false) clearZone(s);
      }
      this.pool = pool.sort((a,b) => b.last - a.last || Number(b.confirmed) - Number(a.confirmed)).slice(0, MAX_TRACKS);
      return {tracks, events};
    }
  }
  if (typeof window !== 'undefined') window.AynTracker = AynTracker;
  if (typeof module !== 'undefined' && module.exports) module.exports = AynTracker;
})();
