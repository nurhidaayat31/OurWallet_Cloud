import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {localAdapter} from './local-adapter.js';
import {makeApi} from '../src/api.js';

test('wallet supports current balance correction and permanent deletion with linked cleanup',async()=>{
 const database=new DatabaseSync(':memory:');
 const api=makeApi(localAdapter(database),{ALLOW_PASSWORD_AUTH:'1',SESSION_SECRET:'a-long-test-session-secret-for-signatures',SETUP_SECRET:'a-long-test-bootstrap-secret'});
 let cookie='';
 async function call(path,method='GET',data){
  const req=new Request('http://localhost/api'+path,{method,headers:{...(cookie?{Cookie:cookie}:{}),...(data?{'Content-Type':'application/json'}:{})},body:data?JSON.stringify(data):undefined});
  const response=await api(req);return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
 }
 let response=await call('/setup','POST',{secret:'a-long-test-bootstrap-secret',householdName:'Keluarga',name:'Suami',email:'suami@example.com',password:'password-yang-kuat-123'});cookie=response.cookie;
 response=await call('/accounts','POST',{name:'BCA',holder:'Suami',openingBalance:1_000_000});assert.equal(response.status,201);const accountId=response.body.account.id;
 response=await call('/transactions','POST',{type:'expense',amount:200_000,title:'Belanja',category:'Groceries',person:'Suami',accountId,date:'2026-09-26',note:''});assert.equal(response.status,201);
 response=await call('/accounts/'+accountId,'PATCH',{name:'BCA Utama',holder:'Suami',balance:950_000});assert.equal(response.status,200);
 let state=(await call('/state')).body;assert.equal(state.accounts.find(a=>a.id===accountId).balance,950_000);assert.equal(state.transactions.length,1);
 response=await call('/shortcut/tokens','POST',{name:'iPhone',accountId});assert.equal(response.status,201);
 response=await call('/accounts/'+accountId+'?permanent=1','DELETE');assert.equal(response.status,200);assert.equal(response.body.deletedTransactions,1);
 state=(await call('/state')).body;assert.equal(state.accounts.some(a=>a.id===accountId),false);assert.equal(state.transactions.length,0);
 response=await call('/shortcut/tokens');assert.equal(response.status,200);assert.equal(response.body.tokens[0].account_id,null);
 database.close();
});

test('budget UI uses a single selectable scope and configurable default',()=>{
 const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 assert.match(app,/budget-default-scope/);
 assert.match(app,/data-budget-scope/);
 assert.match(app,/budget-single-grid/);
 assert.match(app,/ourwallet-budget-default-scope/);
});
