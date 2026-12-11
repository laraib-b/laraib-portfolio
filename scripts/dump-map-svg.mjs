import { computeMapLayout } from '../js/map-layout-source.mjs';
import fs from 'fs';

const MAP_META = {
  sj: { label: 'Stream Joins', type: 'project' },
  spl: { label: 'Portfolio Labs', type: 'project' },
  fd: { label: 'Fraud Detection', type: 'project' },
  bclr: { label: 'Breast Cancer LR', type: 'project' },
  nlp: { label: 'Sentiment Analysis', type: 'project' },
  cycle: { label: 'Cycle', type: 'project' },
  hk: { label: 'Hamara Kisaan', type: 'project' },
  nsort: { label: 'AI Email Sorter', type: 'project' },
  sd: { label: 'Self-Driving Car', type: 'project' },
  bd: { label: 'Bulk Downloader', type: 'project' },
  fc: { label: 'FAST Cafe', type: 'project' },
  sql: { label: 'SQL', type: 'skill' },
  warehouse: { label: 'Warehousing', type: 'skill' },
  numpy: { label: 'NumPy', type: 'skill' },
  pandas: { label: 'pandas', type: 'skill' },
  seaborn: { label: 'seaborn', type: 'skill' },
  quant: { label: 'Quant Finance', type: 'skill' },
  shrinkage: { label: 'Cov. Shrinkage', type: 'skill' },
  sklearn: { label: 'scikit-learn', type: 'skill' },
  smote: { label: 'SMOTE', type: 'skill' },
  tfidf: { label: 'TF-IDF', type: 'skill' },
  backtest: { label: 'Backtesting', type: 'skill' },
  tensorflow: { label: 'TensorFlow', type: 'skill' },
  opencv: { label: 'OpenCV', type: 'skill' },
  flask: { label: 'Flask', type: 'skill' },
  fastapi: { label: 'FastAPI', type: 'skill' },
  react: { label: 'React', type: 'skill' },
  supabase: { label: 'Supabase', type: 'skill' },
  openai: { label: 'OpenAI', type: 'skill' },
  n8n: { label: 'n8n', type: 'skill' },
  esp32: { label: 'ESP32', type: 'skill' },
  mqtt: { label: 'MQTT', type: 'skill' },
  javascript: { label: 'JavaScript', type: 'skill' },
  chromeapi: { label: 'Chrome API', type: 'skill' }
};

const MAP_LINKS = [
  ['sj', 'sql'], ['sj', 'warehouse'],
  ['spl', 'numpy'], ['spl', 'pandas'], ['spl', 'backtest'], ['spl', 'quant'], ['spl', 'shrinkage'],
  ['fd', 'sklearn'], ['fd', 'smote'], ['fd', 'pandas'], ['fd', 'seaborn'],
  ['bclr', 'sklearn'], ['bclr', 'pandas'], ['bclr', 'seaborn'],
  ['nlp', 'tfidf'], ['nlp', 'sklearn'], ['nlp', 'pandas'],
  ['cycle', 'fastapi'], ['cycle', 'react'], ['cycle', 'supabase'],
  ['hk', 'tensorflow'], ['hk', 'opencv'], ['hk', 'flask'], ['hk', 'react'],
  ['nsort', 'n8n'], ['nsort', 'openai'],
  ['sd', 'opencv'], ['sd', 'esp32'], ['sd', 'mqtt'],
  ['bd', 'javascript'], ['bd', 'chromeapi'],
  ['fc', 'javascript']
];

function labelBox(id, p) {
  const m = MAP_META[id];
  const approx = Math.max(m.label.length * (m.type === 'project' ? 9.2 : 8.4), 28);
  if (m.type === 'project') {
    return { l: p.x - approx / 2, r: p.x + approx / 2, t: p.y + 12, b: p.y + 34 };
  }
  return { l: p.x - approx / 2, r: p.x + approx / 2, t: p.y - 26, b: p.y - 8 };
}

