import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {localAdapter} from './local-adapter.js';
import {makeApi} from '../src/api.js';

test('budget and goals are shared household features and persist safely',async()=>{
 const database=new DatabaseSync(':memory:');
 const api=makeApi(localAdapter(database),{ALLOW_PASSWORD_AUTH:'1',SESSION_SECRET:'a-long-test-session-secret-for-signatures',SETUP_SECRET:'a-long-test-bootstrap-secret'});
 let cookie='';
 async function call(path,method='GET',data){
  const req=new Request('http://localhost/api'+path,{method,headers:{...(cookie?{Cookie:cookie}:{}),...(data?{'Content-Type':'application/json'}:{})},body:data?JSON.stringify(data):undefined});
  const response=await api(req);return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
 }
 let response=await call('/setup','POST',{secret:'a-long-test-bootstrap-secret',householdName:'Keluarga',name:'Owner',email:'owner@example.com',password:'password-yang-kuat-123'});cookie=response.cookie;
 response=await call('/budget','PUT',{month:'2026-09',expectedIncome:15000000,needsLimit:7000000,wantsLimit:3000000,savingsTarget:5000000});
 assert.equal(response.status,200);assert.equal(response.body.budget.needs_limit,7000000);
 response=await call('/budget?month=2026-09');assert.equal(response.body.budget.savings_target,5000000);
 response=await call('/goals','POST',{name:'Dana Darurat',icon:'🚨',targetAmount:60000000,currentAmount:12000000,targetDate:'2027-12-31'});
 assert.equal(response.status,201);const gid=response.body.goal.id;
 response=await call('/goals');assert.equal(response.body.goals.length,1);assert.equal(response.body.goals[0].name,'Dana Darurat');
 response=await call('/goals/'+gid,'PATCH',{name:'Dana Darurat Keluarga',icon:'🚨',targetAmount:60000000,currentAmount:15000000,targetDate:'2027-12-31'});assert.equal(response.status,200);
 response=await call('/goals');assert.equal(response.body.goals[0].current_amount,15000000);
 response=await call('/goals/'+gid,'DELETE');assert.equal(response.status,200);
 response=await call('/goals');assert.equal(response.body.goals.length,0);
 database.close();
});
