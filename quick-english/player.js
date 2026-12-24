(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const categories = {
    all: ['ALL', '全カテゴリー', 'grid'],
    reaction: ['REACTION', 'リアクション', 'bolt'],
    daily: ['DAILY LIFE', '日常生活', 'sun'],
    feelings: ['FEELINGS', '気持ち', 'heart'],
    school: ['SCHOOL', '学校生活', 'book'],
    friends: ['FRIENDS', '友達との会話', 'people'],
    questions: ['QUESTIONS', '質問', 'question'],
    requests: ['REQUESTS', 'お願い', 'hand'],
    conversation: ['CONVERSATION', '会話をつなぐ表現', 'talk']
  };
  const themes = {alpine:'ALPINE', forest:'FOREST', city:'NIGHT CITY', sunset:'SUNSET', random:'ランダム'};
  const icons = {
    play:'M6 4 20 12 6 20Z', pause:'M8 5v14M16 5v14',
    next:'M5 5 16 12 5 19ZM19 5v14', previous:'M19 5 8 12 19 19ZM5 5v14',
    replay:'M3 11a9 9 0 1 1 2 7M3 4v7h7M11 8l5 4-5 4Z',
    close:'M5 5l14 14M5 19 19 5', right:'m9 5 7 7-7 7',
    expand:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
    shrink:'M9 3v6H3m18 0h-6V3m0 18v-6h6M3 15h6v6',
    sound:'M3 9h4l5-5v16l-5-5H3ZM16 8q4 4 0 8m3-11q6 7 0 14',
    muted:'M3 9h4l5-5v16l-5-5H3ZM16 9l6 6m0-6-6 6',
    settings:'M3 7h3m5 0h10M3 17h10m5 0h3M6 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M13 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0',
    layers:'m12 3 10 5-10 5L2 8Zm-10 9 10 5 10-5M2 16l10 5 10-5',
    image:'M3 4h18v16H3Zm0 12 6-6 6 6 3-3 3 3M15 8h1',
    clock:'M12 3a9 9 0 1 0 .01 0M12 7v5l4 2',
    star:'m12 2 3 6.5 7 1-5 5 1.2 7L12 18l-6.2 3.5 1.2-7-5-5 7-1Z',
    shuffle:'M3 6h2c6 0 7 12 13 12h3m-3-3 3 3-3 3M3 18h2q3 0 5-4m4-5q1-3 4-3h3m-3-3 3 3-3 3',
    grid:'M3 3h7v7H3Zm11 0h7v7h-7ZM3 14h7v7H3Zm11 0h7v7h-7Z',
    bolt:'M14 2 4 14h7l-1 8 10-12h-7Z',
    sun:'M12 7a5 5 0 1 0 .01 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
    heart:'M12 21 4 13C-3 5 7 0 12 7c5-7 15-2 8 6Z',
    book:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
    people:'M9 4a4 4 0 1 0 .01 0M2 20q0-6 7-6t7 6M16 5q6 3 0 6m2 4q4 1 4 5',
    question:'M12 2a10 10 0 1 0 .01 0M9 9a3 3 0 1 1 5 2l-2 2v1m0 3h.01',
    hand:'M2 15h5l3 2h5a2 2 0 0 0-2-3h-2m4 3 5-3q3 0 1 3l-7 4H9l-4-2H2M12 11C0 4 10 0 12 5c2-5 12-1 0 6Z',
    talk:'M4 4h16q2 0 2 2v10q0 2-2 2H9l-6 4v-4q-1 0-1-2V6q0-2 2-2ZM7 9h10M7 13h6'
  };
  function icon(el, key) {
    // Only local path constants enter the SVG markup.
    el.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + icons[key] + '"/></svg>';
  }
  document.querySelectorAll('[data-icon]').forEach(el => icon(el, el.dataset.icon));
  document.querySelectorAll('[data-wave]').forEach(el => {
    for (const h of [4,9,6,16,23,11,6,13,7,3]) {
      const bar = document.createElement('i');
      bar.style.height = h + 'px';
      el.append(bar);
    }
  });
  function add(parent, tag, text = '') {
    const el = document.createElement(tag);
    el.textContent = text;
    parent.append(el);
    return el;
  }
  function pressed(el, value) { el.setAttribute('aria-pressed', String(value)); }
  let toastTimer;
  function toast(message) {
    clearTimeout(toastTimer);
    $('toast').textContent = message;
    toastTimer = setTimeout(() => { $('toast').textContent = ''; }, 3500);
  }

  const storageKey = 'yoshi.quick-english.v1';
  let saved;
  try { saved = JSON.parse(localStorage.getItem(storageKey)); } catch {}
  const settings = {category:'all', count:10, seconds:10, theme:'alpine', shuffle:true, starred:false, sound:true};
  const choices = {category:Object.keys(categories), count:[10,20,30], seconds:[5,10,'unlimited'], theme:Object.keys(themes)};
  for (const key of Object.keys(settings)) {
    if ((choices[key] || [true,false]).includes(saved?.settings?.[key])) settings[key] = saved.settings[key];
  }
  const stars = new Set(Array.isArray(saved?.stars) ? saved.stars : []);
  function save() {
    try { localStorage.setItem(storageKey, JSON.stringify({settings, stars:[...stars]})); }
    catch { toast('保存できないため、この画面を開いている間だけ有効です。'); }
  }
  let rows = [], batch = [], index = 0;
  const pool = () => QuickEnglish.select(rows, settings, stars);
  const voice = QuickEnglish.speech(window.speechSynthesis, window.SpeechSynthesisUtterance,
    () => {
      settings.sound = false;
      refresh();
      toast('音声を再生できません。音声ボタンで再試行できます。');
    },
    playing => document.body.classList.toggle('speaking', playing));
  if (!voice.available) $('sound').disabled = true;
  const game = QuickEnglish.session({ settings, audio:voice, render, complete });
  function setTheme() {
    const actual = settings.theme === 'random'
      ? QuickEnglish.shuffle(choices.theme.filter(t => t !== 'random' && t !== $('scenery').dataset.theme))[0]
      : settings.theme;
    $('scenery').dataset.theme = actual;
  }
  function display(screen) {
    document.body.dataset.screen = screen;
    for (const id of ['setup','training','result']) $(id).hidden = screen !== id;
    $('options').hidden = screen !== 'training';
    window.scrollTo(0,0);
    $(screen).tabIndex = -1;
    $(screen).focus({preventScroll:true});
  }
  function refresh() {
    const size = pool().length;
    const [,title,symbol] = categories[settings.category];
    $('categoryLabel').textContent = title;
    icon($('categoryIcon'),symbol);
    $('pool').textContent = size + ' 件';
    $('start').disabled = !size;
    if (rows.length) {
      $('notice').textContent = !size ? '対象がありません。カテゴリーを変えるか「お気に入りのみ」を解除してください。'
        : size < settings.count ? 'お気に入りの ' + size + ' 件で練習します。' : '';
    }
    for (const id of ['starred','shuffle']) pressed($(id),settings[id]);
    document.querySelectorAll('button[data-key]').forEach(el => pressed(el, String(settings[el.dataset.key]) === el.value));
    const enabled = voice.available && settings.sound;
    pressed($('sound'), enabled);
    icon($('sound'),enabled ? 'sound':'muted');
    $('sound').title = voice.available ? '英語音声 ' + (enabled ? 'ON' : 'OFF') : 'このブラウザでは音声を利用できません';
  }
  function createChoices(id, key, label) {
    for (const value of choices[key]) {
      const button = add($(id),'button');
      button.dataset.key = key;
      button.value = value;
      label(button,value);
      button.onclick = () => {
        if (key === 'seconds') game.setSeconds(value);
        else settings[key] = value;
        if (key === 'theme') setTheme();
        if (key === 'category') $('picker').close();
        save();
        refresh();
      };
    }
  }
  createChoices('categories','category',(el,id) => {
    const [en,ja,symbol] = categories[id];
    icon(el,symbol);
    add(el,'strong',en);
    add(el,'span',ja);
  });
  createChoices('count','count',(el,n) => { el.textContent = n + '問'; });
  for (const id of ['seconds','liveSeconds']) createChoices(id,'seconds',(el,n) => {
    el.textContent = n === 'unlimited' ? '無制限' : n + '秒';
  });
  for (const id of ['themes','liveThemes']) createChoices(id,'theme',(el,t) => {
    if (t === 'random') icon(el,'shuffle');
    else el.dataset.theme = t;
    add(el,'span',themes[t]);
  });
  $('category').onclick = () => $('picker').showModal();
  for (const id of ['starred','shuffle']) $(id).onclick = () => {
    settings[id] = !settings[id];
    save();
    refresh();
  };
  function starButton(el,row) {
    const active = stars.has(row.id);
    pressed(el,active);
    el.title = active ? 'お気に入りから解除' : 'お気に入りに登録';
    el.onclick = () => {
      if (active) stars.delete(row.id); else stars.add(row.id);
      starButton(el,row);
      save();
      refresh();
    };
  }
  function render(state) {
    const { row, phase, paused, remaining, duration } = state;
    index = state.index;
    const prompt = phase === 'prompt';
    $('training').dataset.phase = phase;
    $('training').classList.toggle('paused', paused);
    $('number').textContent = String(index+1).padStart(2,'0');
    $('total').textContent = String(batch.length).padStart(2,'0');
    $('topic').textContent = categories[row.category][0];
    $('track').style.setProperty('--progress', (index+1)/batch.length*100 + '%');
    $('phase').textContent = paused ? 'PAUSED' : { prompt:'SPEAK', flash:'LISTEN', repeat:'REPEAT' }[phase];
    $('think').hidden = !prompt;
    // Reveal the learning notes with the first answer, not after the first reading.
    // Keep them visible in repeat without hiding or reanimating them.
    $('waveform').hidden = prompt;
    $('hint').hidden = prompt;
    $('note').textContent = prompt ? '' : row.note;
    $('similar').textContent = !prompt && row.similar ? '＝ ' + row.similar : '';
    $('reveal').style.visibility = prompt ? 'visible' : 'hidden';
    $('previous').disabled = index === 0;
    $('replay').disabled = prompt || !voice.available;
    $('pause').setAttribute('aria-label', paused ? '再開' : '一時停止');
    icon($('pause'),paused ? 'play' : 'pause');
    starButton($('star'),row);
    if ($('phrase').dataset.id !== row.id || $('english').hidden !== prompt) {
      $('phrase').dataset.id = row.id;
      $('english').hidden = prompt;
      $('english').textContent = prompt ? '' : row.en;
      $('japanese').textContent = row.ja;
      if (prompt) {
        $('japanese').getAnimations().forEach(a => a.cancel());
        if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
          $('japanese').animate([{opacity:0,transform:'translateY(8px)'},{opacity:1,transform:'none'}],220);
      }
    }
    const bar = $('timeFill');
    const manual = prompt && duration === Infinity;
    $('timer').hidden = manual;
    $('manualHint').hidden = !manual;
    $('timedHint').hidden = manual;
    bar.style.transition = 'none';
    if (!prompt || manual) return;
    bar.style.transform = 'scaleX(' + remaining/duration + ')';
    if (!paused) {
      bar.getBoundingClientRect();
      bar.style.transition = 'transform ' + remaining + 'ms linear';
      bar.style.transform = 'scaleX(0)';
    }
  }

  function begin(items) {
    if (!items.length) { setup(); return; }
    if (settings.sound) {
      if (voice.available) voice.prime();
      else toast('このブラウザでは音声なしで練習できます。');
    }
    batch = items;
    setTheme();
    display('training');
    game.start(batch);
  }
  function complete(items) {
    $('finished').textContent = items.length;
    $('fresh').disabled = !pool().some(row => !items.includes(row));
    display('result');
  }
  function setup() {
    game.stop();
    refresh();
    display('setup');
  }
  $('start').onclick = () => begin(QuickEnglish.deal(pool(),settings));
  $('again').onclick = () => begin(batch);
  $('fresh').onclick = () => begin(QuickEnglish.deal(pool(),settings,batch));
  $('restart').onclick = setup;
  $('previous').onclick = game.previous;
  $('next').onclick = game.next;
  $('reveal').onclick = game.reveal;
  $('pause').onclick = () => game.isPaused() ? game.resume() : game.pause();
  $('sound').onclick = () => {
    if (!settings.sound) voice.prime();
    game.setSound(!settings.sound);
    save();
    refresh();
  };
  $('replay').onclick = () => {
    if (!settings.sound) { voice.prime(); settings.sound = true; save(); refresh(); }
    game.replay();
  };
  $('review').onclick = () => {
    $('rows').replaceChildren();
    for (const row of batch) {
      const line = add($('rows'),'div');
      const text = add(line,'div');
      add(text,'strong',row.en).lang = 'en';
      add(text,'p',row.ja);
      add(text,'small',row.note);
      if (row.similar) add(text,'small','＝ ' + row.similar);
      const play = add(line,'button');
      icon(play,'sound');
      play.setAttribute('aria-label',row.en+' を聞く');
      play.disabled = !voice.available;
      play.onclick = () => { voice.prime(); voice.play(row); };
      const star = add(line,'button');
      icon(star,'star');
      star.setAttribute('aria-label',row.en+' をお気に入り');
      starButton(star,row);
    }
    $('list').showModal();
  };
  $('list').onclose = () => {
    voice.cancel();
    $('fresh').disabled = !pool().some(row => !batch.includes(row));
  };

  let resumeOnClose = false;
  function interrupt(id) {
    resumeOnClose = !game.isPaused();
    game.pause();
    voice.cancel();
    $(id).showModal();
  }
  $('options').onclick = () => interrupt('settings');
  $('apply').onclick = () => $('settings').close();
  $('exit').onclick = () => interrupt('leave');
  $('stay').onclick = () => $('leave').close();
  $('end').onclick = () => { resumeOnClose = false; $('leave').close(); setup(); };
  for (const id of ['settings','leave']) $(id).onclose = () => {
    if (resumeOnClose && !document.hidden) game.resume();
    resumeOnClose = false;
  };
  function background() {
    resumeOnClose = false;
    game.pause();
    voice.cancel();
    clearTimeout(toastTimer);
    $('toast').textContent = '';
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) background(); });
  window.addEventListener('pagehide',background);
  document.addEventListener('keydown',e => {
    if (e.repeat || !game.active() || document.querySelector('dialog[open]') || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowLeft') game.previous();
    else if (e.key === 'ArrowRight') game.next();
    else if (e.code === 'Space' && !e.target.closest('button,a')) $('pause').click();
    else if (e.key === 'Enter' && !e.target.closest('button,a')) game.reveal();
    else return;
    e.preventDefault();
  });
  const full = $('fullscreen');
  const nativeFull = document.fullscreenEnabled && document.documentElement.requestFullscreen;
  function updateFull() {
    const active = Boolean(document.fullscreenElement || document.body.classList.contains('focus-mode'));
    icon(full,active ? 'shrink' : 'expand');
    full.setAttribute('aria-label',active ? '全画面を解除' : '全画面表示');
  }
  document.addEventListener('fullscreenchange',updateFull);
  full.onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (nativeFull) await document.documentElement.requestFullscreen();
      else {
        document.body.classList.toggle('focus-mode');
        updateFull();
        if (document.body.classList.contains('focus-mode')) toast('全画面非対応のため、表示を広げました。');
      }
    } catch { toast('この環境では全画面表示を利用できません。'); }
  };
  setTheme();
  refresh();
  fetch('./quick-english/phrases.json').then(response => {
    if (!response.ok) throw Error('phrases');
    return response.json();
  }).then(data => {
    rows = data;
    refresh();
  }).catch(() => { $('notice').textContent = '読み込めませんでした。通信を確認し、再読み込みしてください。'; });
})();
