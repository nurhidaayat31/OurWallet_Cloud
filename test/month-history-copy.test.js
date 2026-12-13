import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {localAdapter} from './local-adapter.js';
import {makeApi} from '../src/api.js';
async function fixture(){
 const database=new DatabaseSync(':memory:');
 const api=makeApi(localAdapter(database),{ALLOW_PASSWORD_AUTH:'1',SESSION_SECRET:'a-long-test-session-secret-for-signatures',SETUP_SECRET:'a-long-test-bootstrap-secret'});
 let cookie='';
 async function call(path,method='GET',data){
  const res=await api(new Request('http://localhost/api'+path,{method,headers:{Cookie:cookie,'Content-Type':'application/json'},body:data?JSON.stringify(data):undefined}));
  return {status:res.status,body:await res.json(),cookie:res.headers.get('set-cookie')?.split(';')[0]};
 }
 const setup=await call('/setup','POST',{secret:'a-long-test-bootstrap-secret',householdName:'Keluarga',name:'Suami',email:'suami@example.com',password:'password-yang-kuat-123'});cookie=setup.cookie;
 return {database,call,user:(await call('/state')).body.user};
}
test('reuse custom budgets independently by month and scope, preserving weekly values',async()=>{
 const {database,call,user}=await fixture();
 try{
  const source=(await call('/budget-items','POST',{month:'2025-12',person:user.id,group:'secondary',label:'Jajan khusus',categories:['Makanan & Minuman'],targetMin:50000,targetMax:75000,cadence:'weekly'})).body.item;
  await call('/budget-template','POST',{month:'2025-12',person:'__family__'});
  const copied=await call('/budget-copy','POST',{sourceMonth:'2025-12',month:'2026-01',person:user.id});
  assert.equal(copied.status,200);assert.equal(copied.body.copied,1);
  const items=(await call('/budget-items?month=2026-01')).body.items;
  assert.equal(items.length,1);assert.notEqual(items[0].id,source.id);
  for(const k of ['label','categories','target_min','target_max','cadence','group_name','member_id','sort_order'])assert.equal(items[0][k],source[k]);
  assert.equal((await call('/budget-copy','POST',{sourceMonth:'2025-12',month:'2026-01',person:user.id})).status,409);
  assert.equal((await call('/budget-items?month=2026-01')).body.items.length,1);
  assert.equal((await call('/budget-copy','POST',{sourceMonth:'2025-12',month:'2026-01',person:'__family__'})).status,200);
  assert.equal((await call('/budget-items?month=2025-12')).body.items.length,13);
  for(const sourceMonth of ['2026-01','2026-13'])assert.equal((await call('/budget-copy','POST',{sourceMonth,month:'2026-01',person:user.id})).status,400);
  assert.equal((await call('/budget-copy','POST',{sourceMonth:'2020-01',month:'2026-02',person:user.id})).status,404);
  assert.equal((await call('/budget-copy','POST',{sourceMonth:'2025-12',month:'2026-02',person:'unknown'})).status,400);
  const hid=crypto.randomUUID();database.prepare('INSERT INTO households VALUES (?,?,?)').run(hid,'Other','now');
  database.prepare("INSERT INTO budget_items (id,household_id,month,person,owner_type,group_name,label,created_at,updated_at) VALUES (?,?,?,'__family__','family','primary','Private','now','now')").run(crypto.randomUUID(),hid,'2020-02');
  assert.equal((await call('/budget-copy','POST',{sourceMonth:'2020-02',month:'2026-02',person:'__family__'})).status,404);
 }finally{database.close();}
});
test('selected month includes history beyond latest 1000 transactions',async()=>{
 const {database,call,user}=await fixture();
 try{
  const account=(await call('/accounts','POST',{name:'BCA',holder:'Suami',openingBalance:10000})).body.account;
  const stmt=database.prepare("INSERT INTO transactions (id,household_id,type,amount,title,category,person,member_id,account_id,occurred_on,created_by,created_at) VALUES (?,?,'expense',1,'Test','Groceries',?,?,?,?,?,?)");
  for(let i=0;i<1002;i++)stmt.run(String(i),user.household_id,user.name,user.id,account.id,i===0?'2020-01-02':'2026-09-01',user.id,'2026-09-01');
  const res=await call('/state?month=2020-01');assert.equal(res.status,200);assert.ok(res.body.transactions.some(t=>t.id==='0'));
  assert.equal((await call('/state?month=2026-09')).body.transactions.filter(t=>t.occurred_on.startsWith('2026-09')).length,1001);
  assert.equal((await call('/state?month=2026-13')).status,400);
 }finally{database.close();}
});
test('delete current budget is limited to selected month and scope; transactions remain intact',async()=>{
 const {database,call,user}=await fixture();try{
 await call('/budget-template','POST',{month:'2026-10',person:'__family__'});
 await call('/budget-template','POST',{month:'2026-09',person:'__family__'});
 await call('/budget-template','POST',{month:'2026-10',person:user.id});
 const account=(await call('/accounts','POST',{name:'BCA',holder:'Owner',openingBalance:1000000})).body.account;
 await call('/transactions','POST',{type:'expense',amount:10000,title:'Belanja',category:'Groceries',person:'__family__',accountId:account.id,date:'2026-10-01'});
 assert.equal((await call('/budget-items?month=2026-10&person=__family__','DELETE')).status,200);
 assert.equal((await call('/budget-items?month=2026-10')).body.items.filter(i=>i.owner_type==='family').length,0);
 assert.equal((await call('/budget-items?month=2026-10')).body.items.filter(i=>i.member_id===user.id).length,12);
 assert.equal((await call('/budget-items?month=2026-09')).body.items.length,12);
 assert.equal((await call('/state?month=2026-10')).body.transactions.length,1);
 assert.equal((await call('/budget-items?month=2026-10','DELETE')).status,400);
 assert.equal((await call('/budget-items?month=2026-13&person=__family__','DELETE')).status,400);
 assert.equal((await call('/budget-items?month=2026-10&person=unknown','DELETE')).status,400);
 assert.equal((await call('/budget-items?month=2026-10&person=__family__','DELETE')).body.deleted,0);
 assert.equal((await call('/budget-copy','POST',{month:'2026-10',sourceMonth:'2026-09',person:'__family__'})).status,200);
 }finally{database.close()}
});
