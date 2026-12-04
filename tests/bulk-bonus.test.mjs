import test from 'node:test';import assert from 'node:assert/strict';
import {prepareBonusBatch,applyBonusBatch} from '../lib/bulk-bonus.ts';
const drafts={a:{mid:'0.1',final:'3'},b:{mid:'',final:'1'},c:{mid:'2',final:''}};
const base={ids:['a','b'],allowed:['a','b','c'],drafts,part:'mid',mode:'add',amount:'0.2'};
test('bulk adds exact cents, leaves unselected and other phase intact',()=>{const rows=prepareBonusBatch(base);assert.deepEqual(rows.map(r=>r.after),['0.3','0.2']);const next=applyBonusBatch(drafts,'mid',rows);assert.deepEqual(next,{a:{mid:'0.3',final:'3'},b:{mid:'0.2',final:'1'},c:{mid:'2',final:''}});assert.equal(drafts.a.mid,'0.1')});
test('set mode is explicit and zero can be set',()=>{const rows=prepareBonusBatch({...base,part:'final',mode:'set',amount:'0'});assert.equal(applyBonusBatch(drafts,'final',rows).a.final,'0')});
test('invalid, out-of-scope, stale, or over-limit entries rejected without mutating draft',()=>{for(const patch of [{ids:['a','a']},{ids:['outside']},{amount:''},{amount:'-1'},{amount:'50'},{amount:'0'}])assert.throws(()=>prepareBonusBatch({...base,...patch}));assert.throws(()=>applyBonusBatch({...drafts,a:{mid:'5',final:'3'}},'mid',prepareBonusBatch(base)));assert.equal(drafts.a.mid,'0.1')});
