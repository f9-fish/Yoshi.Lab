/* Render saved achievements independently of the active standings. */
window.YoshiSeasonAchievements = (() => {
 let activeDialog;
 const tiers = ['Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Master', 'Radiant'];

 function seasonLabel(season = {}) {
  return (season.id?.startsWith('2026-') ? '2026年'+(['2026-S3','2026-S4'].includes(season.id)?'後期 ':'前期 ') : (season.id ? season.id.slice(0,4)+'年 ' : '2026年後期 ')) +
   (season.label||'SEASON 1');
 }

 function latestBadge(publicSeasons, uid, preference) {
  if(preference==='hidden')return null;
  const owned=publicSeasons.filter(({ranking})=>tiers.includes(ranking?.badges?.[uid]?.finalRankTier));
  return owned.find(({season})=>season.id===preference)||owned[0]||null;
 }

 function badge(record, compact = false, season = {}) {
  const tier = record?.finalRankTier;
  if (!tiers.includes(tier)) return null;
  const position = record.finalPosition;
  const special = tier === 'Radiant' && record.badgeType === 'radiant_top10' &&
   Number.isInteger(position) && position >= 1 && position <= 10;
  const element = document.createElement('span');
  const label = special ? 'TOP 10 RADIANT #' + position : (season.label||'SEASON 1') + ' ' + tier;
  element.className = 'season-badge tone-' + tier.toLowerCase();
  element.setAttribute('role', 'img');
  element.setAttribute('aria-label', label);
  element.title = label;
  if (compact) element.classList.add('season-badge-compact');
  if (special) element.classList.add('season-badge-special', 'finish-' + Math.min(position, 4));

  const icon = document.createElement('span');
  icon.className = 'season-badge-icon';
  icon.textContent = special ? (position === 1 ? '♛' : '★') : '◆';
  const center = document.createElement('strong');
  center.className = 'season-badge-center';
  center.textContent = special ? String(position) : (compact ? tier[0] : tier);
  const ribbon = document.createElement('span');
  ribbon.className = 'season-badge-ribbon';
  ribbon.textContent = season.label||'SEASON 1';
  element.append(icon, center, ribbon);
  return element;
 }

 function renderProfile(container, record, season, append = false) {
  if (!append) container.replaceChildren();
  const emblem = badge(record, false, season);
  if (!emblem) return;
  const card = document.createElement('article');
  card.className = 'season-achievement-card';
  const details = document.createElement('div');
  const title = document.createElement('h3');
  title.textContent = seasonLabel(season)+(record.recovered===true?'（復元）':'');
  const stats = document.createElement('p');
  stats.textContent = record.finalRankTier + '・最終 ' + record.finalPosition + ' 位・' +
   record.seasonXp.toLocaleString('ja-JP') + ' XP・学習 ' + record.studyDays + ' 日';
  const date = document.createElement('small');
  date.textContent = (record.recovered===true?'復元日時 ':'確定日時 ') + new Date(record.createdAt).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' }) + ' JST';
  details.append(title, stats, date);
  card.append(emblem, details);
  container.append(card);
 }

 function renderTop(container, records, season) {
  container.replaceChildren();
  if (!records) return;
  const list = document.createElement('ol');
  list.className = 'season-achievement-top';
  for (const record of Object.values(records).filter(Boolean).sort((a, b) => a.finalPosition - b.finalPosition)) {
   const emblem = badge(record, false, season);
   if (!emblem) continue;
   const item = document.createElement('li');
   const name = document.createElement('span');
   name.textContent = record.name;
   item.value = record.finalPosition;
   item.append(emblem, name);
   list.append(item);
  }
  container.append(list);
 }

 function button(record, season, name, loadDetails) {
  const emblem=badge(record,true,season);
  if(!emblem)return null;
  const trigger=document.createElement('button');
  trigger.type='button';
  trigger.className='season-badge-trigger';
  trigger.setAttribute('aria-label',name+'の'+seasonLabel(season)+'獲得バッジの詳細');
  trigger.setAttribute('aria-haspopup','dialog');
  trigger.append(emblem);
  trigger.onclick=async()=>{
   const dialog=document.createElement('dialog');
   activeDialog=dialog;
   dialog.className='season-badge-dialog';
   const title=document.createElement('h2');
   title.textContent=seasonLabel(season)+' 獲得バッジ'+(season.recovered===true?'（復元）':'');
   dialog.setAttribute('aria-label',title.textContent);
   const stats=document.createElement('p');
   stats.setAttribute('role','status');
   stats.textContent='最終成績を確認中…';
   const close=document.createElement('button');
   close.type='button';
   close.textContent='閉じる';
   close.onclick=()=>dialog.close();
   dialog.append(title,badge(record,false,season),stats,close);
   dialog.addEventListener('close',()=>{if(activeDialog===dialog)activeDialog=null;dialog.remove();if(trigger.isConnected)trigger.focus();},{once:true});
   document.body.append(dialog);
   dialog.showModal();
   close.focus();
   let detail;
   try{detail=await loadDetails();}catch{}
   if(!dialog.open)return;
   const position=detail?.finalPosition??record.finalPosition;
   const xp=detail?.seasonXp;
   stats.textContent=(Number.isSafeInteger(position)?'最終 '+position+' 位':'最終順位は未公開')+' ／ '+
    (Number.isSafeInteger(xp)?'最終 '+xp.toLocaleString('ja-JP')+' XP':'最終XPは未公開');
  };
  return trigger;
 }

 function closeDetails(){if(activeDialog?.open)activeDialog.close();}

 return { badge, button, closeDetails, latestBadge, seasonLabel, renderProfile, renderTop };
})();
