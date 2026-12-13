import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {localAdapter} from './local-adapter.js';
import {makeApi} from '../src/api.js';

test('Shortcut tracks bank accounts only; e-wallet topups and cash withdrawals are expenses',async()=>{
 const database=new DatabaseSync(':memory:');
 const api=makeApi(localAdapter(database),{ALLOW_PASSWORD_AUTH:'1',SESSION_SECRET:'a-long-test-session-secret-for-signatures',SETUP_SECRET:'a-long-test-bootstrap-secret'});
 let cookie='',token='';
 async function call(path,method='GET',data,headers={}){
  const response=await api(new Request('https://example.com/api'+path,{method,headers:{...(cookie?{Cookie:cookie}:{}),...headers},body:data?JSON.stringify(data):undefined}));
  return {status:response.status,data:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
 }
 const setup=await call('/setup','POST',{secret:'a-long-test-bootstrap-secret',name:'User',email:'a@example.com',password:'password-yang-kuat-123'});cookie=setup.cookie;
 assert.equal((await call('/accounts','POST',{name:'BCA',holder:'Suami',kind:'Dompet digital',openingBalance:500000})).status,201);
 assert.equal((await call('/accounts','POST',{name:'Mandiri',holder:'User',kind:'Tunai',openingBalance:100000})).status,201);
 let accounts=(await call('/state')).data.accounts;
 const bca=accounts.find(a=>a.name==='BCA'),mandiri=accounts.find(a=>a.name==='Mandiri');
 assert.equal(bca.kind,'Rekening bank');
 assert.equal(mandiri.kind,'Rekening bank');
 const created=await call('/shortcut/tokens','POST',{name:'iPhone',accountId:bca.id});assert.equal(created.status,201);token=created.data.token;
 cookie='';const bearer={Authorization:`Bearer ${token}`};
 const shortcutAccounts=(await call('/shortcut/accounts','GET',null,bearer)).data.accounts;
 assert.equal(shortcutAccounts.length,2);
 assert.ok(shortcutAccounts.every(a=>/bank/i.test(a.kind)));

 const skincare=await call('/shortcut/quick-expense','POST',{text:'beli skincare 20rb',date:'2026-09-25'},bearer);
 assert.equal(skincare.status,201);assert.equal(skincare.data.transaction.category,'Skincare');
 const fuel=await call('/shortcut/quick-expense','POST',{text:'isi bensin 100rb',date:'2026-09-25'},bearer);
 assert.equal(fuel.status,201);assert.equal(fuel.data.transaction.category,'BBM');

 const topup=await call('/shortcut/quick-expense','POST',{text:'top up GoPay 50rb dari BCA',date:'2026-09-25'},bearer);
 assert.equal(topup.status,201);
 assert.equal(topup.data.transaction.type,'expense');
 assert.equal(topup.data.transaction.category,'Top Up E-Wallet');
 assert.equal(topup.data.transaction.account_id,bca.id);
 assert.equal(topup.data.transaction.to_account_id,null);

 const topupOvo=await call('/shortcut/quick-expense','POST',{text:'isi saldo OVO 25rb',date:'2026-09-25'},bearer);
 assert.equal(topupOvo.status,201);assert.equal(topupOvo.data.transaction.category,'Top Up E-Wallet');

 const withdraw=await call('/shortcut/quick-expense','POST',{text:'tarik tunai 30rb dari BCA',date:'2026-09-25'},bearer);
 assert.equal(withdraw.status,201);
 assert.equal(withdraw.data.transaction.type,'expense');
 assert.equal(withdraw.data.transaction.category,'Tarik Tunai');
 assert.equal(withdraw.data.transaction.account_id,bca.id);
 assert.equal(withdraw.data.transaction.to_account_id,null);

 const transfer=await call('/shortcut/quick-expense','POST',{text:'transfer 40rb dari BCA ke Mandiri',date:'2026-09-25'},bearer);
 assert.equal(transfer.status,201);assert.equal(transfer.data.transaction.type,'transfer');assert.equal(transfer.data.transaction.to_account_id,mandiri.id);

 cookie=(await call('/login','POST',{email:'a@example.com',password:'password-yang-kuat-123'})).cookie;
 const finalAccounts=(await call('/state')).data.accounts;
 assert.equal(finalAccounts.find(a=>a.id===bca.id).balance,235000);
 assert.equal(finalAccounts.find(a=>a.id===mandiri.id).balance,140000);
 database.close();
});
