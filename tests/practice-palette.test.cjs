const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const css=read('practice-palette.css');

test('all individual practice pages load the same palette after their existing styles on every width',()=>{
 for(const page of ['index.html','wordbook.html','daily.html','favorites.html','writing.html','studio-study.html']){
  const html=read(page),link='href="./practice-palette.css?v=1"';
  assert.equal(html.split(link).length,2,page);
  assert.ok(html.indexOf(link)>html.indexOf('href="./immersive.css?v='),page);
  assert.ok(html.indexOf(link)<html.indexOf('</head>'),page);
 }
 assert.doesNotMatch(css,/@media/);
 assert.match(css,/\.battle:not\(\.battle-finished,\.hidden,\[hidden\],\.hidden \*,\[hidden\] \*\)/);
 assert.doesNotMatch(css,/#game\b|#pairChoices|quick-english\.html/);
});

test('shared paper and smoky bronze colors exactly match the approved Eiken colors',()=>{
 const eiken=read('eiken.css');
 for(const [name,value] of Object.entries({
  ink:'#263238','paper-edge':'#c8b99f',bronze:'#51483e','bronze-edge':'#887967','bronze-text':'#f3ede3',
  'bronze-hover':'#615449','bronze-ring':'#b9a785','bronze-letter':'#f0d7a6','bronze-meaning':'#dfd4c3',
 })){
  assert.ok(css.includes('--practice-'+name+':'+value),name);
  assert.ok(eiken.includes(value),name);
 }
 const paper=css.match(/--practice-paper:([^;]+);/)[1];
 assert.ok(eiken.includes('background:'+paper+'!important'));
 assert.match(css,/background:var\(--practice-paper\)!important/);
 for(const id of ['soloBattle','vocabGame','ronpyoBattle','textReorderTranslation','wbPrompt','word','reviewPrompt','prompt']){
  assert.ok(css.includes('#'+id),id);
 }
});

test('answer controls preserve native verdicts and receive visually distinct selections',()=>{
 assert.match(css,/>button:not\(\.correct,\.wrong,\.good,\.bad,\.correct-translation\)\s*\{/);
 assert.match(css,/\.translation-options>button\[aria-pressed=true\]:not\(\.correct-translation\)/);
 assert.match(css,/textarea,#ronpyoInput select,#inputArea select\):enabled:not\(\.cloze-typed-correct,\.cloze-typed-wrong,\.input-correct,\.input-wrong,\.correct,\.wrong,\.good,\.bad\)/);
 assert.match(css,/\.writing-counter\.matched \{color:#235646!important\}/);
 assert.match(css,/\.choice-meaning \{color:var\(--practice-bronze-meaning\)!important\}/);
 assert.doesNotMatch(css,/(?:^|[;{])\s*(?:padding|margin|(?:min-|max-)?(?:width|height)|font-size|font-family|display|position|grid-template-columns)\s*:/m);
});

test('paper, choice text and response helpers have strong color contrast',()=>{
 const luminance=hex=>{
  const [r,g,b]=hex.match(/[0-9a-f]{2}/gi).map(s=>parseInt(s,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
  return .2126*r+.7152*g+.0722*b;
 };
 const ratio=(a,b)=>{const v=[luminance(a),luminance(b)].sort((x,y)=>y-x);return (v[0]+.05)/(v[1]+.05)};
 for(const [a,b] of [['263238','eee7d8'],['263238','d7d0bf'],['78521e','d7d0bf'],['f3ede3','51483e'],['f0d7a6','51483e'],['dfd4c3','51483e'],['f3ede3','615449'],['235646','e2d9c8'],['8c2946','e2d9c8']]){
  assert.ok(ratio(a,b)>=4.5,a+' / '+b+' '+ratio(a,b));
 }
});
