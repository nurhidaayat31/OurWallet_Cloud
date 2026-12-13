import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {localAdapter} from './local-adapter.js';
import {makeApi} from '../src/api.js';

test('budgets track category spend and goals track savings progress',async()=>{
 const database=new DatabaseSync(':memory:');const api=makeApi(localAdapter(database),{ALLOW_PASSWORD_AUTH:'1',SESSION_SECRET:'a-long-test-session-secret-for-signatures',SETUP_SECRET:'a-long-test-bootstrap-secret'});
 let cookie='';
 async function call(path,method='GET',data){const req=new Request('http://localhost/api'+path,{method,headers:{...(cookie?{Cookie:cookie}:{})},body:data?JSON.stringify(data):undefined});const response=await api(req);return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};}
 let response=await call('/setup','POST',{secret:'a-long-test-bootstrap-secret',householdName:'Keluarga',name:'Suami',email:'suami@example.com',password:'password-yang-kuat-123'});cookie=response.cookie;
 await call('/accounts','POST',{name:'BCA',holder:'Suami',kind:'Bank',openingBalance:1000000});
 const accountId=(await call('/state')).body.accounts[0].id;

 // API aktif memakai budget per bulan/scope dan endpoint Goals terpisah.
 let responseItem=await call('/budget-items','POST',{month:'2026-10',person:'__family__',group:'primary',label:'Makanan',categories:['Makanan & Minuman'],targetMin:300000,targetMax:500000,cadence:'monthly'});
 assert.equal(responseItem.status,201);const budgetId=responseItem.body.item.id;
 assert.equal((await call('/budget-items','POST',{month:'2026-10',person:'__family__',group:'primary',label:'Invalid',categories:['TidakAda'],targetMax:100,cadence:'monthly'})).status,400);
 assert.equal((await call('/budget-items/'+budgetId,'PATCH',{person:'__family__',group:'primary',label:'Makanan',categories:['Makanan & Minuman'],targetMin:300000,targetMax:300000,cadence:'monthly'})).status,200);
 let budgets=(await call('/budget-items?month=2026-10')).body.items;assert.equal(budgets.length,1);assert.equal(budgets[0].target_max,300000);
 assert.equal((await call('/transactions','POST',{type:'expense',title:'Makan',amount:50000,category:'Makanan & Minuman',person:'__family__',accountId,date:'2026-10-01'})).status,201);
 assert.equal((await call('/state?month=2026-10')).body.transactions.filter(x=>x.category==='Makanan & Minuman').reduce((sum,x)=>sum+x.amount,0),50000);
 assert.equal((await call('/budget-items/'+budgetId,'DELETE')).status,200);
 assert.equal((await call('/budget-items?month=2026-10')).body.items.length,0);

 let goalResp=await call('/goals','POST',{name:'Dana Darurat',icon:'🛟',targetAmount:1000000,currentAmount:200000,targetDate:'2027-01-01'});
 assert.equal(goalResp.status,201);const goalId=goalResp.body.goal.id;
 assert.equal((await call('/goals/'+goalId,'PATCH',{currentAmount:300000})).status,200);
 let goals=(await call('/goals')).body.goals;assert.equal(goals[0].current_amount,300000);
 assert.equal((await call('/goals/'+goalId,'PATCH',{currentAmount:-500000})).status,400);
 assert.equal((await call('/goals/'+goalId,'PATCH',{name:'Dana Darurat Keluarga',targetAmount:2000000,targetDate:''})).status,200);
 goals=(await call('/goals')).body.goals;assert.equal(goals[0].name,'Dana Darurat Keluarga');assert.equal(goals[0].current_amount,300000);assert.equal(goals[0].target_date,'');
 assert.equal((await call('/goals/'+goalId,'DELETE')).status,200);
 assert.equal((await call('/goals')).body.goals.length,0);

 // A Shortcut token must not be able to manage budgets or goals.
 await call('/accounts','POST',{name:'x',holder:'x',kind:'Bank',openingBalance:0});
 const tokenResp=await call('/shortcut/tokens','POST',{name:'iPhone',accountId});
 const shortcutReq=async(path,method,data)=>{const req=new Request('http://localhost/api'+path,{method,headers:{Authorization:'Bearer '+tokenResp.body.token},body:data?JSON.stringify(data):undefined});return api(req);};
 assert.equal((await shortcutReq('/budget-items','POST',{month:'2026-10',person:'__family__',group:'primary',label:'x',categories:['Makanan & Minuman'],targetMax:1})).status,403);
 assert.equal((await shortcutReq('/goals','POST',{name:'x',targetAmount:1})).status,403);
 database.close();
});
