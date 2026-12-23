const { test } = require('node:test');
const assert = require('node:assert/strict');
const { shuffle, select, deal, speech, session } = require('../quick-english/engine.js');
const rows = require('../quick-english/phrases.json');

test('Quick English: stable unique phrases, hints, spoken English and eight complete pools', () => {
  assert.ok(rows.length >= 300);
  assert.equal(new Set(rows.map(r => r.id)).size, rows.length);
  assert.equal(new Set(rows.map(r => r.en.toLowerCase().replace(/[^a-z ]/g, ''))).size, rows.length);
  for (const row of rows) {
    assert.match(row.id, /^qe-[a-z]+-\d+$/);
    assert.ok(row.en.trim() && row.ja.trim() && row.note.trim());
    assert.equal(row.audio.lang, 'en-US');
    if (row.similar != null) assert.ok(row.similar.trim());
  }
  const categories = ['reaction','daily','feelings','school','friends','questions','requests','conversation'];
  assert.deepEqual(new Set(rows.map(r => r.category)), new Set(categories));
  for (const category of categories) {
    const pool = select(rows, {category});
    assert.ok(pool.every(r => r.category === category));
    for (const count of [10,20,30]) {
      const batch = deal(pool, {shuffle:true, count});
      assert.equal(new Set(batch).size, count);
      assert.ok(batch.every(r => pool.includes(r)));
    }
  }
});

test('Quick English: shuffle, fresh batch, favorites and empty intersection', () => {
  const source = rows.slice(0,3);
  assert.deepEqual(shuffle(source, () => 0), [rows[1],rows[2],rows[0]]);
  assert.deepEqual(source, rows.slice(0,3));
  assert.deepEqual(deal(rows, {count:10}, rows.slice(0,10)), rows.slice(10,20));
  const stars = new Set(source.map(r => r.id));
  assert.deepEqual(select(rows, {category:'daily',starred:true}, stars), []);
  const pool = select(rows, {category:'all',starred:true}, stars);
  assert.deepEqual(deal(pool, {count:20}, [rows[0]]), [rows[1],rows[2],rows[0]]);
});

function setup(t, sound = true) {
  t.mock.timers.enable({apis:['setTimeout','Date'], now:0});
  const calls = [], states = [], results = [];
  const game = session({
    settings:{seconds:10, sound}, now:() => Date.now(),
    audio:{cancel(){}, play(row,done) { calls.push({row,done}); }},
    render:s => states.push(s), complete:items => results.push(items)
  });
  game.start(rows.slice(0,2));
  return {game, calls, results, state:() => states.at(-1), tick:ms => t.mock.timers.tick(ms)};
}

test('Quick English: two readings, prompt delay, 15.4 seconds per short phrase and one completion', t => {
  const {game, calls, tick, state, results} = setup(t);
  for (let i = 0; i < 2; i++) {
    tick(9999);
    assert.equal(state().phase, 'prompt');
    assert.equal(calls.length, i*2);
    tick(1);
    assert.equal(state().phase, 'flash');
    assert.equal(calls.at(-1).row, rows[i]);
    calls.at(-1).done();
    tick(2100);
    assert.equal(state().phase, 'repeat');
    assert.equal(calls.length, i*2+2);
    calls.at(-1).done();
    tick(3300);
  }
  assert.equal(game.active(), false);
  game.next();
  tick(30000);
  assert.deepEqual(results, [rows.slice(0,2)]);
});

test('Quick English: slow voice holds both phases and gives time to repeat', t => {
  const {calls, tick, state} = setup(t);
  tick(10000);
  tick(6000);
  assert.equal(state().phase, 'flash');
  calls[0].done();
  tick(7000);
  assert.equal(state().phase, 'repeat');
  calls[1].done();
  tick(1399);
  assert.equal(state().index, 0);
  tick(1);
  assert.equal(state().index, 1);
});

test('Quick English: pause, resume, change wait, early reveal, replay, navigation and late callbacks', t => {
  const {game, calls, tick, state, results} = setup(t);
  tick(1000);
  game.pause();
  tick(60000);
  assert.equal(state().remaining, 9000);
  game.resume();
  tick(8999);
  assert.equal(state().phase, 'prompt');
  game.setSeconds(5);
  tick(4999);
  assert.equal(state().phase, 'prompt');
  game.reveal();
  game.replay();
  tick(4000);
  calls[0].done();
  assert.equal(state().phase, 'flash');
  game.setSound(false);
  assert.equal(state().phase, 'repeat');
  game.next();
  calls[1].done();
  assert.equal(state().index, 1);
  game.previous();
  assert.equal(state().index, 0);
  game.stop();
  tick(60000);
  assert.deepEqual(results, []);
  assert.equal(calls.length, 2);
});

test('Quick English: speech adapter prefers English, cancels superseded audio and handles unresponsive engines', t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const voices = [{lang:'ja-JP'}, {lang:'en-US',name:'Basic'}, {lang:'en-US',name:'Natural'}];
  const spoken = [];
  let done = 0, errors = 0, cancelled = 0;
  const voice = speech({getVoices:()=>voices, speak:u=>spoken.push(u), cancel:()=>cancelled++},
    class { constructor(text) { this.text = text; } }, () => errors++, () => {});
  voice.play(rows[0], () => done++);
  voice.play(rows[1], () => done++);
  assert.equal(cancelled, 1);
  assert.equal(spoken[1].voice, voices[2]);
  assert.equal(spoken[1].text, rows[1].en);
  spoken[0].onend();
  assert.equal(done, 0);
  t.mock.timers.tick(5000);
  assert.equal(errors, 1);
  assert.equal(done, 1);
  spoken[1].onend();
  assert.equal(done, 1);
  const silent = speech(null,null,()=>{},()=>{});
  silent.play(rows[2], () => done++);
  assert.equal(done, 2);
});

test('Quick English: unlimited prompts wait across pause, sound changes and automatic progression', t => {
  const {game, tick, state, calls} = setup(t);
  game.setSeconds('unlimited');
  tick(3600000);
  game.pause();
  game.resume();
  game.setSound(false);
  game.setSound(true);
  tick(3600000);
  assert.equal(state().phase, 'prompt');
  assert.equal(calls.length, 0);
  game.reveal();
  assert.equal(state().phase, 'flash');
  calls[0].done();
  tick(2100);
  assert.equal(state().phase, 'repeat');
  calls[1].done();
  tick(3300);
  tick(3600000);
  assert.equal(state().index, 1);
  assert.equal(state().phase, 'prompt');
  game.setSeconds(5);
  tick(4999);
  assert.equal(state().phase, 'prompt');
  tick(1);
  assert.equal(state().phase, 'flash');
  game.stop();
});
