const {test}=require('node:test');
const assert=require('node:assert/strict');
const {groups,label}=require('../lesson-seasons.js');

test('Logic lesson introduction seasons follow the specified order and retain IDs',()=>{
 const values=['17 比較','16 動名詞','Extra Lesson 1 不定詞','13 不定詞','12 不定詞','15 動名詞','14 不定詞'];
 assert.deepEqual(groups('論表',values),[
  {season:1,ids:[values[4],values[3],values[6],values[5],values[1],values[2]]},
  {season:2,ids:[values[0]]},
 ]);
 assert.deepEqual(groups('論表',['Extra 1 慣用表現']),[{season:1,ids:['Extra 1 慣用表現']}]);
 assert.equal(label('Extra 1 慣用表現'),'Extra Lesson 1 慣用表現');
 assert.equal(label('Extra Lesson 1 不定詞'),'Extra Lesson 1 不定詞');
});

test('only available lessons render and unclassified lessons retain natural ordering',()=>{
 assert.deepEqual(groups('英C',['11','Lesson 8','9','Lesson 8','']),[
  {season:1,ids:['Lesson 8']},{season:null,ids:['9','11']},
 ]);
 assert.deepEqual(groups('論表',['17']),[{season:2,ids:['17']}]);
 assert.deepEqual(groups('論表',[]),[]);
 assert.deepEqual(groups('英C',['17']),[{season:null,ids:['17']}]);
});
