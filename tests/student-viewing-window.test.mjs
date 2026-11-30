import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseViewingWindow,viewingWindowStatus} from '../lib/student-viewing-window.ts';
test('window fails closed on invalid or missing configuration',()=>{for(const v of [null,{}, {opensAt:10,closesAt:10},{opensAt:20,closesAt:10},{opensAt:'10',closesAt:20},{opensAt:0,closesAt:32*86400000}]){assert.equal(parseViewingWindow(v),null);assert.equal(viewingWindowStatus(v,15).state,'closed')}});
test('window opens inclusively and closes exclusively',()=>{const v={opensAt:10,closesAt:20};assert.equal(viewingWindowStatus(v,9).state,'scheduled');assert.equal(viewingWindowStatus(v,10).state,'open');assert.equal(viewingWindowStatus(v,19).state,'open');assert.equal(viewingWindowStatus(v,20).state,'closed')});
