'use strict';
const assert = require('node:assert/strict');
const {test} = require('node:test');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');
const {createHash} = require('node:crypto');
const {compare, paired} = require('../app/benchmark.js');
const graphic = require('../app/chart.js');
const snapshot = require('../results/snapshot.js');
const head = require('../results/head.json');
require('../app/verifier.js');
const read = name => readFileSync(join(__dirname, '..', name), 'utf8');

test('the original head and replay use the same parameters', () => {
  const digest = createHash('sha256').update(read('results/head.json')).digest('hex');
  assert.equal(digest, 'e423d37877b9102cc264042fc6999a03dd33a2ecdf78b7ea8dc44564ad13c223');
  assert.equal(head.w.length, 1024);
  assert.equal(snapshot.bias, head.bias);
  assert.equal(snapshot.alpha, head.alpha);
  assert.equal(snapshot.cuts.v3, head.cut);
  const vector = Array(1024).fill(0);
  vector[11] = 1;
  const projected = {...snapshot, images: [[1, [[.6, head.w[11], 0, [0]]]]]};
  const score = AynVerifier.predict(vector, .6, head);
  assert.equal(compare(projected, 'v3', score - 1e-8).tp, 1);
  assert.equal(compare(projected, 'v3', score + 1e-8).tp, 0);
});

test('all three settings reproduce all 96 recorded rows', () => {
  const expected = read('results/counts.csv').trim().split(/\r?\n/).slice(1);
  assert.equal(expected.length, 96);
  assert.equal(snapshot.images.length, 96);
  assert.equal(snapshot.images.reduce((n, [, boxes]) => n + boxes.length, 0), 190);
  const reports = ['stock', 'adjusted', 'v3'].map(key => compare(snapshot, key));
  expected.forEach((line, i) => {
    const actual = [i + 1, snapshot.images[i][0]];
    for (const report of reports) actual.push(report.rows[i].hits.length, report.rows[i].extra);
    assert.equal(actual.join(','), line);
  });
  assert.deepEqual(reports.map(x => [x.tp, x.fp, x.fn]), [[93, 23, 147], [96, 35, 144], [99, 23, 141]]);
  assert.deepEqual(paired(reports[0], reports[2]), {shared: 92, gained: 7, lost: 1, neither: 140});
  assert.equal(graphic(snapshot, 'v3', head.cut), read('results/comparison.svg'));
});

test('inclusive thresholds, one-to-one assignment and ignored crowd detections', () => {
  const sample = {...snapshot, images: [[2, [
    [.2, 0, 0, [0]], [.7, 0, 0, [0, 1]], [.3, 0, 1, []], [.5, 0, 0, [0, 1]]
  ]]]};
  assert.equal(compare(sample, 'stock', .5).tp, 2);
  assert.equal(compare(sample, 'stock', .2).fp, 1);
  assert.equal(compare(sample, 'stock', 1).precision, null);
  assert.throws(() => compare(sample, 'unknown', .3));
  assert.throws(() => compare(sample, 'v3', -1));
});

test('the offline page starts, switches models, sweeps and resets', () => {
  const html = read('index.html');
  const elements = new Map([...html.matchAll(/id="(.*?)"/g)].map(([, id]) => [id, {}]));
  const get = id => elements.get(id);
  get('method').value = 'v3';
  const context = vm.createContext({document: {getElementById: get}});
  for (const [, file, code] of html.matchAll(/<script(?: src="([^"]+)")?>([\s\S]*?)<\/script>/g)) {
    vm.runInContext(file ? read(file) : code, context);
  }
  assert.equal(get('chart').innerHTML, read('results/comparison.svg'));
  assert.equal(get('f1').textContent, '54.70%');
  get('method').value = 'stock';
  get('method').onchange();
  assert.equal(get('tp').textContent, 93);
  get('cut').value = '1';
  get('cut').oninput();
  assert.equal(get('tp').textContent, 0);
  assert.equal(get('precision').textContent, '—');
  get('reset').onclick();
  assert.equal(get('f1').textContent, '52.25%');
});
