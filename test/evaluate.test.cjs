'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const modulePath = path.join(__dirname, '../app/evaluate.js');
const {score} = require(modulePath);
const browser = {window:{}};
vm.runInNewContext(fs.readFileSync(modulePath,'utf8'), browser);
assert.equal(typeof browser.window.AynEval.score,'function');
const enter = t => ({type:'enter', t});
const placed = t => ({type:'placed', t});
const near = (a,b,epsilon=1e-10) => assert.ok(Math.abs(a-b)<epsilon, a + ' vs ' + b);
const empty = score([], [], [], 30);
assert.equal(empty.overall.precision,null);
assert.equal(empty.overall.f1,null);
assert.equal(empty.overall.wilsonLow,null);
assert.equal(empty.placed.observedRecall,null);
assert.equal(empty.enter.falseAlertsPerHour,0);
assert.equal(empty.coverage,1);

const truth = Object.freeze([placed(10),enter(3),enter(8),enter(5)].map(o=>Object.freeze(o)));
const predicted = Object.freeze([enter(5),enter(3.01),enter(5.1),enter(7.8),placed(14),placed(4)].map(o=>Object.freeze(o)));
const report = score(truth,predicted,[],3600);
assert.deepEqual(report.matches.map(x => [x.truthIndex,x.alertIndex]),[[1,1],[3,0],[2,3],[0,4]]);
assert.deepEqual(report.unmatchedAlerts.map(x => x.reason),['unmatched','duplicate']);
assert.equal(report.overall.tp,4);
assert.equal(report.overall.duplicates,1);
assert.equal(report.overall.fp,2);
assert.equal(report.overall.falseAlertsPerHour,2);
assert.equal(report.overall.delayP95Seconds,4);
near(report.overall.precision,4/6);
near(report.overall.f1,.8);
near(report.enter.precision,.75);
near(report.placed.precision,.5);
assert.deepEqual(JSON.parse(JSON.stringify(browser.window.AynEval.score(truth,predicted,[],3600))),report);

for (const t of [2.8,5]) assert.equal(score([enter(3)],[enter(t)],[],10).overall.tp,1);
for (const t of [2.799,5.001]) assert.equal(score([enter(3)],[enter(t)],[],10).overall.tp,0);
assert.equal(score([placed(3)],[enter(3)],[],10).overall.tp,0);
assert.equal(score([placed(3)],[placed(7.01)],[],10).overall.tp,0);
assert.equal(score([enter(4),enter(4.1)],[enter(4.09),enter(4.2)],[],10).overall.tp,2);
assert.equal(score([enter(4),enter(4.1)],[enter(4.09)],[],10).overall.fn,1);
assert.equal(score([enter(4)],[enter(4),enter(4),enter(4.2)],[],10).overall.duplicates,2);
const silent=score([placed(2)],[],[],10);
assert.equal(silent.placed.f1,0);
assert.equal(silent.placed.precision,null);
assert.equal(silent.placed.recall,0);
assert.equal(silent.placed.wilsonLow,0);
const gaps=Object.freeze([{start:4,end:7},{start:3,end:5},{start:-3,end:0.5},{start:7,end:8},{start:20,end:40},{start:2,end:2}].map(o=>Object.freeze(o)));
const missed = score([enter(.5),enter(3),placed(5),enter(8),enter(10)],[enter(.6),placed(6),enter(8)],gaps,30);
assert.deepEqual(missed.gaps,[{start:0,end:.5},{start:3,end:8},{start:20,end:30}]);
near(missed.coverage,14.5/30);
assert.equal(missed.overall.offlineAlerts,1);
assert.equal(missed.overall.coverageMisses,2);
assert.equal(missed.overall.detectorMisses,1);
near(missed.overall.systemRecall,2/5);
near(missed.overall.observedRecall,2/3);
assert.equal(missed.overall.fp,1);
assert.equal(missed.overall.fn,3);
assert.equal(missed.placed.observedRecall,null);
assert.equal(score([enter(1)],[enter(1.5)],[{start:1.1,end:1.2}],10).overall.tp,0);
const offline=score([placed(0)],[],[{start:-5,end:100}],10);
assert.equal(offline.overall.observedRecall,null);
assert.equal(offline.overall.systemRecall,0);
assert.equal(offline.overall.falseAlertsPerHour,null);
assert.equal(offline.coverage,0);
for(const n of [56,57,60]){
 const entries = Array.from({length:60},(_,i)=>enter(3*i));
 const r=score(entries,entries.slice(0,n),[],200);
 assert.equal(r.enter.wilsonLow>=.85,n>=57);
 if(n===60)assert.equal(r.enter.wilsonHigh,1);
}
for (const args of [
 [[],[],[],0], [[],[],[],NaN], [[enter(-.01)],[],[],10], [[],[placed(11)],[],10],
 [[enter('1')],[],[],10], [[{type:'exit',t:1}],[],[],10], [null,[],[],10],
 [[],[],[{start:2,end:1}],10],[[],[],[{start:1,end:Infinity}],10]
]) assert.throws(()=>score(...args));

// Verify maximum cardinality on unsorted examples against an independent
// augmenting-path bipartite matching implementation.
let seed=923;
const rnd=()=> (seed = (Math.imul(seed,1664525) + 1013904223)>>>0)/2**32;
const segment=t=>t>=3&&t<4?-1:t<3?0:1;
function optimum(a,b) {
 const used=new Map();
 function visit(i,seen){
   if(segment(a[i].t)<0)return false;
   for(let j=0;j<b.length;j++){
     if(seen.has(j)||a[i].type!==b[j].type||segment(a[i].t)!==segment(b[j].t))continue;
     const dt=Math.round((b[j].t-a[i].t)*10);
     if(dt< -2||dt>(a[i].type==='enter'?20:40))continue;
     seen.add(j);
     if(!used.has(j)||visit(used.get(j),seen)){used.set(j,i);return true}
   }
   return false;
 }
 for(let i=0;i<a.length;i++)visit(i,new Set());
 return used.size;
}
const randomEvents=()=>Array.from({length:Math.floor(rnd()*15)},()=> (rnd()<.6?enter:placed)(Math.floor(rnd()*100)/10));
for(let i=0;i<500;i++){
 const a=randomEvents(),b=randomEvents(),r=score(a,b,[{start:3,end:4}],10);
 assert.equal(r.overall.tp,optimum(a,b));
 assert.equal(r.overall.tp+r.overall.fp,b.length);
 assert.equal(r.overall.tp+r.overall.fn,a.length);
 assert.equal(r.overall.detectorMisses+r.overall.coverageMisses,r.overall.fn);
 assert.equal(r.overall.coverageMisses,a.filter(e=>segment(e.t)<0).length);
 assert.equal(r.overall.tp,r.enter.tp+r.placed.tp);
 assert.equal(new Set(r.matches.map(m=>m.truthIndex)).size,r.matches.length);
 assert.equal(new Set(r.matches.map(m=>m.alertIndex)).size,r.matches.length);
}
console.log('AynEval passed browser, Node, coverage, timing, Wilson and 500 randomized matching checks.');
