import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {localAdapter} from './local-adapter.js';
import {makeApi} from '../src/api.js';

test('couple budget stores separate category budgets for two household members',async()=>{
 const database=new DatabaseSync(':memory:');
 const api=makeApi(localAdapter(database),{ALLOW_PASSWORD_AUTH:'1',SESSION_SECRET:'a-long-test-session-secret-for-signatures',SETUP_SECRET:'a-long-test-bootstrap-secret'});
 let cookie='';
 async function call(path,method='GET',data){
  const req=new Request('http://localhost/api'+path,{method,headers:{...(cookie?{Cookie:cookie}:{}),...(data?{'Content-Type':'application/json'}:{})},body:data?JSON.stringify(data):undefined});
  const response=await api(req);return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
 }
 let response=await call('/setup','POST',{secret:'a-long-test-bootstrap-secret',householdName:'Keluarga',name:'Suami',email:'suami@example.com',password:'password-yang-kuat-123'});cookie=response.cookie;
 response=await call('/members','POST',{name:'Istri',email:'istri@example.com',password:'password-yang-kuat-456'});assert.equal(response.status,201);

 response=await call('/budget-template','POST',{month:'2026-09',person:'Istri'});assert.equal(response.status,200);
 response=await call('/budget-items?month=2026-09');
 assert.equal(response.status,200);
 assert.ok(response.body.items.length>=10);
 assert.ok(response.body.items.some(x=>x.person==='Istri'&&x.label==='Skincare'&&x.group_name==='primary'));
 assert.ok(response.body.items.some(x=>x.person==='Istri'&&x.label==='Dana darurat'&&x.group_name==='saving'));

 response=await call('/budget-items','POST',{month:'2026-09',person:'Suami',group:'secondary',label:'Hobi olahraga',categories:['Hobi & Olahraga'],targetMin:500000,targetMax:1000000,cadence:'monthly'});
 assert.equal(response.status,201);const id=response.body.item.id;
 response=await call('/budget-items/'+id,'PATCH',{person:'Suami',group:'secondary',label:'Olahraga & gym',categories:['Hobi & Olahraga'],targetMin:600000,targetMax:900000,cadence:'monthly'});assert.equal(response.status,200);
 response=await call('/budget-items?month=2026-09');assert.ok(response.body.items.some(x=>x.person==='Suami'&&x.label==='Olahraga & gym'&&x.target_max===900000));
 response=await call('/budget-items/'+id,'DELETE');assert.equal(response.status,200);
 database.close();
});
