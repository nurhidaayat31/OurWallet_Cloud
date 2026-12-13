import test from 'node:test';
import assert from 'node:assert/strict';
import {readJson} from '../src/request.js';
import {loginLimit,secure,securityHeaders} from '../src/security.js';
import worker from '../src/worker.js';
import {readFileSync} from 'node:fs';
test('AUDIT: byte limit rejects chunked and multibyte bodies without Content-Length',async()=>{
 let cancelled=false;
 const stream=new ReadableStream({pull(c){c.enqueue(new TextEncoder().encode('x'.repeat(20)));},cancel(){cancelled=true;}});
 await assert.rejects(readJson(new Request('https://example.com',{method:'POST',body:stream,duplex:'half'}),10),/Format/);assert.equal(cancelled,true);
 await assert.rejects(readJson(new Request('https://example.com',{method:'POST',body:JSON.stringify({text:'é'.repeat(10)})}),25),/Format/);
 const value=await readJson(new Request('https://example.com',{method:'POST',body:'{"ok":true}'}));assert.equal(value.ok,true);
});
test('AUDIT: blocked login returns 429 before database work and never includes credentials in rate keys',async()=>{
 const keys=[],env={AUTH_RATE_LIMITER:{limit:async({key})=>{keys.push(key);return {success:false};}},AUTH_IP_RATE_LIMITER:{limit:async()=>({success:true})}};
 const req=new Request('https://example.com/api/login',{method:'POST',headers:{'CF-Connecting-IP':'192.0.2.1'},body:JSON.stringify({email:'owner@example.com',password:'secret-password'})});
 const r=await worker.fetch(req,env);assert.equal(r.status,429);assert.equal(r.headers.get('retry-after'),'60');assert.match(keys[0],/^[a-f0-9]{64}$/);assert.equal(keys[0].includes('owner'),false);
});
test('AUDIT: allowed login preserves original request body, limiter failure returns controlled 503',async()=>{
 const request=()=>new Request('https://example.com/api/login',{method:'POST',body:'{"email":"a@example.com","password":"secret"}'});
 const req=request();assert.equal(await loginLimit(req,{AUTH_RATE_LIMITER:{limit:async()=>({success:true})}}),null);assert.equal((await req.json()).password,'secret');
 assert.equal((await loginLimit(request(),{AUTH_RATE_LIMITER:{limit:async()=>{throw Error('Offline');}}})).status,503);
 assert.equal(await loginLimit(new Request('https://example.com/api/state'),{AUTH_RATE_LIMITER:{limit:async()=>{throw Error();}}}),null);
});
test('AUDIT: static assets and API security policies agree; cookies and body survive response wrapper',async()=>{
 const original=new Response('{"ok":true}',{headers:{'Set-Cookie':'session=abc; HttpOnly'}}),r=secure(original);
 assert.equal(r.headers.get('Set-Cookie'),'session=abc; HttpOnly');assert.equal(await r.text(),'{"ok":true}');
 const headers=readFileSync(new URL('../public/_headers',import.meta.url),'utf8');
 for(const [key,value] of Object.entries(securityHeaders)){assert.equal(r.headers.get(key),value);assert.ok(headers.includes(key+': '+value));}
 assert.ok(!securityHeaders['Content-Security-Policy'].includes("script-src 'self' 'unsafe-inline'"));
});
