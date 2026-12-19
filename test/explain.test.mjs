import { test } from 'node:test';
import assert from 'node:assert/strict';
import { usageQuestion } from '../macos/explain.mjs';

const usage = {
  total:{input:3000,cached:1800,output:41},
  last:{input:0,cached:0,output:0}
};

test('the question is brief, uses cumulative counts and aggregates full request input across turns',()=>{
  const question = usageQuestion(usage,{
    turns:[
      {label:'Private message',calls:[{kind:'read',input:1000,detail:'private.js'},{kind:'command',input:900,detail:'private command'}]},
      {label:'Private follow-up',calls:[{kind:'read',input:900,detail:'private.ts'}]}
    ],unmapped:200
  });
  assert.match(question,/Bu sohbette en çok tokenı ne tüketiyor/);
  assert.match(question,/Toplam girdi 3000 \(önbellekten 1800, önbelleksiz 1200\), çıktı 41/);
  assert.match(question,/Dosya okumaları sonrası 2 isteğin toplam girdideki payı yaklaşık %63,3/);
  assert.match(question,/sohbet geçmişi de dahil/);
  assert.match(question,/Sohbetin dilinde.*basitçe.*tek bir tasarruf önerisi/);
  assert.match(question,/Araç kullanma, dosya değiştirme/);
  assert.doesNotMatch(question,/private|[\r\n]/i);
  assert.ok(question.length<500);
});

test('no question for absent, zero or invalid usage',()=>{
  assert.equal(usageQuestion(null),null);
  for (const total of [{},{input:0,output:0},{input:0,output:null},{input:-1},{input:NaN},
    {input:3,cached:4},{input:3,cached:-1},{input:3,output:1.1},{input:Number.MAX_SAFE_INTEGER+1},
    {input:10,output:'injected'},{input:'injected'},{input:12,cached:'injected'}]) {
    assert.equal(usageQuestion({total}),null);
  }
});

test('missing counters stay unknown and output-only usage is valid',()=>{
  const question=usageQuestion({total:{input:23}});
  assert.match(question,/Toplam girdi 23, çıktı bilinmiyor/);
  assert.doesNotMatch(question,/önbellek/);
  assert.match(usageQuestion({total:{input:0,output:20}}),/Toplam girdi 0, çıktı 20/);
});

test('unknown activities and out-of-sync, malformed or missing breakdowns use only verified totals',()=>{
  const expected=usageQuestion(usage,null);
  assert.match(expected,/dağılım bilinmiyor/);
  for (const [kind,input,unmapped] of [
    ['injected',3000,0],['__proto__',3000,0],['constructor',3000,0],
    ['read','injected',0],['read',-5,3005],['read',4500,0],['read',2999,0]
  ]) {
    assert.equal(usageQuestion(usage,{turns:[{calls:[{kind,input}]}],unmapped}),expected);
  }
  assert.equal(usageQuestion(usage,{turns:[null],unmapped:0}),expected);
});
