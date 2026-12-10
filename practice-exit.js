(() => {
 'use strict';
 let dialog;
 function register({snapshot, save, discard = () => {}, controls = '', preserveAfterSave = false}) {
  const token = crypto.randomUUID();
  let armed = false, atBase = false, target, busy = false, attempted = false, bypass = false;
  function arm() {
   if (target || atBase || history.state?.yoshiPracticeExit === token || !snapshot()) return;
   const state = {...history.state, yoshiPracticeExit: null, yoshiPracticeBase: token};
   history.replaceState(state, '');
   history.pushState({...state, yoshiPracticeExit: token}, '');
   armed = true;
  }
  function request(action) {
   const result = snapshot();
   if (!result || bypass) { action('leave'); return; }
   if (target) return;
   target = action;
   attempted = false;
   if (!dialog) {
    dialog = document.createElement('dialog');
    dialog.className = 'practice-exit';
    dialog.setAttribute('aria-labelledby', 'practice-exit-title');
    dialog.innerHTML = `<h2 id="practice-exit-title">学習を終了しますか？</h2>
     <dl><div><dt>解答数</dt><dd></dd></div><div><dt>正解数</dt><dd></dd></div><div><dt>獲得可能XP</dt><dd></dd></div></dl>
     <p role="status"></p>
     <button type="button" data-save>保存して終了する</button>
     <button type="button" data-stay autofocus>学習を続ける</button>
     <button type="button" data-discard>保存せずに終了する</button>`;
    document.body.append(dialog);
   }
   const status = dialog.querySelector('p');
   const saveButton = dialog.querySelector('[data-save]');
   const stay = dialog.querySelector('[data-stay]');
   const leave = dialog.querySelector('[data-discard]');
   const values = dialog.querySelectorAll('dd');
   values[0].textContent = result.total == null ? '—' : result.total + '問';
   values[1].textContent = result.right == null ? '—' : result.right + '問';
   values[2].textContent = result.xp == null ? '確認中' : result.xp + ' XP';
   if (result.preview) Promise.resolve().then(result.preview).then(xp => {
    if (target === action) values[2].textContent = xp + ' XP';
   }, () => { if (target === action) values[2].textContent = '確認できません'; });
   status.textContent = result.note || '';
   saveButton.disabled = !result.canSave;
   saveButton.textContent = '保存して終了する';
   stay.disabled = false;
   leave.disabled = !!result.saving;
   function close() {
    dialog.close();
    target = null;
   }
   function end(kind) {
    if (kind === 'discard') discard();
    close();
    bypass = true;
    try { action(kind); } finally { bypass = false; }
   }
   stay.onclick = () => {
    if (busy || attempted) return;
    close();
    if (atBase) history.forward();
   };
   dialog.oncancel = e => { e.preventDefault(); stay.click(); };
   leave.onclick = () => { if (!busy) end('discard'); };
   saveButton.onclick = async () => {
    if (busy || !result.canSave) return;
    busy = attempted = true;
    saveButton.disabled = stay.disabled = leave.disabled = true;
    status.textContent = '学習記録を保存しています…';
    try {
     await save(result);
     end('saved');
    } catch {
     status.textContent = '保存を確認できません。同じ結果を再試行できます。終了した場合でも、すでに受理された記録は残ります。';
     saveButton.textContent = '保存を再試行して終了する';
     saveButton.disabled = leave.disabled = false;
    } finally { busy = false; }
   };
   dialog.showModal();
   stay.focus();
  }
  document.addEventListener('click', event => {
   if (bypass || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
   const control = controls && event.target.closest?.(controls);
   const link = event.target.closest?.('a[href]');
   if (snapshot() && (control || (link && !link.download && (!link.target || link.target === '_self') && !link.getAttribute('href').startsWith('#')))) {
    event.preventDefault();
    event.stopImmediatePropagation();
    request(kind => {
     if (preserveAfterSave && kind === 'saved' && control?.matches('[data-exit-result]')) return;
     if (control) control.click();
     else window.location.assign(link.href);
    });
   }
   setTimeout(arm, 0);
  }, true);
  window.addEventListener('popstate', event => {
   if (event.state?.yoshiPracticeExit === token) { atBase = false; return; }
   if (!armed) return;
   if (atBase) { armed = false; atBase = false; return; }
   if (event.state?.yoshiPracticeBase !== token) { armed = false; return; }
   if (!snapshot()) {
    armed = false;
    event.stopImmediatePropagation();
    history.back();
    return;
   }
   event.stopImmediatePropagation();
   atBase = true;
   request(() => { armed = false; atBase = false; history.back(); });
  }, true);
  window.addEventListener('beforeunload', event => {
   if (!bypass && (busy || snapshot())) {
    event.preventDefault();
    event.returnValue = '';
   }
  });
  return {arm, request};
 }
 window.YoshiPracticeExit = Object.freeze({register});
})();
