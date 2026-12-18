const assert = require('node:assert/strict');
const AynTracker=require('../app/tracks.js');
const tracker=new AynTracker();
const box=(x,hit=false,y=.4,w=.12,h=.22)=>Object.freeze({x:x-w/2,y:y-h/2,w,h,inZone:hit,score:.91});
const options={dwellMs:500,enterMs:200,enabled:true};
const run=(t,people=[],opts=options)=>tracker.update(Object.freeze(people),t,opts);
const one=(t,inside=true,x=.5,opts=options)=>run(t,[box(x,inside)],opts);
const types=r=>r.events.map(e=>e.type);
const pulse=(t,hit,x,opts)=>types(one(t,hit,x,opts));
const reset=()=>tracker.reset();

assert.deepEqual(run(0),{tracks:[],events:[]});
let r=one(0), s=r.tracks[0];
assert.equal(s.confirmed,false);
assert.equal(s.inside,false);
assert.equal(s.id,1);
assert.equal(s.dwellMs,0);
assert.equal(s.direction,'still');
assert.deepEqual(s.trail,[[.5,.4]]);
assert.deepEqual(r.events,[]);
assert.deepEqual(pulse(50),[]);
assert.deepEqual(pulse(100),['arrive']);
assert.deepEqual(pulse(200),['enter']);
assert.deepEqual(pulse(490),[]);
r=one(510);
assert.deepEqual(r.events,[{type:'dwell',id:1,elapsedMs:510,dwellMs:510}]);
assert.equal(r.tracks[0].dwellAlerted,true);
assert.deepEqual(pulse(750),[]);
assert.deepEqual(pulse(801,false),[]);
assert.deepEqual(pulse(950,true),[]);
assert.deepEqual(pulse(1000,false),[]);
assert.deepEqual(pulse(1379,false),[]);
assert.deepEqual(pulse(1380,false),['exit']);
assert.deepEqual(pulse(1400,true),[]);
assert.deepEqual(pulse(1600,true),['enter']);
assert.deepEqual(pulse(1900,true),['dwell']);
assert.deepEqual(run(2677).events,[]);
assert.deepEqual(types(run(2900)),['lost']);
assert.deepEqual(types(run(4000)),[]);
assert.equal(one(4050).tracks[0].id,2);

reset();
one(100);
assert.deepEqual(run(220),{tracks:[],events:[]});
assert.deepEqual(pulse(350),[]);
assert.deepEqual(pulse(450),['arrive']);
run(520);
assert.deepEqual(pulse(620),[]);
assert.deepEqual(pulse(720),[]);
assert.deepEqual(pulse(820),['enter']);
run(910);
assert.equal(one(1190).tracks[0].dwellMs,200);
assert.deepEqual(pulse(1490),['dwell']);
assert.deepEqual(pulse(1600,false),[]);
assert.deepEqual(types(run(1750)),[]);
assert.deepEqual(pulse(2090,false),[]);
assert.deepEqual(pulse(2160,true),[]);
assert.deepEqual(types(run(3100)),['lost']);

reset();
const inactive={...options,enabled:false};
one(0,true,.5,inactive);
assert.deepEqual(pulse(270,true,.5,inactive),['arrive']);
assert.deepEqual(pulse(520),[]);
assert.deepEqual(pulse(720),['enter']);
s=one(830,true,.5,inactive).tracks[0];
assert.equal(s.inside,false);
assert.equal(s.dwellMs,0);
assert.equal(s.dwellAlerted,false);
assert.deepEqual(pulse(1100),[]);
const fast={enterMs:0,dwellMs:0};
reset();
assert.deepEqual(pulse(0,true,.5,fast),[]);
assert.deepEqual(pulse(90,true,.5,fast),['arrive','enter']);
assert.deepEqual(pulse(390,true,.5,fast),[]);
assert.deepEqual(pulse(900,true,.5,fast),[]);
assert.deepEqual(pulse(960,true,.5,fast),[]);
assert.deepEqual(pulse(0,true,.5,fast),[]);
assert.throws(()=>run(NaN),TypeError);

reset();
for(const offset of [0,.018]){
  const fwd=box(.20),rev=box(.80+offset,true);
  r=run(0,[fwd,rev]);
  assert.equal(r.tracks[0].box,fwd);
  assert.equal(r.tracks[1].box,rev);
  assert.deepEqual(r.tracks.map(t=>t.id),[1,2]);
  const stream=[];
  for (let i=1;i<=12;i++){
    const left=box(.8+offset-.05*i,i<8);
    const right=box(.2+.05*i,i>=5);
    const people=i%2?[left,right]:[right,left];
    r=run(i*100,people);
    // At exact overlap neither box can be identified geometrically.
    const overlap=i===6 && offset===0;
    assert.deepEqual(r.tracks.map(t=>t.box),people);
    if(overlap) assert.deepEqual(r.tracks.map(t=>t.id).sort(),[1,2]);
    else assert.deepEqual(r.tracks.map(t=>t.id),i%2?[2,1]:[1,2]);
    for(const item of r.tracks){
      assert.equal(item.direction,item.id===1?'right':'left');
      if(!overlap) assert.equal(item.box,item.id===1?right:left);
    }
    stream.push(...r.events.map(e=>e.id+e.type));
  }
  assert.deepEqual(stream,['2arrive','1arrive','2enter','2dwell','1enter','1dwell','2exit']);
  if(offset===0) reset();
}
for(let i=0;i<500;i++){
  const x=.8+Math.sin(i)*.002;
  s=one(1300+i*8,false,x).tracks[0];
  assert.equal(s.id,1);
  assert.ok(s.trail.length<=24);
}
assert.equal(s.direction,'still');
s.trail[0][0]=999;
s.box=null;
assert.ok(one(5300,false,.8).tracks[0].trail.every(([x,y])=>x>=0&&x<=1&&y>=0&&y<=1));
reset();
for(let i=0;i<100;i++) s=one(i*8,false,.1+i*.004).tracks[0];
assert.equal(s.direction,'right');
reset();
one(0);
one(100);
let after=one(1100);
assert.equal(after.tracks[0].id,2);
assert.deepEqual(types(after),['lost']);
reset();
r=run(0,[box(.2),box(.8)]);
r=run(105,[box(.82),box(.22)]);
assert.deepEqual(r.tracks.map(t=>t.id),[2,1]);
r=run(180,[box(.03)]);
assert.notEqual(r.tracks[0].id,2);
reset();
one(0);
one(100);
assert.equal(one(150,false,.95).tracks[0].id,2);
for(let i=0;i<200;i++){
  const a=Array.from({length:12},(_,j)=>box((i*17+j*5)%101/100,j%2,((j+3)*i)%100/100));
  const out=run(170+i*20,a);
  assert.equal(new Set(out.tracks.map(t=>t.id)).size,a.length);
  assert.ok(tracker.pool.length<=48);
}
console.log('All tracking, crossing, jitter, dwell, missing-target and memory checks passed.');
