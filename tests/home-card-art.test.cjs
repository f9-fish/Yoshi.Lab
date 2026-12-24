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
 assert.match(html,/href="\.\/library\.css\?v=5"/);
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
 assert.match(html,/href="\.\/eiken\.css\?v=one-screen-1"/);
 assert.match(html,/class="intro"/);
 assert.match(html,/id="quizScreen"[^>]*hidden/);
 assert.match(html,/id="authStatus"/);
 assert.match(html,/id="readyScreen"/);assert.doesNotMatch(html,/id="gradeScreen"/);
 assert.match(html,/id="resultScreen"/);
});
