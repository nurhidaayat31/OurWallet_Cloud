import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {localAdapter} from './local-adapter.js';
import {makeApi} from '../src/api.js';
import {init,initFinance} from '../src/db.js';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const env={ALLOW_PASSWORD_AUTH:'1',SESSION_SECRET:'a-long-test-session-secret-for-signatures',SETUP_SECRET:'a-long-test-bootstrap-secret'};
async function fixture(){
 const database=new DatabaseSync(':memory:'),db=localAdapter(database);let api=makeApi(db,env),cookie='';
 const call=async(path,method='GET',body)=>{const r=await api(new Request('http://localhost/api'+path,{method,headers:{Cookie:cookie},body:body?JSON.stringify(body):undefined}));return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};};
 cookie=(await call('/setup','POST',{secret:env.SETUP_SECRET,name:'Owner',email:'owner@example.com',password:'password-yang-kuat-123'})).cookie;
 const user=(await call('/state')).body.user;
 return {database,db,call,user,setApi(next){api=next}};
}
test('budget loading is independent of incompatible recurring tables and preserves budget values',async()=>{
 const f=await fixture();try{
 f.database.exec("CREATE TABLE recurring_rules (id TEXT PRIMARY KEY,household_id TEXT,title TEXT); CREATE TABLE budgets (household_id TEXT,month TEXT,expected_income INTEGER,needs_limit INTEGER,wants_limit INTEGER,savings_target INTEGER,PRIMARY KEY(household_id,month))");
 f.database.prepare('INSERT INTO budgets VALUES (?,?,?,?,?,?)').run(f.user.household_id,'2026-10',1000000,500000,200000,100000);
 const r=await f.call('/budget?month=2026-10');assert.equal(r.status,200);assert.equal(r.body.budget.needs_limit,500000);
 assert.equal((await f.call('/budget-items?month=2026-10')).status,200);
 }finally{f.database.close()}
});
test('migrates saved_amount goals and missing recurring columns before creating indexes',async()=>{
 const f=await fixture();try{
 f.database.exec("CREATE TABLE goals (id TEXT PRIMARY KEY,household_id TEXT,name TEXT,target_amount INTEGER,saved_amount INTEGER); INSERT INTO goals VALUES ('g','home','Emergency',1000,200); CREATE TABLE recurring_rules (id TEXT PRIMARY KEY,household_id TEXT,title TEXT); INSERT INTO recurring_rules VALUES ('r','home','Legacy rule')");
 await initFinance(f.db);assert.equal(f.database.prepare('SELECT current_amount FROM goals').get().current_amount,200);
 assert.equal(f.database.prepare('SELECT active FROM recurring_rules').get().active,0);
 await initFinance(f.db);assert.equal(f.database.prepare('SELECT current_amount FROM goals').get().current_amount,200);
 }finally{f.database.close()}
});
test('recurring generation stays within 50 queries on cold reads with 30 monthly rules',async()=>{
 const f=await fixture();try{
 await initFinance(f.db);
 const stmt=f.database.prepare("INSERT INTO recurring_rules (id,household_id,type,title,amount,category,person,account_id,day_of_month,start_date,created_by,created_at,updated_at) VALUES (?,?,'expense','Bill',1,'Tagihan Rumah','Owner','a',31,'2026-01-01',?,'now','now')");
 for(let i=0;i<30;i++)stmt.run('rule'+i,f.user.household_id,f.user.id);
 let queries=0;f.setApi(makeApi({exec:async(...args)=>{if(++queries>50)throw Error('Too many subrequests.');return f.db.exec(...args)}},env));
 const r=await f.call('/recurring?date=2026-10-01');assert.equal(r.status,200);assert.ok(queries<=50);assert.equal(f.database.prepare('SELECT COUNT(*) AS n FROM recurring_instances').get().n,120);
 queries=0;assert.equal((await f.call('/recurring?date=2026-10-01')).status,200);assert.equal(f.database.prepare('SELECT COUNT(*) AS n FROM recurring_instances').get().n,120);
 }finally{f.database.close()}
});
const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8').replace(/^boot\(\);$/m,'');
function app(){const c=vm.createContext({document:{addEventListener(){},querySelector(){return null;}},window:{addEventListener(){}},localStorage:{getItem(){return null}},setInterval(){},setTimeout(){},clearTimeout(){},console:{warn(){}}});vm.runInContext(source+"\nrender=()=>{};globalThis.toasts=[];toast=m=>toasts.push(m);globalThis.app={state,refresh,changeMonth};",c);return c;}
test('changing request IDs do not repeat notifications and background refresh stays silent',async()=>{
 const c=app(),a=c.app;let n=0;
 c.request=async(path)=>{if(path.startsWith('/state'))return {transactions:[],accounts:[],members:[]};if(path.startsWith('/budget?'))throw Error(`Permintaan gagal diproses. Kode: request-${++n}`);return path.startsWith('/budget-items')?{items:[]}:path==='/goals'?{goals:[]}:{rules:[],instances:[]};};
 await a.refresh();await a.refresh();assert.equal(c.toasts.length,1);
 await a.refresh({notifyFeatureErrors:false});assert.equal(c.toasts.length,1);assert.equal(a.state.featureErrors.length,1);
 c.request=async path=>path.startsWith('/state')?{transactions:[],accounts:[],members:[]}:path.startsWith('/budget?')?{budget:{month:a.state.month}}:path.startsWith('/budget-items')?{items:[]}:path==='/goals'?{goals:[]}:{rules:[],instances:[]};await a.refresh({notifyFeatureErrors:false});assert.equal(a.state.featureErrors.length,0);
});
test('changing transaction month still succeeds when the Budget module fails',async()=>{
 const c=app(),a=c.app;a.state.month='2026-01';
 c.request=async path=>{if(path.startsWith('/state'))return {transactions:[],accounts:[],members:[]};if(path.startsWith('/budget?'))throw Error('DB Budget unavailable');return {items:[]};};
 await a.changeMonth('2025-12');assert.equal(a.state.month,'2025-12');assert.equal(a.state.budget,null);assert.equal(a.state.featureErrors.length,1);
});
test('concurrent recurring payments create one transaction and a failed status update can be retried safely',async()=>{
 const f=await fixture();try{
 const account=(await f.call('/accounts','POST',{name:'BCA',holder:'Owner',openingBalance:1000000})).body.account;
 const rule=(await f.call('/recurring','POST',{type:'expense',amount:100000,title:'Bill',category:'Tagihan Rumah',person:'__family__',accountId:account.id,dayOfMonth:1,startDate:'2026-10-01'})).body.rule;
 let instances=(await f.call('/recurring?date=2026-10-01')).body.instances.filter(x=>x.rule_id===rule.id);
 const pending=instances[0];
 const both=await Promise.all([f.call('/recurring/instances/'+pending.id+'/pay','POST',{}),f.call('/recurring/instances/'+pending.id+'/pay','POST',{})]);
 assert.ok(both.some(x=>x.status===200));
 assert.equal(f.database.prepare('SELECT COUNT(*) AS n FROM transactions').get().n,1);
 const next=instances[1];let failed=false;
 f.setApi(makeApi({exec:async(sql,args)=>{if(!failed&&sql.startsWith('UPDATE recurring_instances')){failed=true;throw Error('Simulated interruption');}return f.db.exec(sql,args)}},env));
 assert.equal((await f.call('/recurring/instances/'+next.id+'/pay','POST',{})).status,500);
 assert.equal((await f.call('/recurring/instances/'+next.id+'/pay','POST',{})).status,200);
 assert.equal(f.database.prepare('SELECT COUNT(*) AS n FROM transactions').get().n,2);
 assert.equal((await f.call('/state')).body.accounts[0].balance,800000);
 }finally{f.database.close()}
});
test('editing goal metadata alone preserves saved progress',async()=>{
 const f=await fixture();try{
 const goal=(await f.call('/goals','POST',{name:'Emergency',targetAmount:1000,currentAmount:200})).body.goal;
 assert.equal((await f.call('/goals/'+goal.id,'PATCH',{name:'Emergency updated',targetAmount:1000})).status,200);
 assert.equal((await f.call('/goals')).body.goals[0].current_amount,200);
 }finally{f.database.close()}
});
test('legacy category budgets are preserved and imported once without blocking monthly budget',async()=>{
 const f=await fixture();try{
 f.database.exec('CREATE TABLE budgets (id TEXT PRIMARY KEY,household_id TEXT,category TEXT,monthly_limit INTEGER)');
 f.database.prepare('INSERT INTO budgets VALUES (?,?,?,?)').run('old-budget',f.user.household_id,'Makanan',300000);
 assert.equal((await f.call('/budget')).status,200);
 const items=(await f.call('/budget-items')).body.items;
 assert.equal(items.length,1);assert.equal(items[0].target_max,300000);assert.match(items[0].categories,/Makanan & Minuman/);
 assert.equal(f.database.prepare('SELECT COUNT(*) AS n FROM budgets_legacy_category').get().n,1);
 f.setApi(makeApi(f.db,env));assert.equal((await f.call('/budget-items')).body.items.length,1);
 }finally{f.database.close()}
});
test('late background response cannot replace data for a newly selected month',async()=>{
 const c=app(),a=c.app;a.state.month='2026-01';let release;
 c.request=async path=>{
  if(path==='/state?month=2026-01')return new Promise(resolve=>release=resolve);
  if(path.startsWith('/state'))return {transactions:[{id:'December'}],accounts:[],members:[]};
  if(path.startsWith('/budget?'))return {budget:{month:'2025-12'}};
  return {items:[]};
 };
 const oldRefresh=a.refresh({notifyFeatureErrors:false});
 await a.changeMonth('2025-12');release({transactions:[{id:'January'}],accounts:[],members:[]});await oldRefresh;
 assert.equal(a.state.month,'2025-12');assert.equal(a.state.data.transactions[0].id,'December');assert.equal(a.state.budget.month,'2025-12');
});

test('two cold workers can migrate the same old core schema without duplicate-column errors',async()=>{
 const database=new DatabaseSync(':memory:');try{
 database.exec("CREATE TABLE transactions (id TEXT PRIMARY KEY,household_id TEXT,type TEXT,amount INTEGER,title TEXT,category TEXT,person TEXT,account_id TEXT,to_account_id TEXT,occurred_on TEXT,note TEXT,created_by TEXT,created_at TEXT); CREATE TABLE shortcut_tokens (id TEXT PRIMARY KEY,user_id TEXT,token_hash TEXT,name TEXT,created_at TEXT)");
 const db=localAdapter(database);await Promise.all([init(db),init(db)]);
 const columns=database.prepare('PRAGMA table_info(transactions)').all().map(x=>x.name);
 assert.ok(columns.includes('member_id'));assert.ok(columns.includes('updated_at'));
 }finally{database.close()}
});
