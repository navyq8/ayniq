'use strict';
const el = id => document.getElementById(id);
function refresh(reset) {
  const method = el('method').value;
  if (reset) el('cut').value = snapshot.cuts[method];
  const cut = Number(el('cut').value);
  const result = compare(snapshot, method, cut);
  el('value').textContent = cut.toFixed(4);
  el('status').textContent = Math.abs(cut - snapshot.cuts[method]) < 1e-10 ?
    'Recorded operating point' : 'Exploratory cutoff on the test set';
  el('chart').innerHTML = graphic(snapshot, method, cut);
  for (const key of ['tp', 'fn']) el(key).textContent = result[key];
  for (const key of ['precision', 'recall', 'f1']) el(key).textContent = percent(result[key]);
}
el('method').onchange = el('reset').onclick = () => refresh(true);
el('cut').oninput = () => refresh(false);
refresh(true);
