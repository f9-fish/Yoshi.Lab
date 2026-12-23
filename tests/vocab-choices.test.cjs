const test = require('node:test');
const assert = require('node:assert/strict');
const {label, build} = require('../vocab-choices.js');

function check(item, pool) {
  const choices = build(item,pool);
  assert.equal(choices.length,4);
  assert.equal(new Set(choices.map(c=>c.text)).size,4);
  assert.deepEqual(choices.filter(c=>c.correct),[{text:label(item.meaning),correct:true}]);
  assert.ok(choices.every(c=>c.text && !/[0-9０-９]\s*語/u.test(c.text)));
  return choices.filter(c=>!c.correct).map(c=>c.text);
}

test('語数だけを伏せ、訳に含まれる補足は維持する',()=>{
  for (const suffix of ['[３語]','［2語］','( 2 語 )','【３語】','（2語）',' ３語']) {
    assert.equal(label('…したこと[もの]を超えて'+suffix),'…したこと[もの]を超えて');
  }
  assert.equal(label('（時間やお金を）費やす'),'（時間やお金を）費やす');
});

test('Lesson 8 Part 1 の be fascinated は教材外の感情表現で出題し原本を変更しない',()=>{
  const pool = require('../vocabulary.json').find(g=>g.id==='8' && g.name==='1').words;
  const before = structuredClone(pool);
  const item = pool.find(x=>x.word==='be fascinated');
  for(let i=0;i<20;i++) {
    const wrong = check(item,pool);
    assert.ok(wrong.every(m=>m.includes('／') && !pool.some(w=>label(w.meaning)===m)));
  }
  assert.deepEqual(pool,before);
});

test('未登録の語句は目的語を維持して別の動詞を組み合わせる',()=>{
  const wrong = check({word:'reduce costs',meaning:'費用を減らす[2語]'},[]);
  assert.ok(wrong.every(m=>m.startsWith('費用を')));
});

test('同じ英語の別訳や注記だけ異なる訳、正答と重なる別解を除外する',()=>{
  const item={word:'test',meaning:'試験／検査[３語]'};
  const pool=[item,{word:'TEST',meaning:'試す'},{word:'検',meaning:'検査[2語]'},
    {word:'exam',meaning:'試験 / 検査'},{word:'quiz',meaning:'試験／小テスト'}];
  assert.ok(check(item,pool).every(m=>!/試|検/.test(m)));
});

test('英C・論表・スタジオ教材の個別Partと全パートで正答は常に1つ',()=>{
  const groups=[...require('../vocabulary.json'),...require('../ronpyo_vocab.json'),
    ...require('../studio-content.json').filter(g=>g.publishedAt).map(g=>({
      words:[...g.questions.vocabulary||[],...g.questions.idiom||[]].map(x=>({word:x.question,meaning:x.answer}))
    }))];
  const all=groups.flatMap(g=>g.words);
  for(const group of groups) for(const item of group.words) {
    check(item,group.words);
    check(item,all);
  }
});
