// Presentation only. Never persist a score or inspect the question / answer data.
(() => {
  'use strict';
  const screens = new WeakMap();
  const template = document.createElement('template');
  template.innerHTML = `
    <div class="battle-strip">
      <div class="battle-brand">
        <svg aria-hidden="true" viewBox="0 0 40 26"><path fill="currentColor" d="M0 23 12 6l4 6L25 0l15 23H13L25 6l-1 7 9 6-8-1-4 5H9l4-7-2-3-6 10Z"/></svg>
        <b>Yoshi<span>.Lab</span></b><i>BATTLE HUD</i>
      </div>
      <div class="battle-combo"><svg aria-hidden="true" viewBox="0 0 16 20"><path fill="currentColor" d="M8 0h7L9 8h6L2 20l4-9H0Z"/></svg>COMBO <b></b></div>
    </div>
    <div class="battle-heading">
      <div><div class="battle-context"></div><strong class="battle-mode"></strong></div>
      <div class="battle-count"><span>QUESTION</span><b></b> / <em></em></div>
    </div>
    <div class="battle-track" role="progressbar" aria-label="問題の進捗" aria-valuemin="0"><div></div></div>
    <div class="battle-stats">
      <div><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M21 11v1a9 9 0 1 1-5-8M7 11l5 5L22 4"/></svg><div><small>正解数</small><b></b></div></div>
      <div><svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="11" cy="13" r="9"/><circle cx="11" cy="13" r="4"/><path d="m11 13 11-11m-5 1v4h4"/></svg><div><small>正答率</small><b></b></div></div>
      <div><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 7 12 2l9 5v10l-9 5-9-5ZM12 6l4 6-4 6-4-6Z"/></svg><div><small>SESSION XP</small><b></b></div></div>
    </div>`;

  function render(node, state) {
    const {n, size, mode, context, combo, answered, right, xp, pair, ungraded} = state;
    const find = s => node.querySelector('.battle-' + s);
    find('context').textContent = context;
    find('mode').textContent = mode;
    find('combo b').textContent = ungraded ? '—' : combo;
    find('count b').textContent = String(n).padStart(2,'0');
    find('count em').textContent = String(size).padStart(2,'0');
    const track = find('track');
    track.setAttribute('aria-valuenow', n);
    track.setAttribute('aria-valuemax', size);
    track.style.setProperty('--segments', Math.min(size, 32));
    track.firstElementChild.style.width = (100 * n / size) + '%';
    const stats = find('stats');
    stats.hidden = !!pair;
    const [score, rate, points] = stats.querySelectorAll('b');
    score.textContent = ungraded ? '—' : right + ' / ' + answered;
    rate.textContent = !answered || ungraded ? '—' : Math.round(100 * right / answered) + '%';
    points.textContent = typeof xp === 'number' ? '+' + xp + ' 予定' : xp;
  }

  function open(id, options) {
    const root = document.getElementById(id);
    let node = root.querySelector(':scope > .battle-head');
    if (!node) {
      root.classList.add('battle');
      node = document.createElement('div');
      node.className = 'battle-head';
      node.append(template.content.cloneNode(true));
      root.prepend(node);
    }
    root.classList.remove("battle-finished");
    const previous = screens.get(root);
    const state = {right:0, answered:0, combo:0, xp:'対象外',
      ...(options.n === 1 && !options.resume ? {} : previous), judged:false, ...options};
    screens.set(root, state);
    root.dataset.verdict = options.verdict || '';
    render(node, state);
  }

  function judge(id, ok, xp) {
    const root = document.getElementById(id);
    const state = screens.get(root);
    if (!state || typeof ok !== 'boolean' || state.judged) return;
    state.judged = true;
    state.answered++;
    if (ok) state.right++;
    state.combo = ok ? state.combo + 1 : 0;
    root.dataset.verdict = ok ? 'correct' : 'incorrect';
    const node = root.querySelector('.battle-head');
    if (xp !== undefined) {
      state.xp = '確認中';
      // An estimate can resolve after advancing or starting another set.
      const pending = state.pending = {};
      Promise.resolve(xp).catch(() => '確認不可').then(value => {
        const active = screens.get(root);
        if (active?.pending !== pending) return;
        active.xp = value;
        render(node, active);
      });
    }
    render(node, state);
  }
  function review(id, count) {
    const root = document.getElementById(id);
    const state = screens.get(root);
    if (!state || !count) return;
    state.answered++;
    state.combo = 0;
    render(root.querySelector('.battle-head'), state);
  }

  function finish(id) {
    const root = document.getElementById(id);
    if (!screens.has(root)) return;
    root.classList.add('battle-finished');
    root.dataset.verdict = '';
  }

  function close(id) {
    const root = document.getElementById(id);
    screens.delete(root);
    root.querySelector(':scope > .battle-head')?.remove();
    root.classList.remove('battle', 'battle-finished');
    delete root.dataset.verdict;
  }
  window.YoshiBattle = {open, judge, review, finish, close};
})();
