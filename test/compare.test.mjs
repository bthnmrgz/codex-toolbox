import {test} from 'node:test';
import assert from 'node:assert/strict';
import {comparePlans} from '../macos/compare.mjs';

const astra='gpt-6.3-astra',sol='gpt-6.2-sol';
const names=['Plus','Pro 100','Pro 200','Pro 500'];

test('each plan anchors its own share and scales all other rows using the same model',()=>{
  for (const [model,capacity] of [[astra,[5.43,30.14,60.27,141.22]],[sol,[11.61,117.64,235.29,564.87]]]) {
    for (const [index,plan] of ['plus','prolite','pro','promax'].entries()) {
      const {rows}=comparePlans(plan,model,2.35);
      assert.deepEqual(rows.map(row=>row.plan),names);
      assert.deepEqual(rows.filter(row=>row.current).map(row=>row.plan),[names[index]]);
      for (const [target,row] of rows.entries()) {
        assert.ok(Math.abs(row.percent-2.35*capacity[index]/capacity[target])<1e-10);
      }
    }
  }
});

test('small shares retain their precision and projected percentages may exceed a full week',()=>{
  const small=comparePlans('pro_max',astra,0.0041);
  assert.deepEqual(small,comparePlans('promax',astra,0.0041));
  assert.ok(Math.abs(small.rows[0].percent-0.0041*141.22/5.43)<1e-10);
  const {rows}=comparePlans('promax',astra,10);
  assert.ok(rows[0].percent>260 && rows[0].percent<261);
  assert.equal(rows[3].percent,10);
});

test('zero is valid and missing or unsupported inputs never invent a comparison',()=>{
  assert.deepEqual(comparePlans('pro',sol,0).rows.map(row=>row.percent),[0,0,0,0]);
  for (const value of [null,undefined,'1',NaN,Infinity,-1,101]) {
    assert.equal(comparePlans('pro',sol,value),null);
  }
  for (const value of [null,undefined,'unknown','business','toString']) {
    assert.equal(comparePlans(value,sol,1),null);
    assert.equal(comparePlans('pro',value,1),null);
  }
});