function pointOnQuad(x1, y1, cx, cy, x2, y2, t) {
  const u = 1 - t;
  return {
    x: u * u * x1 + 2 * u * t * cx + t * t * x2,
    y: u * u * y1 + 2 * u * t * cy + t * t * y2
  };
}

function hits(pt, box, pad) {
  return pt.x >= box.l - pad && pt.x <= box.r + pad && pt.y >= box.t - pad && pt.y <= box.b + pad;
}

function chooseAmp(aId, bId, positions) {
  const a = positions[aId];
  const b = positions[bId];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  let best = { sign: 1, amp: 6, score: Infinity };
  const amps = [3, 7, 12, 18, 26, 36, 48];
  const samples = [0.15, 0.3, 0.45, 0.6, 0.75, 0.9];

  [-1, 1].forEach((sign) => {
    amps.forEach((amp) => {
      const cx = (a.x + b.x) / 2 + nx * amp * sign;
      const cy = (a.y + b.y) / 2 + ny * amp * sign;
      let score = Math.abs(amp) * 0.02;
      Object.keys(positions).forEach((id) => {
        if (id === aId || id === bId) return;
        const box = labelBox(id, positions[id]);
        samples.forEach((t) => {
          const pt = pointOnQuad(a.x, a.y, cx, cy, b.x, b.y, t);
          if (hits(pt, box, 4)) score += 140;
          const dd = Math.hypot(pt.x - positions[id].x, pt.y - positions[id].y);
          if (dd < 18) score += (18 - dd) * 8;
        });
      });
      if (score < best.score) best = { sign, amp, score };
    });
  });
  return best;
}

const r = await computeMapLayout({ MAP_META, MAP_LINKS, MAP_W: 1000, MAP_H: 600 });
const ids = Object.keys(MAP_META);
const xs = ids.map((id) => r.positions[id].x);
const ys = ids.map((id) => r.positions[id].y);
const pad = 48;
const minX = Math.min(...xs) - pad;
const minY = Math.min(...ys) - pad;
const maxX = Math.max(...xs) + pad;
const maxY = Math.max(...ys) + pad;

let paths = '';
MAP_LINKS.forEach(([a, b]) => {
  const p = r.positions[a];
  const q = r.positions[b];
  const route = chooseAmp(a, b, r.positions);
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const mx = (p.x + q.x) / 2 + nx * route.amp * route.sign;
  const my = (p.y + q.y) / 2 + ny * route.amp * route.sign;
  paths += `<path d="M${p.x},${p.y} Q${mx},${my} ${q.x},${q.y}" fill="none" stroke="#524c44" stroke-width="1.25" opacity="0.42"/>`;
});

let nodes = '';
ids.forEach((id) => {
  const p = r.positions[id];
  const m = MAP_META[id];
  if (m.type === 'project') {
    nodes += `<g transform="translate(${p.x},${p.y})"><text text-anchor="middle" font-size="28" fill="#c49a9f" font-family="Patrick Hand, cursive">☆</text><text y="24" text-anchor="middle" font-family="Patrick Hand, cursive" font-size="19" fill="#2a2620">${m.label}</text></g>`;
  } else {
    nodes += `<g transform="translate(${p.x},${p.y})"><text y="-10" text-anchor="middle" font-family="Gaegu, cursive" font-size="18" fill="#6d6358">${m.label}</text><circle cy="4" r="5" fill="#f3ecda" stroke="#524c44" stroke-width="1.3"/></g>`;
  }
});

const svg = `<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX} ${minY} ${maxX - minX} ${maxY - minY}" width="1200" height="760" style="background:#f3ecda">${paths}${nodes}</svg>`;
fs.writeFileSync(new URL('../map-layout-preview.svg', import.meta.url), svg);

const html = `<!DOCTYPE html><html><body style="margin:0;background:#f3ecda">${svg}</body></html>`;
fs.writeFileSync(new URL('../map-layout-preview.html', import.meta.url), html);
console.log('wrote map-layout-preview.svg / .html softHub=' + r.hubId);
