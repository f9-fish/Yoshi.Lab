/* One session, one clock. Speech finishes independently of the minimum display time. */
const QuickEnglish = (() => {
  function shuffle(rows, random = Math.random) {
    const items = rows.slice();
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
  }

  function select(rows, settings, stars) {
    return rows.filter(row => (settings.category === 'all' || row.category === settings.category)
      && (!settings.starred || stars.has(row.id)));
  }

  function deal(pool, settings, previous = []) {
    const used = new Set(previous.map(row => row.id));
    const items = settings.shuffle ? shuffle(pool) : pool;
    // Prefer unseen phrases. If the pool is small, include each remaining ID at most once.
    return [...items.filter(row => !used.has(row.id)), ...items.filter(row => used.has(row.id))]
      .slice(0, settings.count);
  }

  function speech(synth, Utterance, notify, speaking) {
    let current = null, watchdog, primed = false, blocked = false;
    const available = Boolean(synth?.speak && synth.cancel && Utterance);
    function cancel() {
      clearTimeout(watchdog);
      if (!current) return;
      current = null;
      speaking(false);
      try { synth.cancel(); } catch {}
    }
    function prime() {
      blocked = false;
      // Establish user activation on touch devices without giving away the first answer.
      if (!available || primed) return;
      primed = true;
      try {
        const unlock = new Utterance(' ');
        unlock.volume = 0;
        unlock.lang = 'en-US';
        current = unlock;
        synth.speak(unlock);
      } catch { cancel(); }
    }
    function play(row, done = () => {}) {
      cancel();
      if (!available || blocked) { done(); return; }
      let u;
      function finish(failed) {
        if (current !== u) return;
        clearTimeout(watchdog);
        current = null;
        speaking(false);
        if (failed) {
          blocked = true;
          try { synth.cancel(); } catch {}
          notify();
        }
        done();
      }
      try {
        u = new Utterance(row.en);
        current = u;
        u.lang = row.audio.lang;
        const voices = synth.getVoices?.().filter(v => /^en[-_]/i.test(v.lang)) || [];
        const local = voices.filter(v => v.lang.replace('_', '-') === u.lang);
        const voice = local.find(v => /natural|premium|enhanced/i.test(v.name)) || local[0] || voices[0];
        if (voice) u.voice = voice;
        u.rate = 1;
        u.onstart = () => {
          if (current !== u) return;
          speaking(true);
          clearTimeout(watchdog);
          watchdog = setTimeout(() => finish(true), Math.max(12000, row.en.length * 400));
        };
        u.onend = () => finish(false);
        u.onerror = () => finish(true);
        // Some mobile engines never report blocked playback or a missing end event.
        watchdog = setTimeout(() => finish(true), 5000);
        synth.speak(u);
      } catch { current = u; finish(true); }
    }
    return { available, prime, play, cancel };
  }

  function session({ settings, audio, render, complete, now = () => performance.now() }) {
    let items, index, phase = 'idle', paused, timer, deadline, remaining, duration;
    let waiting, voiceTurn = 0;
    const active = () => phase !== 'idle';
    function silence() {
      voiceTurn++;
      waiting = false;
      audio.cancel();
    }
    function stop() {
      clearTimeout(timer);
      silence();
      phase = 'idle';
    }
    function snapshot() {
      return { items, index, phase, paused, remaining, duration, row: items[index] };
    }
    function advance() {
      if (!active() || paused || waiting || remaining > 0) return;
      if (phase === 'prompt') enter('flash');
      else if (phase === 'flash') enter('repeat');
      else next();
    }
    function schedule() {
      deadline = now() + remaining;
      // A manual prompt stays open across pause/resume without scheduling a timeout.
      if (remaining === Infinity) return;
      timer = setTimeout(() => { remaining = 0; advance(); }, remaining);
    }
    function speak() {
      silence();
      if (!settings.sound) return;
      waiting = true;
      const turn = voiceTurn;
      audio.play(items[index], () => {
        if (turn !== voiceTurn) return;
        waiting = false;
        // Leave time for the learner to repeat even after a slow voice or a late replay.
        if (phase === 'repeat' && !paused && deadline - now() < 1400) {
          clearTimeout(timer);
          remaining = 1400;
          schedule();
        }
        advance();
      });
    }
    function enter(name) {
      clearTimeout(timer);
      silence();
      phase = name;
      const length = items[index].en.split(/\s+/).length;
      const wait = settings.seconds === 'unlimited' ? Infinity : settings.seconds * 1000;
      duration = remaining = name === 'prompt' ? wait
        : name === 'flash' ? Math.max(2100, length * 420) : Math.max(3300, length * 590);
      render(snapshot());
      if (!paused) {
        schedule();
        if (phase !== 'prompt') speak();
      }
    }
    function start(rows) {
      if (!rows.length) return;
      items = rows.slice();
      index = 0;
      paused = false;
      enter('prompt');
    }
    function next() {
      if (!active()) return;
      if (++index < items.length) enter('prompt');
      else { stop(); complete(items); }
    }
    function pause() {
      if (!active() || paused) return;
      paused = true;
      clearTimeout(timer);
      remaining = Math.max(0, deadline - now());
      silence();
      render(snapshot());
    }
    function resume() {
      if (!active() || !paused) return;
      paused = false;
      silence();
      render(snapshot());
      schedule();
      if (phase !== 'prompt') speak();
    }
    function setSound(enabled) {
      settings.sound = enabled;
      if (!active()) return;
      if (enabled && phase !== 'prompt' && !paused) speak();
      else { silence(); advance(); }
    }
    function replay() {
      if (!active() || phase === 'prompt') return;
      if (!paused) {
        clearTimeout(timer);
        remaining = duration;
        schedule();
      }
      speak();
    }
    function setSeconds(seconds) {
      settings.seconds = seconds;
      if (phase === 'prompt') enter('prompt');
    }
    return { start, next, stop, active, pause, resume, replay, setSound, setSeconds,
      isPaused: () => paused,
      previous() { if (active() && index > 0) { index--; enter('prompt'); } },
      reveal() { if (phase === 'prompt') enter('flash'); }
    };
  }
  return { shuffle, select, deal, speech, session };
})();
if (typeof module !== 'undefined') module.exports = QuickEnglish;
