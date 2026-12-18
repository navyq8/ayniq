'use strict';

/** Rescore the fixed proposals of a single image at a chosen operating point.
 * A matching edge is an eligible reference index, ordered by descending IoU.
 * An unmatched prediction mostly inside a crowd region is ignored.
 */
function compare(data, method = 'v3', cut = data.cuts[method]) {
  if (!Object.hasOwn(data.cuts, method)) throw new RangeError('Unknown method');
  if (!Number.isFinite(cut) || cut < 0 || cut > 1) throw new RangeError('Invalid threshold');

  const rows = data.images.map(([labels, boxes]) => {
    const ranked = boxes.map(([base, dot, crowd, refs]) => {
      const z = data.bias + dot + data.alpha * Math.log(base / Math.max(1e-7, 1 - base));
      const score = method === 'v3' ? 1 / (1 + Math.exp(-z)) : base;
      return {score, crowd, refs};
    }).sort((a, b) => b.score - a.score);

    const hits = new Set();
    let extra = 0;
    for (const {score, crowd, refs} of ranked) {
      if (score < cut) break;
      const ref = refs.find(i => !hits.has(i));
      if (ref !== undefined) hits.add(ref);
      else if (!crowd) extra++;
    }
    return {hits: [...hits], extra, labels};
  });

  const tp = rows.reduce((n, r) => n + r.hits.length, 0);
  const fp = rows.reduce((n, r) => n + r.extra, 0);
  const n = rows.reduce((n, r) => n + r.labels, 0);
  return {
    rows, tp, fp, fn: n - tp,
    precision: tp + fp ? tp / (tp + fp) : null,
    recall: n ? tp / n : null,
    f1: n + tp + fp ? 2 * tp / (n + tp + fp) : null
  };
}

function paired(a, b) {
  const totals = {shared: 0, gained: 0, lost: 0, neither: 0};
  a.rows.forEach(({hits, labels}, i) => {
    const other = b.rows[i].hits;
    for (let j = 0; j < labels; j++) {
      const key = hits.includes(j) ? (other.includes(j) ? 'shared' : 'lost')
                                   : (other.includes(j) ? 'gained' : 'neither');
      totals[key]++;
    }
  });
  return totals;
}

const percent = x => x === null ? '—' : (100 * x).toFixed(2) + '%';
if (typeof module !== 'undefined') {
  module.exports = {compare, paired, percent};
  if (require.main === module) {
    const snapshot = require('../results/snapshot.js');
    const rows = Object.keys(snapshot.cuts).map(method => {
      const {tp, fp, fn, precision, recall, f1} = compare(snapshot, method);
      return {method, tp, fp, fn, precision: percent(precision), recall: percent(recall), F1: percent(f1)};
    });
    console.table(rows);
    console.log('V3 vs stock', paired(compare(snapshot, 'stock'), compare(snapshot)));
  }
}
