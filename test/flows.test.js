import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {localAdapter} from './local-adapter.js';
import {makeApi} from '../src/api.js';

test('two members share accounts and transfer balances safely in both directions',async()=>{
 const database=new DatabaseSync(':memory:');const api=makeApi(localAdapter(database),{ALLOW_PASSWORD_AUTH:'1',SESSION_SECRET:'a-long-test-session-secret-for-signatures',SETUP_SECRET:'a-long-test-bootstrap-secret'});
 let cookie='';
 async function call(path,method='GET',data,overrideCookie){const req=new Request('http://localhost/api'+path,{method,headers:{...(overrideCookie||cookie?{Cookie:overrideCookie||cookie}:{})},body:data?JSON.stringify(data):undefined});const response=await api(req);return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};}
 let response=await call('/setup','POST',{secret:'a-long-test-bootstrap-secret',householdName:'Keluarga',name:'Suami',email:'suami@example.com',password:'password-yang-kuat-123'});assert.equal(response.status,201);cookie=response.cookie;
 assert.equal((await call('/setup','POST',{secret:'a-long-test-bootstrap-secret'})).status,409);
 assert.equal((await call('/accounts','POST',{name:'BCA Suami',holder:'Suami',kind:'Rekening bank',openingBalance:500000})).status,201);
 assert.equal((await call('/accounts','POST',{name:'Mandiri Istri',holder:'Istri',kind:'Rekening bank',openingBalance:100000})).status,201);
 let accounts=(await call('/state')).body.accounts;const husband=accounts[0].id,wife=accounts[1].id;
 const tr=(accountId,toAccountId,amount)=>({type:'transfer',amount,title:'Pindah dana',date:'2026-09-23',accountId,toAccountId,person:'Keluarga'});
 assert.equal((await call('/transactions','POST',tr(husband,wife,200000))).status,201);
 assert.equal((await call('/transactions','POST',tr(wife,husband,50000))).status,201);
 assert.equal((await call('/transactions','POST',tr(wife,husband,900000))).status,400);
 let data=(await call('/state')).body;assert.equal(data.accounts.find(a=>a.id===husband).balance,350000);assert.equal(data.accounts.find(a=>a.id===wife).balance,250000);assert.equal(data.transactions.length,2);
 assert.equal((await call('/members','POST',{name:'Istri',email:'istri@example.com',password:'another-safe-password'})).status,201);
 const husbandCookie=cookie;response=await call('/login','POST',{email:'istri@example.com',password:'another-safe-password'},'');assert.equal(response.status,200);cookie=response.cookie;
 assert.equal((await call('/state')).body.accounts.length,2);
 assert.equal((await call('/members','POST',{name:'Other',email:'other@example.com',password:'another-safe-password'})).status,403);
 assert.equal((await call('/transactions','POST',tr(wife,husband,100000))).status,201);
 assert.equal((await call('/state')).body.accounts.find(a=>a.id===husband).balance,450000);
 assert.equal((await call('/accounts/'+husband,'DELETE')).status,400);
 assert.equal((await call('/state','GET',undefined,'ourwallet_session=bad')).status,401);
 cookie=husbandCookie;assert.equal((await call('/state')).body.transactions.length,3);
 database.close();
});
