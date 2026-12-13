import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {localAdapter} from './local-adapter.js';
import {makeApi} from '../src/api.js';
import {init,initFinance} from '../src/db.js';

function harness(){
 const database=new DatabaseSync(':memory:');
 const api=makeApi(localAdapter(database),{ALLOW_PASSWORD_AUTH:'1',SESSION_SECRET:'a-long-test-session-secret-for-signatures',SETUP_SECRET:'a-long-test-bootstrap-secret'});
 let cookie='';
 const call=async(path,method='GET',data)=>{
  const req=new Request('http://localhost/api'+path,{method,headers:{...(cookie?{Cookie:cookie}:{}),...(data!==undefined?{'Content-Type':'application/json'}:{})},body:data!==undefined?JSON.stringify(data):undefined});
  const response=await api(req);const body=await response.json();if(response.headers.get('set-cookie'))cookie=response.headers.get('set-cookie').split(';')[0];
  return {status:response.status,body};
 };
 return {database,call,get cookie(){return cookie;}};
}

async function setupBasic(h){
 let r=await h.call('/setup','POST',{secret:'a-long-test-bootstrap-secret',householdName:'Keluarga',name:'Nur',email:'nur@example.com',password:'password-yang-kuat-123'});assert.equal(r.status,201);
 r=await h.call('/accounts','POST',{name:'BCA',holder:'Nur',openingBalance:1_000_000});assert.equal(r.status,201);return r.body.account.id;
}

