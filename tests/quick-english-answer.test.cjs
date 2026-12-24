const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const engine = fs.readFileSync(path.join(__dirname, '../quick-english/engine.js'), 'utf8');
const player = fs.readFileSync(path.join(__dirname, '../quick-english/player.js'), 'utf8');
const rows = [
  {id:'qe-reaction-001', category:'reaction', en:'Seriously?', ja:'本当に？', note:'驚いたときに。', similar:'Really?', audio:{lang:'en-US'}},
  {id:'qe-reaction-002', category:'reaction', en:'No way!', ja:'うそでしょ！', note:'信じられないときに。', audio:{lang:'en-US'}},
  {id:'qe-reaction-003', category:'reaction', en:'Fair enough.', ja:'まあ、納得。', note:'理由に一理あると認める。', similar:'I can see your point.', audio:{lang:'en-US'}}
];

function fixture(t, sound = true) {
  t.mock.timers.enable({apis:['setTimeout','Date'],now:0});
  class Node {
    constructor() {
      this.hidden = false;
      this.textContent = '';
      this.dataset = {};
      this.children = [];
      this.style = {setProperty(){}};
      this.classList = {toggle(){}};
    }
    append(n) { this.children.push(n); }
    setAttribute() {}
    getAnimations(){return []}
    animate() {}
    focus() {}
    getBoundingClientRect() {return {}}
  }
  const nodes = new Map();
  const el = id => { if (!nodes.has(id)) nodes.set(id,new Node()); return nodes.get(id); };
  const document = {
    body:el('body'), documentElement:el('documentElement'), getElementById:el,
    createElement:()=>new Node(), querySelectorAll:()=>[], addEventListener(){}
  };
  const atSpeech = [];
  const speechSynthesis = {
    getVoices:()=>[], cancel(){},
    speak(u) {
      if (!u.text.trim()) return;
      // This captures the DOM before the first audible reading can begin.
      atSpeech.push({text:u.text,phase:el('training').dataset.phase,
        en:el('english').textContent, hintHidden:el('hint').hidden,
        note:el('note').textContent, similar:el('similar').textContent,
        waveformHidden:el('waveform').hidden});
      u.onstart?.();
      setTimeout(()=>u.onend?.(),600);
    }
  };
  const context = vm.createContext({
    document, localStorage:{getItem:()=>JSON.stringify({settings:{seconds:5,shuffle:false,sound}}),setItem(){}},
    window:{speechSynthesis,SpeechSynthesisUtterance:class {constructor(text){this.text=text}},scrollTo(){},addEventListener(){}},
    fetch:async()=>({ok:true,json:async()=>rows}),
    performance:{now:()=>Date.now()}, Date, setTimeout, clearTimeout, matchMedia:()=>({matches:true})
  });
  vm.runInContext(engine,context);
  vm.runInContext(player,context);
  const tick = ms => t.mock.timers.tick(ms);
  return { el, atSpeech, tick, start:async()=>{
    // The player loads its phrase data asynchronously.
    for(let i=0;i<8;i++) await Promise.resolve();
    assert.equal(el('start').disabled,false);
    el('start').onclick();
  }};
}
function prompt(el) {
  assert.equal(el('training').dataset.phase,'prompt');
  assert.equal(el('english').hidden,true);
  assert.equal(el('hint').hidden,true);
  assert.equal(el('waveform').hidden,true);
  assert.equal(el('note').textContent,'');
  assert.equal(el('similar').textContent,'');
}
function details(el,row,phase) {
  assert.equal(el('training').dataset.phase,phase);
  assert.equal(el('english').hidden,false);
  assert.equal(el('english').textContent,row.en);
  assert.equal(el('hint').hidden,false);
  assert.equal(el('waveform').hidden,false);
  assert.equal(el('note').textContent,row.note);
  assert.equal(el('similar').textContent,row.similar ? '＝ '+row.similar : '');
}

test('Quick English player: timed reveal paints notes and similar before speech; both stay through repeat and pause',async t=>{
  const {el,atSpeech,tick,start}=fixture(t);
  await start();
  prompt(el);
  tick(5000);
  details(el,rows[0],'flash');
  assert.deepEqual(atSpeech[0],{text:rows[0].en,phase:'flash',en:rows[0].en,hintHidden:false,
    note:rows[0].note,similar:'＝ '+rows[0].similar,waveformHidden:false});
  tick(2100);
  details(el,rows[0],'repeat');
  assert.equal(atSpeech[1].note,rows[0].note);
  assert.equal(atSpeech[1].similar,'＝ '+rows[0].similar);
  el('pause').onclick();
  tick(10000);
  details(el,rows[0],'repeat');
  el('next').onclick();
  prompt(el);
  el('reveal').onclick();
  details(el,rows[1],'flash');
  el('next').onclick();
  prompt(el);
});
test('Quick English player: manually revealed answer includes optional notes even with muted audio; next clears previous row',async t=>{
  const {el,atSpeech,tick,start}=fixture(t,false);
  await start();
  prompt(el);
  el('reveal').onclick();
  details(el,rows[0],'flash');
  tick(2100);
  details(el,rows[0],'repeat');
  el('next').onclick();
  prompt(el);
  el('reveal').onclick();
  details(el,rows[1],'flash');
  assert.equal(atSpeech.length,0);
  el('next').onclick();
  prompt(el);
  el('reveal').onclick();
  details(el,rows[2],'flash');
});
