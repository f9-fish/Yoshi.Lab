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
 assert.match(html,/href="\.\/library\.css\?v=9"/);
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
 assert.match(html,/href="\.\/eiken\.css\?v=quiz-bronze-1"/);
 assert.match(html,/class="intro"/);
 assert.match(html,/id="quizScreen"[^>]*hidden/);
 assert.match(html,/id="authStatus"/);
 assert.match(html,/id="readyScreen"/);assert.doesNotMatch(html,/id="gradeScreen"/);
 assert.match(html,/id="resultScreen"/);
});

test('Eiken quiz distinguishes muted ivory questions from smoky bronze choices without replacing verdict styles',()=>{
 const css=read('eiken.css');
 const newStyle=css.slice(css.indexOf('/* Muted ivory question'));
 assert.match(newStyle,/body\.eiken-page:has\(#quizScreen:not\(\[hidden\]\)\) > \.wrap > \.training-tagline \{display:none!important\}/);
 assert.match(newStyle,/body\.eiken-page #quizScreen\.battle:not\(\[hidden\]\)\s*\{\s*& \.battle-mode \{display:none!important\}/);
 assert.match(newStyle,/& #sentence \{[\s\S]*?background:linear-gradient\(180deg,#eee7d8 0%,#e9e2d4 52%,#e5decff5 76%,#d7d0bfdf 100%\),var\(--cloze-scene,var\(--yl-lake\)\)[\s\S]*?border-color:var\(--outcome,#c8b99f\)!important;color:#263238!important;[\s\S]*?font-weight:600!important/);
 assert.match(newStyle,/& #choices>\.choice \{font-weight:500!important\}/);
 assert.match(newStyle,/& #choices>\.choice:not\(\.correct,\.wrong,\.good,\.bad\) \{\s*background:#51483e!important;\s*border-color:#887967!important;color:#f3ede3!important/);
 assert.equal((newStyle.match(/background-blend-mode:normal,luminosity!important/g)||[]).length,1);
 assert.match(newStyle,/&::before \{background:#51483e!important;border-color:#b9a785!important;color:#f0d7a6!important\}/);
 assert.match(newStyle,/& \.choice-meaning \{color:#dfd4c3!important\}/);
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
 assert.match(html,/href="\.\/study-selection\.css\?v=3"/);
 assert.ok(html.includes("context.dataset.selectionSubject=subject;context.dataset.step=screen;"));
});

test('Home card artwork fades into its own sampled tone and titles form a centered pair',()=>{
 const css=read('library.css');
 const home=css.slice(css.indexOf('& .subject-grid>.choice{'),css.indexOf('& #loadStatus:not(:empty)'));
 for(const [name,tone] of [['communication','#081e25'],['grammar','#2b1922']]){
  assert.ok(css.includes('--yl-'+name+'-tone:'+tone+';'),name);
 }
 for(const [name,tone] of [['conversation','#421c24'],['eiken','#593c29'],['vocabulary','#13251c']]){
  assert.ok(home.includes('--tone:'+tone+';'),name);
  assert.ok(home.includes("url('./home-cards/"+name+".webp')"),name);
 }
 assert.match(home,/mask-image:linear-gradient\(90deg,transparent 0%,#0003 10%,#000a 22%,#000 34% 79%,#0008 91%,transparent 100%\),linear-gradient\(180deg,transparent,#000 12% 88%,transparent\)/);
 assert.match(home,/mask-composite:intersect/);
 assert.doesNotMatch(home,/var\(--tone\) 39%/);
 assert.match(home,/grid-template-rows:auto auto!important;\s*align-content:center!important/);
 assert.match(home,/\.growth-subject-name\{[^}]+var\(--yl-jp\)!important;letter-spacing:\.055em!important;white-space:nowrap!important/);
 assert.match(home,/& small\{[^}]+var\(--yl-serif\)!important;letter-spacing:\.12em!important;white-space:nowrap!important/);
 assert.match(css,/\.subject-grid>\.choice small\{font-size:10px!important;letter-spacing:\.075em!important\}/);
});

test('Home and subject banners share a softly shaded velvet surface instead of a flat fill',()=>{
 const css=read('library.css'),selection=read('study-selection.css');
 const texture=css.slice(css.indexOf('--yl-velvet-shadow:'),css.indexOf('& .home-tagline'));
 assert.equal((texture.match(/radial-gradient\(ellipse/g)||[]).length,5);
 assert.match(texture,/--yl-velvet-light:color-mix\(in srgb,var\(--tone\) 90%,var\(--edge\)\)/);
 assert.match(texture,/--yl-velvet-shadow:color-mix\(in srgb,var\(--tone\) 42%,#060d16\)/);
 assert.match(texture,/linear-gradient\(115deg/);
 assert.doesNotMatch(texture,/repeating-linear-gradient|repeating-radial-gradient/);
 assert.match(css,/background:var\(--tone\)!important;background-image:var\(--yl-card-velvet\)!important/);
 assert.match(selection,/background:var\(--tone\)!important;background-image:var\(--yl-card-velvet\)!important/);
 const mask=/mask-image:([^;]+);/;
 assert.equal(css.match(mask)[1],selection.match(mask)[1]);
 assert.match(selection,/background:linear-gradient\(105deg,transparent 0% 78%,#050b124d 100%\)!important/);
});

test('Home omits the redundant personal practice heading and keeps rank/XP right aligned',()=>{
 const css=read('library.css'),html=read('index.html');
 assert.doesNotMatch(html,/個人プラクティス|class="library-label"/);
 assert.doesNotMatch(css,/\.library-label/);
 assert.match(css,/#questProgress\{grid-column:2\/4;display:flex!important;align-items:center!important;justify-content:flex-end!important/);
 for(const id of ['questProgress','questLevel','questFill','questXP'])assert.ok(html.includes('id="'+id+'"'),id);
 assert.match(html,/badge\.className='yoshi-home-rank'/);
});
