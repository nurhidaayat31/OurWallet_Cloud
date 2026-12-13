import test from 'node:test';
import assert from 'node:assert/strict';
import {hashPassword,checkPassword} from '../src/auth.js';

test('password creation and verification stay within Cloudflare Workers PBKDF2 ceiling', async () => {
 const original=globalThis.crypto, subtle=original.subtle, calls=[];
 Object.defineProperty(globalThis,'crypto',{configurable:true,value:{
  getRandomValues:original.getRandomValues.bind(original),
  subtle:{
   importKey:subtle.importKey.bind(subtle),
   deriveBits:async(algorithm,key,length)=>{
    calls.push(algorithm.iterations);
    if(algorithm.iterations>100000)throw new DOMException('Pbkdf2 failed: iteration counts above 100000 are not supported','NotSupportedError');
    return subtle.deriveBits(algorithm,key,length);
   }
  }
 }});
 try{
  const password='keluarga-password-123';
  const {salt,hash}=await hashPassword(password);
  assert.equal(await checkPassword(password,salt,hash),true);
  assert.equal(await checkPassword('salah',salt,hash),false);
  assert.ok(calls.every(n=>n<=100000));
 }finally{Object.defineProperty(globalThis,'crypto',{configurable:true,value:original})}
});