test('existing old schemas migrate additively before new indexes are created',async()=>{
 const database=new DatabaseSync(':memory:');
 database.exec(`CREATE TABLE transactions (id TEXT PRIMARY KEY, household_id TEXT NOT NULL, type TEXT NOT NULL, amount INTEGER NOT NULL, title TEXT NOT NULL, category TEXT NOT NULL, person TEXT NOT NULL, account_id TEXT NOT NULL, to_account_id TEXT, occurred_on TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL, created_at TEXT NOT NULL)`);
 database.exec(`CREATE TABLE shortcut_tokens (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, name TEXT NOT NULL, created_at TEXT NOT NULL)`);
 database.exec(`CREATE TABLE budget_items (id TEXT PRIMARY KEY, household_id TEXT NOT NULL, month TEXT NOT NULL, person TEXT NOT NULL, group_name TEXT NOT NULL, label TEXT NOT NULL, categories TEXT NOT NULL DEFAULT '', target_min INTEGER NOT NULL DEFAULT 0, target_max INTEGER NOT NULL DEFAULT 0, cadence TEXT NOT NULL DEFAULT 'monthly', sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);
 const db=localAdapter(database);
 await init(db);await initFinance(db);
 const txCols=database.prepare('PRAGMA table_info(transactions)').all().map(x=>x.name);
 const budgetCols=database.prepare('PRAGMA table_info(budget_items)').all().map(x=>x.name);
 assert.ok(txCols.includes('member_id'));assert.ok(txCols.includes('updated_at'));
 assert.ok(budgetCols.includes('member_id'));assert.ok(budgetCols.includes('owner_type'));
 assert.ok(database.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_transactions_member'").get());
 assert.ok(database.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='idx_budget_items_owner'").get());
 database.close();
});

test('transaction can be edited in place and balance is recalculated after reversing old transaction',async()=>{
 const h=harness(),accountId=await setupBasic(h);
 let r=await h.call('/transactions','POST',{type:'expense',amount:200000,title:'Belanja',category:'Groceries',person:'Nur',accountId,date:'2026-09-20',note:'lama'});assert.equal(r.status,201);const tid=r.body.transaction.id;
 let state=(await h.call('/state')).body;assert.equal(state.accounts[0].balance,800000);assert.equal(state.transactions.length,1);
 r=await h.call('/transactions/'+tid,'PATCH',{type:'expense',amount:350000,title:'Belanja bulanan',category:'Groceries',person:state.user.id,accountId,date:'2026-09-21',note:'dikoreksi'});assert.equal(r.status,200);
 state=(await h.call('/state')).body;assert.equal(state.accounts[0].balance,650000);assert.equal(state.transactions.length,1);assert.equal(state.transactions[0].amount,350000);assert.equal(state.transactions[0].occurred_on,'2026-09-21');assert.equal(state.transactions[0].member_id,state.user.id);
 h.database.close();
});

test('balance correction writes an audit trail but metadata-only account edit does not',async()=>{
 const h=harness(),accountId=await setupBasic(h);
 let r=await h.call('/accounts/'+accountId,'PATCH',{name:'BCA Utama',holder:'Nur',balance:1_250_000,adjustmentNote:'Cocokkan rekening koran'});assert.equal(r.status,200);assert.equal(r.body.adjusted,true);
 let state=(await h.call('/state')).body;assert.equal(state.balanceAdjustments.length,1);assert.equal(state.balanceAdjustments[0].balance_before,1_000_000);assert.equal(state.balanceAdjustments[0].balance_after,1_250_000);assert.equal(state.balanceAdjustments[0].difference,250_000);assert.equal(state.balanceAdjustments[0].note,'Cocokkan rekening koran');assert.equal(state.balanceAdjustments[0].created_by_name,'Nur');
 r=await h.call('/accounts/'+accountId,'PATCH',{name:'BCA Payroll',holder:'Nur',balance:1_250_000});assert.equal(r.status,200);state=(await h.call('/state')).body;assert.equal(state.balanceAdjustments.length,1);
 h.database.close();
});

test('recurring bills generate monthly instances, become overdue, and create one transaction when paid',async()=>{
 const h=harness(),accountId=await setupBasic(h);
 let state=(await h.call('/state')).body;
 let r=await h.call('/recurring','POST',{type:'expense',amount:150000,title:'Internet rumah',category:'Tagihan Rumah',person:state.user.id,accountId,dayOfMonth:10,startDate:'2026-09-01',note:'Bulanan'});assert.equal(r.status,201);const ruleId=r.body.rule.id;
 r=await h.call('/recurring?date=2026-09-26');assert.equal(r.status,200);assert.ok(r.body.rules.some(x=>x.id===ruleId&&x.member_id===state.user.id));
 const sept=r.body.instances.find(x=>x.rule_id===ruleId&&x.due_date==='2026-09-10');const oct=r.body.instances.find(x=>x.rule_id===ruleId&&x.due_date==='2026-10-10');assert.ok(sept);assert.equal(sept.display_status,'overdue');assert.ok(oct);assert.equal(oct.display_status,'pending');
 r=await h.call('/recurring/instances/'+sept.id+'/pay','POST',{});assert.equal(r.status,200);
 r=await h.call('/recurring?date=2026-09-26');const paid=r.body.instances.find(x=>x.id===sept.id);assert.equal(paid.display_status,'paid');assert.ok(paid.transaction_id);
 state=(await h.call('/state')).body;assert.equal(state.transactions.filter(x=>x.title==='Internet rumah').length,1);assert.equal(state.accounts[0].balance,850000);
 const duplicate=await h.call('/recurring/instances/'+sept.id+'/pay','POST',{});assert.equal(duplicate.status,409);
 h.database.close();
});

test('member ids keep transaction and budget ownership stable after a display-name change',async()=>{
 const h=harness(),accountId=await setupBasic(h);
 let r=await h.call('/members','POST',{name:'Istri',email:'istri@example.com',password:'another-safe-password'});assert.equal(r.status,201);
 let state=(await h.call('/state')).body;const wife=state.members.find(x=>x.email==='istri@example.com');assert.ok(wife);
 r=await h.call('/budget-items','POST',{month:'2026-09',person:wife.id,group:'primary',label:'Pribadi',categories:['Skincare'],targetMin:100000,targetMax:500000,cadence:'monthly'});assert.equal(r.status,201);
 r=await h.call('/transactions','POST',{type:'expense',amount:100000,title:'Skincare',category:'Skincare',person:wife.id,accountId,date:'2026-09-22',note:''});assert.equal(r.status,201);
 h.database.prepare('UPDATE users SET name=? WHERE id=?').run('Pasangan',wife.id);
 state=(await h.call('/state')).body;const tx=state.transactions.find(x=>x.title==='Skincare');assert.equal(tx.member_id,wife.id);assert.equal(tx.person,'Pasangan');
 const budget=(await h.call('/budget-items?month=2026-09')).body.items.find(x=>x.label==='Pribadi');assert.equal(budget.member_id,wife.id);assert.equal(budget.person,'Pasangan');
 h.database.close();
});
