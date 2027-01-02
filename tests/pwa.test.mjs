import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {
 PWA_CACHE_POLICY,
 PWA_MANIFEST_CONFIG,
 detectInstallGuidance,
 isSensitivePwaPath,
} from '../lib/pwa-policy.ts';

test('PWA manifest config defines standalone installability metadata and icons',()=>{
 assert.equal(PWA_MANIFEST_CONFIG.display,'standalone');
 assert.equal(PWA_MANIFEST_CONFIG.startUrl,'/workspace');
 assert.equal(PWA_MANIFEST_CONFIG.lang,'th');
 const sizes=PWA_MANIFEST_CONFIG.icons.map(i=>i.sizes);
 assert.ok(sizes.includes('192x192'));
 assert.ok(sizes.includes('512x512'));
});

test('182-A: PWA safety policy enforces No App-Managed Grade Cache and protects sensitive paths',()=>{
 assert.equal(PWA_CACHE_POLICY.policyLabel,'no-app-managed-grade-cache');
 assert.equal(PWA_CACHE_POLICY.storeGradesInBrowserStorage,false);
 assert.equal(PWA_CACHE_POLICY.cacheAuthenticatedApiResponses,false);
 assert.equal(PWA_CACHE_POLICY.registerRuntimeServiceWorker,false);

 assert.equal(isSensitivePwaPath('/api/student/grades'),true);
 assert.equal(isSensitivePwaPath('/student'),true);
 assert.equal(isSensitivePwaPath('/student/link'),true);
 assert.equal(isSensitivePwaPath('/staff/student-scores'),true);
 assert.equal(isSensitivePwaPath('/workspace'),false);
 assert.equal(isSensitivePwaPath('/login/teacher'),false);
});

test('detectInstallGuidance identifies standalone, native prompt, iOS Safari, and unsupported modes accurately',()=>{
 assert.equal(detectInstallGuidance({
  userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  isStandalone:true,
  hasDeferredPrompt:false,
 }),'installed');

 assert.equal(detectInstallGuidance({
  userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0) Chrome/131.0.0.0 Safari/537.36',
  isStandalone:false,
  hasDeferredPrompt:true,
 }),'native-prompt');

 assert.equal(detectInstallGuidance({
  userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  isStandalone:false,
  hasDeferredPrompt:false,
 }),'ios-safari-guide');

 // Chrome on iOS cannot install via Safari Share sheet
 assert.equal(detectInstallGuidance({
  userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1',
  isStandalone:false,
  hasDeferredPrompt:false,
 }),'unsupported');
});

test('PWA icon assets exist as valid PNG files with exact declared dimensions',()=>{
 const pngSig=Buffer.from([137,80,78,71,13,10,26,10]);
 const cases=[
  ['public/icons/icon-192.png',192],
  ['public/icons/icon-512.png',512],
  ['public/icons/apple-touch-icon.png',180],
 ];
 for(const [rel,expected] of cases){
  const buf=readFileSync(resolve(process.cwd(),rel));
  assert.equal(buf.subarray(0,8).equals(pngSig),true,`invalid PNG signature for ${rel}`);
  assert.equal(buf.readUInt32BE(16),expected,`unexpected width for ${rel}`);
  assert.equal(buf.readUInt32BE(20),expected,`unexpected height for ${rel}`);
 }
});
