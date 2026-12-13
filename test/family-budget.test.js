import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {localAdapter} from './local-adapter.js';
import {makeApi} from '../src/api.js';

const FAMILY='__family__';

test('family budget supports shared scope, prevents duplicate category routing, and accepts family expenses',async()=>{
 const database=new DatabaseSync(':memory:');
 const api=makeApi(localAdapter(database),{ALLOW_PASSWORD_AUTH:'1',SESSION_SECRET:'a-long-test-session-secret-for-signatures',SETUP_SECRET:'a-long-test-bootstrap-secret'});
 let cookie='';
 async function call(path,method='GET',data){
  const req=new Request('http://localhost/api'+path,{method,headers:{...(cookie?{Cookie:cookie}:{}),...(data?{'Content-Type':'application/json'}:{})},body:data?JSON.stringify(data):undefined});
  const response=await api(req);return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
 }
 let response=await call('/setup','POST',{secret:'a-long-test-bootstrap-secret',householdName:'Keluarga',name:'Suami',email:'suami@example.com',password:'password-yang-kuat-123'});cookie=response.cookie;
 response=await call('/accounts','POST',{name:'BCA',holder:'Suami',openingBalance:10_000_000});
 assert.equal(response.status,201);const accountId=response.body.account.id;

 response=await call('/budget-template','POST',{month:'2026-09',person:FAMILY});
 assert.equal(response.status,200);
 response=await call('/budget-items?month=2026-09');
 assert.ok(response.body.items.some(x=>x.person===FAMILY&&x.categories.includes('Groceries')));

 response=await call('/budget-items','POST',{month:'2026-09',person:FAMILY,group:'primary',label:'Belanja dapur kedua',categories:['Groceries'],targetMin:100000,targetMax:200000,cadence:'monthly'});
 assert.equal(response.status,400);
 assert.match(response.body.error,/sudah dipakai/i);

 response=await call('/transactions','POST',{type:'expense',amount:250000,title:'Belanja mingguan',category:'Groceries',person:FAMILY,accountId,date:'2026-09-26',note:''});
 assert.equal(response.status,201);
 assert.equal(response.body.transaction.person,FAMILY);

 response=await call('/transactions','POST',{type:'expense',amount:50000,title:'Invalid owner',category:'Groceries',person:'Orang Asing',accountId,date:'2026-09-26',note:''});
 assert.equal(response.status,400);

 response=await call('/state');
 assert.ok(response.body.transactions.some(t=>t.person===FAMILY&&t.category==='Groceries'&&t.amount===250000));
 database.close();
});
