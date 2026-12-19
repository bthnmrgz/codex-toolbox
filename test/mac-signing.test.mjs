import test from 'node:test';
import assert from 'node:assert/strict';
import {selectIdentity} from '../scripts/mac-signing.mjs';

const first='A'.repeat(40);
const second='B'.repeat(40);
const one='  1) '+first+' "Apple Development: Example (TEST)"\n';
const two='  2) '+second+' "Apple Development: Other (TEST)"\n';

test('select one valid Apple Development identity and ignore unrelated identities',()=>{
  const other='  2) '+second+' "Developer ID Application: Example (TEST)"\n';
  assert.equal(selectIdentity(one+other+'    2 valid identities found\n'),first);
  assert.equal(selectIdentity(one+one),first);
  assert.throws(()=>selectIdentity(other));
  assert.throws(()=>selectIdentity(one.trimEnd()+' (CSSMERR_TP_CERT_EXPIRED)\n'));
});

test('release builds fail closed when a signing identity is missing or ambiguous',()=>{
  assert.throws(()=>selectIdentity('0 valid identities found'));
  assert.throws(()=>selectIdentity(one+two));
  assert.throws(()=>selectIdentity(one,second));
  assert.throws(()=>selectIdentity(one,'-'));
  assert.equal(selectIdentity(one+two,second.toLowerCase()),second);
});
