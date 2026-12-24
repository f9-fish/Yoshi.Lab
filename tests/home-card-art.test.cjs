const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const root=path.resolve(__dirname,'..');
const read=name=>fs.readFileSync(path.join(root,name),'utf8');

test('HOME uses five unique landscape WebP files, with every composition contained',()=>{
 const css=read('library.css'),html=read('index.html');
 const names=['communication','grammar','conversation','eiken','vocabulary'];
 const hashes=new Set();
 for(const name of names){
  const file='home-cards/'+name+'.webp';
  assert.ok(css.includes("url('./"+file+"')"),file);
  const bytes=fs.readFileSync(path.join(root,file));
  assert.equal(bytes.toString('ascii',0,4),'RIFF');
  assert.equal(bytes.toString('ascii',8,12),'WEBP');
  assert.ok(bytes.length<100000);
  hashes.add(crypto.createHash('sha256').update(bytes).digest('hex'));
 }
 assert.equal(hashes.size,5);
 assert.match(css,/background:var\(--photo\) center \/contain no-repeat!important/);
 assert.match(css,/aspect-ratio:5\/2/);
 assert.match(css,/@media\(max-width:800px\)\{[\s\S]*?\.subject-grid>\.choice::before\{width:min\(56%,202px\)/);
 assert.match(html,/href="\.\/library\.css\?v=6"/);
});

test('Daily is vertically centered at desktop widths and retains the compact phone layout',()=>{
 const css=read('library.css'),html=read('index.html');
 assert.match(css,/@media\(min-width:801px\)\{[\s\S]*?grid-template-columns:33% 1fr 1fr[\s\S]*?align-self:center!important;min-height:clamp\(420px,64svh,575px\)/);
 assert.match(css,/@media\(max-width:800px\)\{[\s\S]*?grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
 assert.match(html,/class="daily-hero-link[^"]*"[^>]*href="\.\/daily\.html"|href="\.\/daily\.html"[^>]*class="daily-hero-link/);
 assert.ok(html.includes('id="dailyHomeSummary"'));
 assert.ok(html.includes('id="dailyHomeDays"'));
});

test('Eiken only hides its introduction while the quiz is visible',()=>{
 const css=read('eiken.css'),html=read('eiken.html');
 assert.match(css,/body\.eiken-page:has\(#quizScreen:not\(\[hidden\]\)\) > \.wrap > \.intro \{display:none!important\}/);
 assert.match(html,/href="\.\/eiken\.css\?v=quiz-paper-1"/);
 assert.match(html,/class="intro"/);
 assert.match(html,/id="quizScreen"[^>]*hidden/);
 assert.match(html,/id="authStatus"/);
 assert.match(html,/id="readyScreen"/);assert.doesNotMatch(html,/id="gradeScreen"/);
 assert.match(html,/id="resultScreen"/);
});

test('Eiken quiz uses warm ivory paper and the active scene without replacing correct/incorrect styles',()=>{
 const css=read('eiken.css');
 const newStyle=css.slice(css.indexOf('/* Warm ivory paper'));
 assert.match(newStyle,/body\.eiken-page:has\(#quizScreen:not\(\[hidden\]\)\) > \.wrap > \.training-tagline \{display:none!important\}/);
 assert.match(newStyle,/body\.eiken-page #quizScreen\.battle:not\(\[hidden\]\)\s*\{\s*& \.battle-mode \{display:none!important\}/);
 assert.match(newStyle,/& #sentence \{[\s\S]*?background:linear-gradient\(180deg,#faf7ed 0%,#f6f2e7 49%,#eee9ddf0 72%,#e1dbcbcc 100%\),var\(--cloze-scene,var\(--yl-lake\)\)[\s\S]*?border-color:var\(--outcome,#d6c8af\)!important;color:#233237!important/);
 assert.match(newStyle,/& #choices>\.choice:not\(\.correct,\.wrong,\.good,\.bad\) \{[\s\S]*?background:linear-gradient\(180deg,#faf6ed 0%,#f5f0e5 65%,#e8e2d5e5 100%\),var\(--cloze-scene,var\(--yl-lake\)\)[\s\S]*?color:#233237!important/);
 assert.equal((newStyle.match(/background-blend-mode:normal,luminosity!important/g)||[]).length,2);
 assert.match(newStyle,/& \.choice-meaning \{color:#534a3b!important\}/);
 assert.doesNotMatch(newStyle,/(?:^|[;{])\s*(?:padding|margin|(?:min-|max-)?(?:width|height)|font-size|font-family|display:grid|position|grid-template-columns)\s*:/m);
 assert.match(newStyle,/\.favorite-toggle:not\(\[aria-pressed=true\]\)/);
});

test('English and Logic selection banners share the exact Home palette and full artwork',()=>{
 const home=read('library.css'),selection=read('study-selection.css'),html=read('index.html');
 for(const [subject,key] of [['英C','communication'],['論表','grammar']]){
  assert.ok(home.includes("--yl-"+key+"-photo:url('./home-cards/"+key+".webp')"));
  const values=['tone','edge','photo'].map(k=>'--'+k+':var(--yl-'+key+'-'+k+')').join(';');
  assert.ok(home.includes(values),subject+' Home tokens');
  assert.ok(selection.includes('data-selection-subject="'+subject+'"] {\n      '+values),subject+' banner tokens');
 }
 assert.match(selection,/selection-subject-badge::before \{[\s\S]*?inset:50% 5% auto auto!important;[\s\S]*?aspect-ratio:5\/2;[\s\S]*?background:var\(--photo\) center \/contain no-repeat!important/);
 assert.match(selection,/selection-subject-badge \{[\s\S]*?border:1px solid color-mix\(in srgb,var\(--edge\) 56%,#101a25\)!important;[\s\S]*?background:var\(--tone\)!important/);
 assert.match(selection,/max-width:640px\) \{[\s\S]*?selection-subject-badge::before \{width:min\(43%,232px\)!important/);
 assert.doesNotMatch(selection,/home-training-triptych/);
 assert.match(html,/href="\.\/study-selection\.css\?v=2"/);
 assert.ok(html.includes("context.dataset.selectionSubject=subject;context.dataset.step=screen;"));
});
