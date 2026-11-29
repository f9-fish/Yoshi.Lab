/* Welcome-screen presentation for the existing 2026-S4 season. No XP or history writes. */
(() => {
 const get = id => document.getElementById(id);
 const dialog = get('season2Dialog'), welcome = get('welcomeStart'), subjects = get('subjects');
 const result = get('season2Achievement'), history = get('season2HistoryLink');
 let opened = false, request = 0;

 function showResult() {
  const serial = ++request;
  result.replaceChildren();
  history.href = './ranking.html#seasonHistory';
  if (!dialog.open) return;
  const account = window.YoshiAccount;
  const uid = account?.user?.uid;
  if (!uid || !account.seasonAchievement) return;
  account.seasonAchievement().then(record => {
   if (serial !== request || !dialog.open || account.user?.uid !== uid || record?.seasonId !== '2026-S3') return;
   if (!Number.isFinite(record.seasonXp) || !window.YoshiSeasonAchievements) return;
   window.YoshiSeasonAchievements.renderProfile(result, record);
   if (result.firstElementChild) history.href = './mypage.html#mySeasonAchievements';
  }).catch(() => {
   // The opening remains available when the achievement is unpublished or unreadable.
  });
 }

 const onWelcome = () => document.body.classList.contains('welcome-active');

 function closeMessage(restoreFocus = true) {
  if (!dialog.open) return;
  dialog.close();
  showResult();
  if (restoreFocus && onWelcome()) welcome.focus({ preventScroll: true });
 }

 function goToSubjects() {
  closeMessage(false);
  welcome.click();
  subjects.querySelector('.choice')?.focus({ preventScroll: true });
 }

 function refresh() {
  const active = window.YoshiAccount?.getSeason?.()?.id === '2026-S4';
  if (!active || !onWelcome()) { closeMessage(false); return; }
  if (opened || dialog.open || document.hidden || !dialog.showModal) return;
  dialog.showModal();
  get('season2DialogTitle').focus({ preventScroll: true });
  opened = true;
  showResult();
 }

 get('season2Start').addEventListener('click', goToSubjects);
 get('season2Close').addEventListener('click', () => closeMessage());
 dialog.addEventListener('cancel', event => { event.preventDefault(); closeMessage(); });
 document.addEventListener('yoshi-season-change', refresh);
 document.addEventListener('yoshi-auth-ready', () => {
  const wasOpen = dialog.open;
  refresh();
  if (wasOpen && dialog.open) showResult();
 });
 document.addEventListener('visibilitychange', refresh);
 window.addEventListener('pageshow', refresh);
 get('homeAccountModule').addEventListener('load', refresh);
 const observer = new MutationObserver(refresh);
 observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
 refresh();
})();
