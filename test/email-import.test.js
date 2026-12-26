import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {makeApi} from '../src/api.js';
import {localAdapter} from './local-adapter.js';
import {parseBcaEmail} from '../src/email-parser.js';
const sample=`Status : Berhasil
Tanggal Transaksi : 24 Okt 2026 09:53:21
Jenis Transaksi : Pembayaran QRIS
Pembayaran Ke : GRAB FOOD
Sumber Dana : TAHAPAN XPRESI - 1234****56
Total Bayar : IDR 82,100.00
Nomor Referensi : TEST-REF-000001`;
const base={messageId:'abcdef0123456789',sender:'bca@bca.co.id',subject:'Internet Transaction Journal',text:sample,authenticated:true};
async function setup(mode='review',openingBalance=1000000){
 const database=new DatabaseSync(':memory:');const db=localAdapter(database),api=makeApi(db,{ALLOW_PASSWORD_AUTH:'1',SESSION_SECRET:'a-strong-session-secret-for-tests',SETUP_SECRET:'a-test-bootstrap-secret'});let cookie;
 async function call(path,method='GET',data,token){const r=await api(new Request('https://example.com/api'+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{Cookie:cookie||''})},body:data?JSON.stringify(data):undefined}));const c=r.headers.get('set-cookie');if(c)cookie=c.split(';')[0];return {status:r.status,data:await r.json()};}
 await call('/setup','POST',{secret:'a-test-bootstrap-secret',name:'Owner',email:'owner@example.com',password:'password-test-123456'});
 await call('/accounts','POST',{name:'BCA',holder:'Owner',kind:'Rekening bank',openingBalance});
 const accountId=(await call('/state')).data.accounts[0].id;
 const integration=(await call('/email/integrations','POST',{accountId,accountMask:'1234****56',mode})).data;
 const ingest=(changes={})=>call('/email/ingest','POST',{...base,...changes},integration.token);
 return {db,database,api,call,accountId,integration,ingest,close:()=>database.close(),transactions:()=>database.prepare('SELECT * FROM transactions').all()};
}
test('email parser reads sample QRIS and decimal formats without reading PAN as money',()=>{
 const p=parseBcaEmail(sample);assert.equal(p.amount,82100);assert.equal(p.date,'2026-10-24');assert.equal(p.mask,'1234****56');assert.equal(p.autoEligible,true);
 assert.equal(parseBcaEmail(sample.replace('82,100.00','82.100,00')).amount,82100);
 assert.equal(parseBcaEmail(sample.replace('82,100.00','82,100.50')).amount,null);
 assert.equal(parseBcaEmail(sample.replace('24 Okt','31 Feb')).date,'');
 assert.equal(parseBcaEmail(sample+'\nTotal Bayar : IDR 10,000.00').autoEligible,false);
});
test('review then approve creates a categorized expense once and updates balance',async t=>{
 const a=await setup();t.after(a.close);const received=await a.ingest();assert.equal(received.data.status,'review');assert.equal(a.transactions().length,0);
 const event=(await a.call('/email/imports')).data.imports[0];
 const values={...event.parsed,category:''};
 assert.equal((await a.call('/email/imports/'+event.id+'/approve','POST',values)).data.status,'posted');
 await a.call('/email/imports/'+event.id+'/approve','POST',values);await a.ingest();
 assert.equal(a.transactions().length,1);assert.equal(a.transactions()[0].category,'Makanan & Minuman');
 assert.equal((await a.call('/state')).data.accounts[0].balance,917900);
 assert.equal(a.database.prepare('SELECT token_hash FROM email_integrations').get().token_hash.includes('owe_'),false);
 assert.equal((await a.call('/email/imports')).data.imports[0].payload,undefined);
});
test('auto mode posts valid authenticated QRIS and deduplicates by reference across message IDs',async t=>{
 const a=await setup('auto');t.after(a.close);
 const results=await Promise.all([a.ingest(),a.ingest({messageId:'bbbbbbbb00000000'})]);
 assert.ok(results.every(r=>r.status===200));assert.equal(a.transactions().length,1);
 assert.equal((await a.call('/state')).data.accounts[0].balance,917900);
});
test('authenticated incoming transfer auto-posts as income in auto mode and can be edited in review mode',async t=>{
 const a=await setup('auto');t.after(a.close);const r=await a.ingest({text:sample.replace('Pembayaran QRIS','Transfer Masuk')});assert.equal(r.data.status,'posted');
 assert.equal(a.transactions().length,1);assert.equal(a.transactions()[0].type,'income');assert.equal((await a.call('/state')).data.accounts[0].balance,1082100);
 const b=await setup('review');t.after(b.close);
 assert.equal((await b.ingest({text:sample.replace('Pembayaran QRIS','Transfer Masuk')})).data.status,'review');
 const event=(await b.call('/email/imports')).data.imports[0];assert.equal(event.parsed.type,'income');
 const approval=await b.call('/email/imports/'+event.id+'/approve','POST',{...event.parsed,type:'income',title:'Gaji Oktober'});assert.equal(approval.status,200);assert.equal(b.transactions()[0].type,'income');assert.equal(b.transactions()[0].category,'Gaji');
});
test('authentication, mask mismatch, missing reference, and unknown format prevent auto posting',async t=>{
 for(const change of [{authenticated:false},{text:sample.replace('1234****56','9999****99')},{text:sample.replace('Nomor Referensi : TEST-REF-000001','')},{text:sample.replace('Pembayaran QRIS','Transfer BI-FAST')}]){
  const a=await setup('auto');try{assert.equal((await a.ingest(change)).data.status,'review');assert.equal(a.transactions().length,0);}finally{a.close();}
 }
});
test('insufficient balance retains review and does not corrupt account balance',async t=>{
 const a=await setup('auto',1000);t.after(a.close);assert.equal((await a.ingest()).data.status,'review');assert.equal(a.transactions().length,0);
 const event=(await a.call('/email/imports')).data.imports[0];assert.equal((await a.call('/email/imports/'+event.id+'/approve','POST',event.parsed)).status,409);
});
test('similar manual transaction forces review rather than double counting',async t=>{
 const a=await setup('auto');t.after(a.close);
 await a.call('/transactions','POST',{type:'expense',amount:82100,title:'Pesanan makan',category:'Makanan & Minuman',accountId:a.accountId,date:'2026-10-24'});
 assert.equal((await a.ingest()).data.status,'review');assert.equal(a.transactions().length,1);
 assert.match((await a.call('/email/imports')).data.imports[0].reason,/ganda/);
});
test('failed transactions and OTP do not create transactions',async t=>{
 const a=await setup('auto');t.after(a.close);
 assert.equal((await a.ingest({text:sample.replace('Berhasil','Gagal')})).data.status,'ignored');
 assert.equal((await a.ingest({messageId:'bbbbbbbb00000000',text:'Kode OTP Anda adalah 123456'})).data.status,'ignored');assert.equal(a.transactions().length,0);
});
test('scoped token cannot read other routes, paused/revoked tokens cannot ingest, sender is filtered',async t=>{
 const a=await setup('auto');t.after(a.close);
 assert.equal((await a.call('/state','GET',null,a.integration.token)).status,403);
 assert.equal((await a.call('/email/integrations','GET',null,a.integration.token)).status,403);
 assert.equal((await a.ingest({sender:'attacker@example.com'})).data.status,'ignored');
 await a.call('/email/integrations/'+a.integration.id,'PATCH',{active:0,mode:'auto'});assert.equal((await a.ingest()).status,401);
 await a.call('/email/integrations/'+a.integration.id,'PATCH',{active:1,mode:'auto'});assert.equal((await a.ingest()).data.status,'posted');
 await a.call('/email/integrations/'+a.integration.id,'DELETE');assert.equal((await a.ingest()).status,401);
 assert.equal((await a.call('/email/integrations/'+a.integration.id,'PATCH',{active:1,mode:'auto'})).status,409);
});
test('other household member cannot read or approve an integration owner import',async t=>{
 const a=await setup();t.after(a.close);await a.ingest();const event=(await a.call('/email/imports')).data.imports[0];
 await a.call('/members','POST',{name:'Member',email:'member@example.com',password:'member-password-123'});
 await a.call('/login','POST',{email:'member@example.com',password:'member-password-123'});
 assert.equal((await a.call('/email/imports')).data.imports.length,0);assert.equal((await a.call('/email/integrations')).data.integrations.length,0);
 assert.equal((await a.call('/email/imports/'+event.id+'/approve','POST',event.parsed)).status,404);
 assert.equal((await a.call('/email/integrations/'+a.integration.id,'DELETE')).status,404);
});
test('a failed status update retries the same deterministic transaction without adding another',async t=>{
 const a=await setup('auto');t.after(a.close);const original=a.db.exec;let fail=true;
 a.db.exec=async(sql,args)=>{if(fail&&sql.startsWith("UPDATE email_imports SET status='posted'")){fail=false;throw Error('Simulated update interruption');}return original(sql,args);};
 assert.equal((await a.ingest()).status,500);assert.equal(a.transactions().length,1);
 assert.equal((await a.ingest()).data.status,'posted');assert.equal(a.transactions().length,1);
});
test('transfer review requires a different destination and preserves total balance',async t=>{
 const a=await setup();t.after(a.close);await a.call('/accounts','POST',{name:'Mandiri',holder:'Owner',kind:'Rekening bank',openingBalance:0});const toAccountId=(await a.call('/state')).data.accounts.find(x=>x.name==='Mandiri').id;
 await a.ingest({text:sample.replace('Pembayaran QRIS','Transfer')});const event=(await a.call('/email/imports')).data.imports[0];
 const values={...event.parsed,type:'transfer',toAccountId:a.accountId};assert.equal((await a.call('/email/imports/'+event.id+'/approve','POST',values)).status,400);
 values.toAccountId=toAccountId;assert.equal((await a.call('/email/imports/'+event.id+'/approve','POST',values)).status,200);
 const accounts=(await a.call('/state')).data.accounts;assert.equal(accounts.reduce((sum,a)=>sum+a.balance,0),1000000);
});
test('rejection persists across retries and archived account cannot post',async t=>{
 const a=await setup();t.after(a.close);await a.ingest();const event=(await a.call('/email/imports')).data.imports[0];
 assert.equal((await a.call('/email/imports/'+event.id+'/reject','POST',{})).data.status,'rejected');assert.equal((await a.ingest()).data.status,'rejected');assert.equal(a.transactions().length,0);
});
test('pagination preserves rows with identical timestamps',async t=>{
 const a=await setup();t.after(a.close);await a.ingest();const template=a.database.prepare('SELECT * FROM email_imports').get();
 for(let i=0;i<55;i++)a.database.prepare('INSERT INTO email_imports (id,household_id,integration_id,user_id,account_id,message_key,dedupe_key,payload,status,reason,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(String(i).padStart(64,'0'),template.household_id,template.integration_id,template.user_id,template.account_id,'msg'+i,'ref'+i,template.payload,'review','',template.created_at);
 const first=(await a.call('/email/imports')).data,second=(await a.call('/email/imports?before='+encodeURIComponent(first.nextCursor))).data;
 assert.equal(first.imports.length,50);assert.equal(first.hasMore,true);assert.equal(second.imports.length,6);assert.equal(new Set([...first.imports,...second.imports].map(x=>x.id)).size,56);
});
test('archived source account and invalid dates cannot create a transaction',async t=>{
 const a=await setup('auto');t.after(a.close);await a.db.exec('UPDATE accounts SET archived=1 WHERE id=?',[a.accountId]);
 assert.equal((await a.ingest()).data.status,'review');assert.equal(a.transactions().length,0);
 const event=(await a.call('/email/imports')).data.imports[0];
 assert.equal((await a.call('/email/imports/'+event.id+'/approve','POST',event.parsed)).status,409);
 assert.equal((await a.call('/email/imports/'+event.id+'/approve','POST',{...event.parsed,date:'2026-02-31'})).status,400);
});

test('AUDIT: rejecting concurrently with posting cannot leave rejected status with a transaction',async t=>{
 const a=await setup();t.after(a.close);await a.ingest();const event=(await a.call('/email/imports')).data.imports[0];
 const original=a.db.exec;let triggered=false,interrupt=false;
 a.db.exec=async(sql,args)=>{
  if(interrupt&&sql.startsWith("UPDATE email_imports SET status='posted'")){interrupt=false;throw Error('Crash after insert');}
  if(!triggered&&sql.startsWith("UPDATE email_imports SET status='rejected'")){
   triggered=true;interrupt=true;const approved=await a.call('/email/imports/'+event.id+'/approve','POST',event.parsed);assert.equal(approved.status,500);
  }
  return original(sql,args);
 };
 await a.call('/email/imports/'+event.id+'/reject','POST',{});
 const stored=a.database.prepare('SELECT status FROM email_imports WHERE id=?').get(event.id);
 assert.equal(a.transactions().length,1);assert.notEqual(stored.status,'rejected');
});

test('AUDIT: sync health is stored without arbitrary error text and only visible to integration owner',async t=>{
 const a=await setup();t.after(a.close);const health={ok:true,error:'',processed:2,failed:0,backlog:3};
 assert.equal((await a.call('/email/sync-status','POST',health,a.integration.token)).status,200);
 const i=(await a.call('/email/integrations')).data.integrations[0];assert.ok(i.last_attempt);assert.ok(i.last_success);assert.equal(i.processed,2);assert.equal(i.backlog,3);
 assert.equal((await a.call('/email/sync-status','POST',{...health,error:'malicious full email body'},a.integration.token)).status,400);
 await a.call('/email/sync-status','POST',{...health,ok:false,error:'gmail_error',failed:1},a.integration.token);
 const failed=(await a.call('/email/integrations')).data.integrations[0];assert.equal(failed.last_success,i.last_success);assert.equal(failed.last_error,'gmail_error');
 assert.equal((await a.call('/email/imports','GET',null,a.integration.token)).status,403);
});
test('AUDIT: pending status filter and counts keep pending reviews visible despite many posted imports',async t=>{
 const a=await setup();t.after(a.close);await a.ingest();const first=(await a.call('/email/imports')).data.imports[0];
 await a.ingest({messageId:'bbbb12345678',text:sample.replace('TEST-REF-000001','TEST-REF-000002')});
 await a.call('/email/imports/'+first.id+'/approve','POST',first.parsed);
 const result=(await a.call('/email/imports?status=review')).data;assert.equal(result.imports.length,1);assert.equal(result.counts.review,1);assert.equal(result.counts.posted,1);
 assert.equal((await a.call('/email/imports?status=invalid')).status,400);
});
test('AUDIT: rupiah currency must be explicit before automatic posting',async t=>{
 const a=await setup('auto');t.after(a.close);assert.equal((await a.ingest({text:sample.replace('IDR ','')})).data.status,'review');assert.equal(a.transactions().length,0);
});
test('AUDIT: case-normalized references remain deduplicated against pre-upgrade rows',async t=>{
 const a=await setup('auto');t.after(a.close);await a.ingest();
 await a.db.exec("UPDATE email_imports SET dedupe_key=lower(dedupe_key)");
 assert.equal((await a.ingest({messageId:'bbbb12345678',text:sample.replace('TEST-REF-000001','test-ref-000001')})).data.status,'posted');assert.equal(a.transactions().length,1);
});
test('AUDIT: querying similar transactions uses the compound index',async t=>{
 const a=await setup();t.after(a.close);
 const rows=a.database.prepare('EXPLAIN QUERY PLAN SELECT id FROM transactions WHERE household_id=? AND account_id=? AND amount=? AND occurred_on=? AND type=? LIMIT 1').all('h',a.accountId,82100,'2026-10-24','expense');
 assert.ok(rows.some(r=>r.detail.includes('idx_email_similar_transaction')));
});

const shopeePay = `Status : Berhasil
Tanggal Transaksi : 13 Nov 2026 18:46:36
Jenis Transaksi : Transfer ke BCA Virtual Account
Dari Rekening : 1234xxxx56
Nama Perusahaan/Produk : PT AIRPAY INTERNATIONAL INDONE / SHOPEEPAY
Nominal Bayar : IDR 50,000.00
Total Bayar : IDR 50,000.00
Nomor Referensi : VA-SHOPEE-001`;
const goPay = `Status : Successful
Transaction Date : 26 Apr 2026 19:59:31
Transfer Type : Transfer to BCA Virtual Account
Source of Fund : 1234xxxx56
Company/Product Name : PT DOMPET ANAK BANGSA / GOPAY TOPUP
Pay Amount : IDR 50,000.00
Admin Fee : IDR 1,000.00
Total Payment : IDR 51,000.00
Description :
Reference No. : ABCD1234-1234-5678-1234-5678ABCD1234`;
const conversion = `Status : Berhasil
Tanggal Transaksi : 11 Nov 2026 20:32:42
Jenis Transfer : Transfer ke rekening BCA
Dari Rekening : 1234xxxx56
Mata Uang Asal : IDR - Indonesian Rupiah
Mata Uang Tujuan : MYR - Malaysian Ringgit
Nominal Tujuan : MYR 500.00
Kurs : MYR 1.00 = IDR 4,496.02
Nominal : IDR 2,248,010.00
Nomor Referensi : FX-MYR-001`;
const biFast = `Status : Successful
Transaction Date : 22 Dec 2025 19:34:28
Transfer Type : Transfer to MANDIRI
Source of Fund : 1234xxxx56
Beneficiary Account
  Beneficiary Name : Example Recipient
  Beneficiary Bank : MANDIRI
  Beneficiary Account No. : 000000000001
Amount : IDR 15,000,000.00
Fee : IDR 2,500.00
Transfer Method : BI FAST
Transaction Purpose : Transfer of Wealth
Reference No. : BI-FAST-001`;

test('Indonesian and English wallet top-ups post the total bank debit and deduplicate retries', async t => {
 const a = await setup('auto');
 t.after(a.close);
 assert.equal((await a.ingest({text:shopeePay})).data.status, 'posted');
 const message = {text:goPay,messageId:'abcdef0123456780'};
 assert.equal((await a.ingest(message)).data.status, 'posted');
 assert.equal((await a.ingest({...message,messageId:'abcdef0123456781'})).data.duplicate, true);
 assert.deepEqual(a.transactions().map(({title,amount,category})=>[title,amount,category]), [
  ['Top up ShopeePay',50000,'Top Up E-Wallet'],
  ['Top up GoPay',51000,'Top Up E-Wallet'],
 ]);
 assert.equal((await a.call('/state')).data.accounts[0].balance,899000);
});

test('Virtual Account payments require the total and matching fee, and allow general VA products automatically', () => {
 for (const text of [
  goPay.replace('Total Payment : IDR 51,000.00',''),
  goPay.replace('Total Payment : IDR 51,000.00','Total Payment : IDR 50,000.00'),
  goPay.replace('Pay Amount : IDR 50,000.00','Pay Amount : IDR wrong'),
  goPay+'\nDari Rekening : 9876xxxx54',
 ]) assert.equal(parseBcaEmail(text).autoEligible,false);
 const generalVa = parseBcaEmail(goPay.replace('GOPAY TOPUP','UNRECOGNIZED PRODUCT'));
 assert.equal(generalVa.autoEligible,true);
 assert.equal(generalVa.type,'expense');
 assert.equal(generalVa.amount,51000);
 assert.equal(parseBcaEmail(goPay.replace('Successful','Failed')).failed,true);
});

test('IDR to MYR conversion posts only the IDR debit', async t => {
 const a = await setup('auto',3000000);
 t.after(a.close);
 assert.equal((await a.ingest({text:conversion})).data.status,'posted');
 const [transaction] = a.transactions();
 assert.equal(transaction.type,'expense');
 assert.equal(transaction.amount,2248010);
 assert.equal(transaction.to_account_id,null);
 assert.equal((await a.call('/state')).data.accounts[0].balance,751990);
 assert.equal(parseBcaEmail(conversion.replace('MYR - Malaysian Ringgit','USD - US Dollar')).autoEligible,false);
 assert.equal(parseBcaEmail(conversion.replace('Nominal : IDR 2,248,010.00','')).autoEligible,false);
});

test('BI-FAST between tracked accounts credits the principal and posts the fee separately once', async t => {
 const a = await setup('review',20000000);
 t.after(a.close);
 await a.call('/accounts','POST',{name:'Mandiri',holder:'Owner',kind:'Rekening bank',openingBalance:0});
 const destination = (await a.call('/state')).data.accounts.find(account=>account.name==='Mandiri');
 assert.equal((await a.ingest({text:biFast})).data.status,'review');
 assert.equal(a.transactions().length,0);
 const [event] = (await a.call('/email/imports')).data.imports;
 assert.equal(event.parsed.type,'expense');
 assert.equal(event.parsed.amount,15002500);
 assert.equal(event.parsed.transferPrincipal,15000000);
 assert.equal(event.parsed.transferFee,2500);
 assert.ok(!JSON.stringify(event.parsed).includes('000000000001'));
 const approval = {...event.parsed,type:'transfer',amount:15000000,toAccountId:destination.id};
 const path = '/email/imports/'+event.id+'/approve';
 const results = await Promise.all([a.call(path,'POST',approval),a.call(path,'POST',approval)]);
 assert.ok(results.every(result=>result.data.status==='posted'));
 assert.deepEqual(a.transactions().map(({type,amount,to_account_id})=>[type,amount,to_account_id]), [
  ['transfer',15000000,destination.id],['expense',2500,null],
 ]);
 const {accounts} = (await a.call('/state')).data;
 assert.equal(accounts.find(account=>account.id===a.accountId).balance,4997500);
 assert.equal(accounts.find(account=>account.id===destination.id).balance,15000000);
});

test('BI-FAST payment uses a single expense including the fee and accepts an x-masked integration', async t => {
 const a = await setup('auto',20000000);
 t.after(a.close);
 const i = await a.call('/email/integrations','POST',{accountId:a.accountId,accountMask:'1234xxxx56',mode:'auto'});
 assert.equal(i.status,201);
 assert.equal((await a.call('/email/ingest','POST',{...base,text:biFast},i.data.token)).data.status,'posted');
 assert.deepEqual(a.transactions().map(({type,amount})=>[type,amount]),[['expense',15002500]]);
});


const sameBca = `Status : Berhasil
Tanggal Transaksi : 13 Nov 2026 21:38:17
Jenis Transfer : Transfer ke rekening BCA
Dari Rekening : 1234xxxx56
Mata Uang Asal : IDR - Indonesian Rupiah
Rekening Tujuan : 0000000001
Mata Uang Tujuan : IDR - Indonesian Rupiah
Nominal Tujuan : IDR 10,000.00
Nomor Referensi : BCA-DOMESTIC-01`;

const livin = `Pembayaran Berhasil
Tanggal 22 Des 2024
Jam 08:26:10 WIB
Nominal Transaksi Rp 125.000,00
Biaya Transaksi
Rp 2.500,00
Total Transaksi: Rp 127.500,00
No. Referensi 702412220826101241
Sumber Dana
Pemilik Rekening
****5623`;

test('same-currency BCA transfer auto-posts Nominal Tujuan exactly once',async t=>{
 const a=await setup('auto');t.after(a.close);
 assert.equal((await a.ingest({text:sameBca})).data.status,'posted');
 assert.equal((await a.ingest({text:sameBca,messageId:'deadbeef00000001'})).data.duplicate,true);
 assert.equal(a.transactions().length,1);
 assert.equal(a.transactions()[0].amount,10000);
 assert.equal(a.transactions()[0].type,'expense');
 assert.equal((await a.call('/state')).data.accounts[0].balance,990000);
 assert.equal(parseBcaEmail(sameBca+'\nNominal : IDR 1,000.00').autoEligible,false);
 assert.equal(parseBcaEmail(sameBca.replace('IDR - Indonesian Rupiah','USD - US Dollar')).autoEligible,false);
});

test('replaying an old incomplete BCA email enriches only the matching pending import without posting it',async t=>{
 const a=await setup('auto');t.after(a.close);
 const original=sameBca.replace('Nominal Tujuan : IDR 10,000.00','');
 assert.equal((await a.ingest({text:original})).data.status,'review');
 assert.equal((await a.ingest({text:sameBca,messageId:'abcdef9999999999'})).data.status,'review');
 assert.equal((await a.call('/email/imports')).data.imports[0].parsed.amount,null);
 assert.equal((await a.ingest({text:sameBca})).data.status,'review');
 assert.equal((await a.call('/email/imports')).data.imports[0].parsed.amount,10000);
 assert.equal((await a.ingest({text:sameBca})).data.status,'review');
 assert.equal(a.transactions().length,0);
});

test('Livin routes to a separate bank integration and automatically records a verified total',async t=>{
 const a=await setup('auto');t.after(a.close);
 const config={accountId:a.accountId,accountMask:'****5623',mode:'auto',provider:'mandiri'};
 const i=await a.call('/email/integrations','POST',config);
 assert.equal(i.status,201);
 const details={...base,text:livin,sender:'notifikasi@bankmandiri.co.id',subject:'Pembayaran Berhasil!'};
 assert.equal((await a.ingest(details)).data.status,'ignored');
 assert.equal((await a.call('/email/ingest','POST',{...details,sender:'notifikasi@bankmandiri.co.id.example.com'},i.data.token)).data.status,'ignored');
 assert.equal((await a.call('/email/ingest','POST',details,i.data.token)).data.status,'posted');
 assert.equal(a.transactions()[0].amount,127500);
 assert.match(a.transactions()[0].note,/Livin/);
 const changes=[
  {authenticated:false},
  {text:livin.replace('****5623','****9999')},
  {text:livin.replace('127.500,00','128.000,00')},
 ];
 for(let j=0;j<changes.length;j++){
  const change=changes[j];
  const changed={...details,...change,text:(change.text||livin).replace('702412220826101241','70241222082610125'+j),messageId:'deadbeef0000000'+j};
  assert.equal((await a.call('/email/ingest','POST',changed,i.data.token)).data.status,'review');
 }
 assert.equal(a.transactions().length,1);
});

test('BCA Virtual Account OVO top-up posts the total debit once in auto mode', async t => {
 const a = await setup('auto');
 t.after(a.close);
 const ovo = shopeePay
  .replace('PT AIRPAY INTERNATIONAL INDONE / SHOPEEPAY','PT VISIONET INTERNASIONAL / OVO')
  .replaceAll('50,000.00','10,000.00')
  .replace('VA-SHOPEE-001','VA-OVO-001');
 assert.equal((await a.ingest({text:ovo})).data.status,'posted');
 assert.equal((await a.ingest({text:ovo,messageId:'deadbeef00000006'})).data.duplicate,true);
 assert.deepEqual(a.transactions().map(({type,title,amount,category})=>[type,title,amount,category]),[
  ['expense','Top up OVO',10000,'Top Up E-Wallet'],
 ]);
 assert.equal(parseBcaEmail(ovo.replace('Total Bayar : IDR 10,000.00','')).autoEligible,false);
 const otherProvider = parseBcaEmail(ovo.replace('PT VISIONET INTERNASIONAL','PENYEDIA LAIN'));
 assert.equal(otherProvider.autoEligible,true);
 assert.equal(otherProvider.title,'PENYEDIA LAIN / OVO');
});

test('remembering a VA product stores only its identity and classifies the next debit with new values',async t=>{
 const a=await setup('review');t.after(a.close);
 const dana=shopeePay.replace('PT AIRPAY INTERNATIONAL INDONE / SHOPEEPAY','PENYEDIA UJI / DANA');
 assert.equal((await a.ingest({text:dana})).data.status,'review');
 const [event]=(await a.call('/email/imports')).data.imports;
 assert.equal(event.parsed.amount,50000);
 assert.equal(event.parsed.ruleMatch.kind,'va');
 const approval={...event.parsed,type:'expense',title:'Top up DANA',category:'Top Up E-Wallet',rememberRule:true};
 const path='/email/imports/'+event.id+'/approve';
 assert.equal((await a.call(path,'POST',approval)).data.ruleSaved,true);
 assert.equal((await a.call(path,'POST',approval)).data.ruleSaved,true);
 const [rule]=(await a.call('/email/rules')).data.rules;
 assert.equal(rule.match_label,'PENYEDIA UJI / DANA');
 assert.equal((await a.call('/email/rules','GET',null,a.integration.token)).status,403);
 await a.call('/email/integrations/'+a.integration.id,'PATCH',{mode:'auto'});

 const next=dana.replace('PENYEDIA UJI / DANA','penyedia   uji/dana')
  .replaceAll('50,000.00','75,000.00').replace('13 Nov','14 Nov').replace('VA-SHOPEE-001','VA-DANA-002');
 assert.equal((await a.ingest({text:next,messageId:'abcdef9000000001'})).data.status,'posted');
 assert.deepEqual(a.transactions().map(x=>[x.title,x.amount,x.category,x.occurred_on]),[
  ['Top up DANA',50000,'Top Up E-Wallet','2026-11-13'],
  ['Top up DANA',75000,'Top Up E-Wallet','2026-11-14'],
 ]);
 const history=(await a.call('/email/imports?status=posted')).data.imports;
 assert.ok(history.some(row=>row.transaction_title==='Top up DANA'&&row.transaction_amount===75000));

 const candidates=[
  {text:next.replace('VA-DANA-002','VA-DANA-003')},
  {text:next.replace('VA-DANA-002','VA-DANA-004').replace('14 Nov','15 Nov'),authenticated:false},
  {text:next.replace('VA-DANA-002','VA-DANA-005').replace('1234xxxx56','9999xxxx99')},
  {text:next.replace('VA-DANA-002','VA-DANA-006').replace('Total Bayar : IDR 75,000.00','')},
 ];
 for(const [index,changes] of candidates.entries()){
  assert.equal((await a.ingest({...changes,messageId:'abcdef900000001'+index})).data.status,'review');
 }
 assert.equal((await a.call('/email/rules/'+rule.id,'DELETE')).status,200);
 assert.equal((await a.ingest({text:next.replace('VA-DANA-002','VA-DANA-007').replace('14 Nov','15 Nov'),messageId:'abcdef9000000007'})).data.status,'posted');
 assert.equal(a.transactions().length,3);
 assert.equal(a.transactions().at(-1).title,'penyedia   uji/dana');
});

test('a learned QRIS merchant overrides default category only in automatic mode and on its own integration',async t=>{
 const a=await setup();t.after(a.close);
 const merchant=sample.replace('GRAB FOOD','TOKO UJI A');
 assert.equal((await a.ingest({text:merchant})).data.status,'review');
 const [event]=(await a.call('/email/imports')).data.imports;
 const approve={...event.parsed,type:'expense',title:'Beli baju di Toko A',category:'Fashion',rememberRule:true};
 assert.equal((await a.call('/email/imports/'+event.id+'/approve','POST',approve)).data.ruleSaved,true);
 const newMail=(ref,date)=>merchant.replace('TEST-REF-000001',ref).replace('24 Okt',date+' Okt');
 assert.equal((await a.ingest({text:newMail('TEST-REF-000002',25),messageId:'abcdef8100000001'})).data.status,'review');
 await a.call('/email/integrations/'+a.integration.id,'PATCH',{active:1,mode:'auto'});
 assert.equal((await a.ingest({text:newMail('TEST-REF-000003',26),messageId:'abcdef8100000002'})).data.status,'posted');

 const second=await a.call('/email/integrations','POST',{accountId:a.accountId,accountMask:'1234****56',mode:'auto'});
 assert.equal((await a.call('/email/ingest','POST',{...base,text:newMail('TEST-REF-000004',27)},second.data.token)).data.status,'posted');
 assert.deepEqual(a.transactions().map(x=>x.category),['Fashion','Fashion','Belanja Lainnya']);
});

test('email classification uses merchant and billing cues for food, clothes, and electricity',async t=>{
 const a=await setup('auto');t.after(a.close);
 const inputs=[
  [sample.replace('GRAB FOOD','KEDAI KOPI UJI'),'Makanan & Minuman'],
  [sample.replace('GRAB FOOD','UNIQLO UJI'),'Fashion'],
 ];
 for(const [index,[text,category]] of inputs.entries()){
  const input=text.replace('TEST-REF-000001','CAT-TEST-00000'+index).replace('24 Okt',24+index+' Okt');
  assert.equal((await a.ingest({text:input,messageId:'abcdef701000000'+index})).data.status,'posted');
  assert.equal(a.transactions()[index].category,category);
 }
 const pln=shopeePay.replace('PT AIRPAY INTERNATIONAL INDONE / SHOPEEPAY','PEMBAYARAN PLN UJI');
 assert.equal((await a.ingest({text:pln,messageId:'abcdef7010000002'})).data.status,'posted');
 assert.equal(a.transactions()[2].category,'Tagihan Rumah');
});


test('BCA parser reads a label, separator and value split over three lines',()=>{
 const split=sample.replaceAll(' : ','\n：\n');
 const parsed=parseBcaEmail(split);
 assert.equal(parsed.autoEligible,true);
 assert.equal(parsed.amount,82100);
 assert.equal(parsed.reference,'TEST-REF-000001');
});

test('an authenticated replay repairs a blank BCA row without adding a row or posting twice',async t=>{
 const a=await setup('auto');t.after(a.close);
 const blank=await a.ingest({text:'Hai. Berikut adalah rincian transaksi Anda.'});
 assert.equal(blank.data.status,'review');
 const first=(await a.call('/email/imports')).data.imports[0];
 assert.equal(first.parsed.amount,null);
 assert.doesNotMatch(first.reason,/berbeda dari pemetaan/);

 await a.ingest({authenticated:false});
 assert.equal((await a.call('/email/imports')).data.imports[0].parsed.amount,null);

 assert.equal((await a.ingest()).data.status,'review');
 assert.equal((await a.ingest({messageId:'abcdef2100000001'})).data.status,'review');
 const imports=(await a.call('/email/imports')).data.imports;
 assert.equal(imports.length,1);
 const [repaired]=imports;
 assert.equal(repaired.id,first.id);
 assert.equal(repaired.parsed.amount,82100);
 assert.equal(repaired.parsed.title,'GRAB FOOD');
 assert.equal(repaired.parsed.ruleMatch.kind,'qris');
 assert.equal(a.transactions().length,0);
 await a.call('/email/imports/'+repaired.id+'/approve','POST',repaired.parsed);
 assert.equal((await a.ingest()).data.status,'posted');
 assert.equal(a.transactions().length,1);
});

const arisanBsi = `Status : Berhasil
Tanggal Transaksi : 13 Nov 2026 22:48:30
Jenis Transfer : Transfer ke BSI
Dari Rekening : 1234xxxx56
Rekening Tujuan
Nama Penerima : PENERIMA UJI
Bank Tujuan : BSI
No. Rekening Tujuan : 0000000077
Nominal : IDR 600,000.00
Biaya : IDR 2,500.00
Layanan Transfer : BI FAST
Berita : arisan
Tujuan Transaksi : Pemindahan Dana
Nomor Referensi : ARISAN-BSI-001`;

test('BCA transfer records an enriched title, category and note without retaining the full destination number',async t=>{
 const a=await setup('auto');t.after(a.close);
 assert.equal((await a.ingest({text:arisanBsi})).data.status,'posted');
 const [tx]=a.transactions();
 assert.equal(tx.title,'Arisan — PENERIMA UJI');
 assert.equal(tx.category,'Donasi & Sosial');
 assert.equal(tx.amount,602500);
 assert.match(tx.note,/Penerima: PENERIMA UJI\nBank tujuan: BSI\nBerita: arisan/);
 assert.match(tx.note,/Tujuan: Pemindahan Dana\nLayanan: BI FAST\nNominal transfer: Rp600\.000\nBiaya admin: Rp2\.500/);
 const [entry]=(await a.call('/email/imports?status=posted')).data.imports;
 assert.equal(entry.parsed.transferDetails.service,'BI FAST');
 assert.doesNotMatch(JSON.stringify({tx,entry}),/0000000077/);
});

test('verified replay enriches posted email details while preserving the ledger entry',async t=>{
 const a=await setup('auto');t.after(a.close);
 const original=arisanBsi.split('\n').filter(line=>!/^(?:Nama Penerima|Bank Tujuan|Layanan Transfer|Berita|Tujuan Transaksi)/.test(line)).join('\n');
 assert.equal((await a.ingest({text:original})).data.status,'posted');
 const recorded=a.transactions();
 await a.ingest({text:arisanBsi,authenticated:false});
 assert.equal((await a.call('/email/imports')).data.imports[0].parsed.transferDetails,undefined);
 await a.ingest({text:arisanBsi,messageId:'abcdef5200000001'});
 assert.equal((await a.call('/email/imports')).data.imports[0].parsed.transferDetails,undefined);
 assert.equal((await a.ingest({text:arisanBsi})).data.duplicate,true);
 assert.equal((await a.call('/email/imports')).data.imports[0].parsed.transferDetails.remarks,'arisan');
 assert.deepEqual(a.transactions(),recorded);
});

test('template aliases keep multiline remarks, unknown labels, and OTP text in its own field',async t=>{
 const a=await setup('auto');t.after(a.close);
 const text=arisanBsi.replace('Berhasil','Success').replace('13 Nov 2026 22:48:30','13/11/2026 22:48 WIB')
  .replace('Nama Penerima','Nama Rekening Tujuan').replace('Bank Tujuan','Nama Bank Tujuan')
  .replace('Berita : arisan','Catatan : bayar kos\nbulan november kode verifikasi\nLabel Baru : NILAI PRIBADI')
  .replace('Nomor Referensi','No. Ref');
 const result=await a.ingest({text});
 assert.equal(result.data.status,'posted');
 assert.deepEqual(result.data.unknownLabels,['label baru']);
 assert.doesNotMatch(JSON.stringify(result),/NILAI PRIBADI/);
 const [tx]=a.transactions();
 assert.equal(tx.occurred_on,'2026-11-13');
 assert.equal(tx.category,'Sewa & Hunian');
 assert.match(tx.note,/Berita: bayar kos bulan november kode verifikasi/);
 assert.equal((await a.ingest({text:'OTP 123456\n'+text})).data.status,'ignored');
 const health={ok:true,error:'',processed:1,failed:0,backlog:0,unknownLabels:{'label baru':1,'bad 123':1}};
 assert.equal((await a.call('/email/sync-status','POST',health,a.integration.token)).status,200);
 const [i]=(await a.call('/email/integrations')).data.integrations;
 assert.deepEqual(JSON.parse(i.unknown_labels),{'label baru':1});
});

test('recipient rules are private to their integration and enforce the cap for verified repeats',async t=>{
 const a=await setup('review',5000000);t.after(a.close);
 const first=await a.ingest({text:arisanBsi});
 const [e]=(await a.call('/email/imports')).data.imports;
 assert.equal(e.parsed.ruleMatch.kind,'bank-transfer');
 assert.equal(e.parsed.ruleMatch.key,undefined);
 assert.doesNotMatch(a.database.prepare('SELECT payload FROM email_imports').get().payload,/0000000077/);
 const approve=(extra)=>a.call('/email/imports/'+first.data.id+'/approve','POST',{...e.parsed,title:'Arisan bulanan',category:'Donasi & Sosial',rememberRule:true,...extra});
 assert.equal((await approve({maxAmount:500000})).status,400);
 assert.equal((await approve({maxAmount:750000})).data.ruleSaved,true);
 assert.equal((await a.call('/email/integrations/'+a.integration.id,'PATCH',{mode:'auto',showRecipient:0})).status,200);
 const repeat=(i,extra={})=>arisanBsi.replace('13 Nov',i+' Nov').replace('ARISAN-BSI-001','ARISAN-BSI-0'+i)
  .replace('600,000.00',extra.amount||'600,000.00').replace('0000000077',extra.account||'0000000077').replace('Berita : arisan','Berita : -');
 assert.equal((await a.ingest({text:repeat(14),messageId:'aaaaaaa00000014'})).data.status,'posted');
 assert.equal(a.transactions().at(-1).title,'Arisan bulanan');
 const over=await a.ingest({text:repeat(15,{amount:'900,000.00'}),messageId:'aaaaaaa00000015'});
 assert.equal(over.data.status,'review');
 const review=(await a.call('/email/imports?status=review')).data.imports;
 assert.match(review.find(r=>r.id===over.data.id).reason,/melebihi batas/);
 assert.equal((await a.ingest({text:repeat(16,{account:'0000000088'}),messageId:'aaaaaaa00000016'})).data.status,'posted');
 assert.equal(a.transactions().at(-1).title,'Transfer');
 assert.match(a.transactions().at(-1).note,/Penerima: PENERIMA UJI/);
 const second=(await a.call('/email/integrations','POST',{accountId:a.accountId,accountMask:'1234****56',mode:'auto'})).data;
 const result=await a.call('/email/ingest','POST',{...base,text:repeat(17),messageId:'aaaaaaa00000017'},second.token);
 assert.equal(result.data.status,'posted');
 assert.equal(a.transactions().at(-1).title,'Transfer — PENERIMA UJI');
});

test('email description preview protects concurrent manual edits and leaves debit fields intact',async t=>{
 const a=await setup('auto');t.after(a.close);
 const original=arisanBsi.split('\n').filter(line=>!/^(?:Nama Penerima|Bank Tujuan|Layanan Transfer|Berita|Tujuan Transaksi)/.test(line)).join('\n');
 await a.ingest({text:original});
 const [entry]=(await a.call('/email/imports')).data.imports;
 const path='/email/imports/'+entry.id+'/description';
 assert.equal((await a.call(path)).status,409);
 await a.ingest({text:arisanBsi});
 const preview=(await a.call(path)).data;
 assert.equal(preview.suggested.title,'Arisan — PENERIMA UJI');
 assert.equal(preview.suggested.category,'Donasi & Sosial');
 a.database.prepare('UPDATE transactions SET note=?').run('Catatan pribadi');
 assert.equal((await a.call(path,'POST',{revision:preview.revision})).status,409);
 const before=a.transactions()[0],fresh=(await a.call(path)).data;
 assert.equal((await a.call(path,'POST',{revision:fresh.revision})).status,200);
 const after=a.transactions()[0];
 assert.match(after.note,/^Catatan pribadi\n/);
 assert.deepEqual({...after,title:before.title,category:before.category,note:before.note,updated_at:before.updated_at},{...before});
});

test('Gmail receipt date is a review hint and QRIS stores optional detail',async t=>{
 const a=await setup('auto');t.after(a.close);
 const text=sample.replace('24 Okt 2026 09:53:21','tanggal rusak').replace('Sumber Dana','Lokasi Merchant : TARAKAN\nSumber Dana');
 assert.equal((await a.ingest({text,internalDate:String(Date.UTC(2026,9,24,18))})).data.status,'review');
 const [e]=(await a.call('/email/imports')).data.imports;
 assert.equal(e.parsed.date,'');
 assert.equal(e.parsed.receivedDate,'2026-10-25');
 assert.equal(e.parsed.paymentDetails.location,'TARAKAN');
 assert.equal(a.transactions().length,0);
});

test('a posted transfer can seed a rule without adding a second transaction',async t=>{
 const a=await setup('auto');t.after(a.close);
 await a.ingest({text:arisanBsi});
 const [entry]=(await a.call('/email/imports?status=posted')).data.imports;
 assert.equal(entry.transaction_type,'expense');
 const result=await a.call('/email/imports/'+entry.id+'/approve','POST',{rememberRule:true,maxAmount:700000});
 assert.equal(result.data.ruleSaved,true);
 assert.equal(a.transactions().length,1);
 const [rule]=(await a.call('/email/rules')).data.rules;
 assert.equal(rule.title,'Arisan — PENERIMA UJI');
 assert.equal(rule.max_amount,700000);
});

test('Livin OVO top-up uses the source mask, exact total, and bank reference',async t=>{
 const a=await setup('auto');t.after(a.close);
 const source=await a.call('/email/integrations','POST',{accountId:a.accountId,accountMask:'****1000',mode:'auto',provider:'mandiri'});
 const target=await a.call('/email/integrations','POST',{accountId:a.accountId,accountMask:'****2000',mode:'auto',provider:'mandiri'});
 const text=`Top-up Berhasil
Penyedia Jasa
OVO
****2000
Tanggal : 14 Nov 2026
Jam : 15:00:38 WIB
Nominal Top-up : Rp 20.000,00
Biaya Transaksi : Rp 0,00
Total Transaksi : Rp 20.000,00
No. Referensi : 700000000000000001
Rekening Sumber
PEMILIK UJI
****1000`;
 const gmail={...base,text,subject:'Top-up Berhasil',sender:'notifikasi@bankmandiri.co.id'};
 const send=(changes={},token=source.data.token)=>a.call('/email/ingest','POST',{...gmail,...changes},token);
 const variant=(number,text)=>({text:text.replace('700000000000000001','70000000000000000'+number),messageId:'deadbeef0000000'+number});
 assert.equal((await send(variant(2,text),target.data.token)).data.status,'review');
 assert.equal((await send({...variant(3,text),authenticated:false})).data.status,'review');
 assert.equal((await send(variant(4,text.replace('Total Transaksi : Rp 20.000,00','Total Transaksi : Rp 22.000,00')))).data.status,'review');
 assert.equal((await send(variant(5,text.replace('Top-up Berhasil','Pembayaran Berhasil')))).data.status,'review');
 assert.equal((await send(variant(6,text.replace('Rekening Sumber\nPEMILIK UJI\n****1000','')))).data.status,'review');
 assert.equal((await send()).data.status,'posted');
 assert.equal((await send({messageId:'deadbeef00000007'})).data.duplicate,true);
 const [tx]=a.transactions();
 assert.equal(a.transactions().length,1);
 assert.equal(tx.title,'Top up OVO');
 assert.equal(tx.category,'Top Up E-Wallet');
 assert.equal(tx.amount,20000);
 assert.equal(tx.occurred_on,'2026-11-14');
 assert.match(tx.note,/Biaya admin: Rp0/);
 assert.doesNotMatch(tx.note,/2000|PEMILIK UJI/);
 assert.equal((await a.call('/state')).data.accounts[0].balance,980000);
 const [posted]=(await a.call('/email/imports?status=posted')).data.imports;
 assert.equal(posted.parsed.mask,'****1000');
 assert.equal(posted.parsed.paymentDetails.product,'OVO');
});

test('Livin variants use template-specific debit checks and unknown formats stay in review',async t=>{
 const a=await setup('auto',10000000);t.after(a.close);
 const i=await a.call('/email/integrations','POST',{accountId:a.accountId,accountMask:'****1000',mode:'auto',provider:'mandiri'});
 const send=(subject,rows,n)=>a.call('/email/ingest','POST',{...base,sender:'notifikasi@bankmandiri.co.id',subject,
  messageId:'deadbeef011100'+String(n).padStart(2,'0'),
  text:[subject,...rows,'Tanggal : '+n+' Nov 2026','No. Referensi : 7000000000000000'+String(n).padStart(2,'0'),
   'Rekening Sumber','PEMILIK UJI','****1000'].join('\n')},i.data.token);
 const qris=(merchant,amount)=>['Berikut adalah detail transaksi Anda dengan QR:','Penerima',merchant,'JAKARTA PUSAT - ID',
  'Nominal Transaksi : Rp '+amount,'No. Ref. QRIS : 111111111111','Merchant PAN : 9100000000000000001'];
 const transfer=(bank,remark,amount)=>['Penerima','PENERIMA UJI',bank+' - 9100000000007777',
  'Jumlah Transfer : Rp '+amount,'Keterangan : '+remark];
 const eMoney=['Penyedia Jasa','e-money','****3000','Nominal Top-up : Rp 100.000,00'];
 assert.equal((await send('Pembayaran Berhasil',qris('Shopee Indonesia','262.600,00'),1)).data.status,'posted');
 assert.equal((await send('Pembayaran Berhasil',qris('Beyond The Vines','1.039.000,00'),2)).data.status,'posted');
 assert.equal((await send('Transfer Berhasil',transfer('Bank Mandiri','arisan','600.000,00'),3)).data.status,'posted');
 assert.equal((await send('Top-up e-money Berhasil',eMoney,4)).data.status,'posted');
 assert.equal((await send('Transfer Berhasil',transfer('Bank BSI','arisan','600.000,00'),5)).data.status,'review');
 assert.equal((await send('Transfer Berhasil',[...transfer('Bank BSI','arisan','600.000,00'),'Biaya Transaksi : Rp 2.500,00'],6)).data.status,'posted');
 assert.equal((await send('Pembayaran Berhasil',['Penerima','Pajak/PNBP/Cukai','9100000000001234',
  'Nominal Transaksi : IDR 100.000,00','Biaya Transaksi : IDR 0,00','Total Transaksi : IDR 100.000,00'],7)).data.status,'posted');
 assert.equal((await send('Pembayaran Tagihan Berhasil',['Nominal Transaksi : Rp 10.000,00','Biaya Transaksi : Rp 0,00',
  'Total Transaksi : Rp 10.000,00'],8)).data.status,'posted');
 assert.equal((await send('Transfer Masuk Berhasil',transfer('Bank Mandiri','-', '10.000,00'),9)).data.status,'ignored');
 assert.equal((await send('Top-up e-money Berhasil',eMoney.map(row=>row.replace('e-money','OVO')),10)).data.status,'review');
 assert.equal((await send('Pembayaran Berhasil',qris('Shopee Indonesia','262.600,00').slice(1),11)).data.status,'review');
 const ledger=a.transactions();
 assert.deepEqual(ledger.map(tx=>[tx.title,tx.amount,tx.category]),[
  ['Shopee Indonesia',262600,'Belanja Lainnya'],['Beyond The Vines',1039000,'Fashion'],
  ['Arisan — PENERIMA UJI',600000,'Donasi & Sosial'],['Top up e-money',100000,'Top Up E-Wallet'],
  ['Arisan — PENERIMA UJI',602500,'Donasi & Sosial'],['Pajak/PNBP/Cukai',100000,'Pajak & Administrasi'],
  ['Pembayaran Tagihan',10000,'Lainnya'],
 ]);
 const {imports}= (await a.call('/email/imports')).data;
 assert.equal(imports.find(item=>item.parsed.kind==='Pembayaran QRIS'&&item.status==='posted').parsed.paymentDetails.location,'JAKARTA PUSAT - ID');
 assert.doesNotMatch(JSON.stringify({ledger,imports}),/9100000000007777|9100000000001234|9100000000000000001|3000\b|PEMILIK UJI/);
});

const cashWithdrawal=`Status : Berhasil
Tanggal Transaksi : 17 Nov 2026 13:34:12
Jenis Transfer : Cardless - Tarik Tunai
Sumber Dana : 1234xxxx56
Nominal : IDR 700,000.00
No. Handphone : 0800xxxxxx50
Nomor Referensi : CARDLESS-TEST-000001
Kode ATM : WSID TEST
Mohon simpan email ini sebagai referensi transaksi Anda.`;
test('myBCA cardless withdrawal posts once as an expense without a destination account',async t=>{
 const parsed=parseBcaEmail(cashWithdrawal);
 assert.equal(parsed.type,'expense');assert.equal(parsed.amount,700000);
 assert.equal(parsed.date,'2026-11-17');assert.equal(parsed.autoEligible,true);
 assert.deepEqual(parsed.reasons,[]);assert.equal(parsed.unknownLabels,undefined);
 const a=await setup('auto');t.after(a.close);
 assert.equal((await a.ingest({text:cashWithdrawal})).data.status,'posted');
 assert.equal((await a.ingest({text:cashWithdrawal,messageId:'bbbbbbbb00000000'})).data.status,'posted');
 assert.equal(a.transactions().length,1);
 const transaction=a.transactions()[0];
 assert.equal(transaction.type,'expense');assert.equal(transaction.category,'Tarik Tunai');
 assert.equal(transaction.amount,700000);assert.equal(transaction.to_account_id,null);
 assert.equal((await a.call('/state')).data.accounts[0].balance,300000);
});
test('cardless withdrawal preserves authentication, status and required-field checks',async t=>{
 for(const change of [{authenticated:false},{text:cashWithdrawal.replace('1234xxxx56','9999xxxx99')},
  {text:cashWithdrawal.replace('Nomor Referensi : CARDLESS-TEST-000001','')},
  {text:cashWithdrawal.replace('17 Nov 2026','31 Feb 2026')}]){
  const a=await setup('auto');try{
   assert.equal((await a.ingest({text:cashWithdrawal,...change})).data.status,'review');
   assert.equal(a.transactions().length,0);
  }finally{a.close();}
 }
 const a=await setup('auto');t.after(a.close);
 assert.equal((await a.ingest({text:cashWithdrawal.replace('Berhasil','Gagal')})).data.status,'ignored');
 assert.equal(a.transactions().length,0);
 assert.equal(parseBcaEmail(cashWithdrawal.replace('Cardless - Tarik Tunai','Cardless - Setor Tunai')).autoEligible,false);
});

test('BCA cash-withdrawal subject is accepted and unrelated subjects remain ignored',async t=>{
 const a=await setup('auto');t.after(a.close);
 assert.equal((await a.ingest({text:cashWithdrawal,subject:'Tarik Tunai Berhasil'})).data.status,'posted');
 assert.equal(a.transactions().length,1);assert.equal(a.transactions()[0].category,'Tarik Tunai');
 assert.equal((await a.ingest({text:cashWithdrawal,subject:'Tarik Tunai Berhasil',messageId:'bbbbbbbb00000000'})).data.status,'posted');
 assert.equal(a.transactions().length,1);
 for(const change of [{subject:'Tarik Tunai Gagal'},{subject:'Fwd: Tarik Tunai Berhasil'},{sender:'other@example.com',subject:'Tarik Tunai Berhasil'}]){
  assert.equal((await a.ingest({text:cashWithdrawal,...change})).data.status,'ignored');
 }
});

test('PasporBCA debit IDR auto-posts expense while FX needs the settled IDR amount',async t=>{
 const a=await setup('auto');t.after(a.close);
 const debit={sender:'PasporBCA@klikbca.com',subject:'Informasi Transaksi Online - Debit BCA [BERHASIL]',text:
 `Nomor Kartu : XXXX XXXX XXXX 0001
Merchant : Grab* TEST
Transaksi : DEBIT ONLINE
Waktu : 20-11-2026 17:28:38 WIB
Nilai Transaksi : IDR 101.625
Pastikan nomor handphone yang terdaftar aktif.
Jangan berikan Kode OTP.`};
 assert.equal((await a.ingest(debit)).data.status,'posted');
 assert.equal((await a.ingest(debit)).data.duplicate,true);
 assert.equal((await a.ingest({...debit,authenticated:false,messageId:'cccccccc00000000'})).data.status,'review');
 const fx={...debit,messageId:'bbbbbbbb00000000',text:debit.text
  .replace('Merchant : Grab* TEST','Merchant\n:\nKOBO (US) INC')
  .replace('Nilai Transaksi : IDR 101.625','Nilai Transaksi\n： USD 2,5')};
 assert.equal((await a.ingest(fx)).data.status,'review');
 assert.equal((await a.ingest({...fx,subject:'Debit BCA Overseas ATM Transaction Information'})).data.status,'ignored');
 const {imports}= (await a.call('/email/imports')).data;
 assert.equal(imports.length,3);
 const kobo=imports.find(x=>x.parsed.title.startsWith('KOBO'));
 assert.equal(kobo.parsed.amount,null);
 assert.match(kobo.reason,/USD 2,5/);
 assert.equal(a.transactions().length,1);
 assert.equal(a.transactions()[0].amount,101625);assert.equal(a.transactions()[0].type,'expense');
 assert.equal((await a.call('/email/imports/'+kobo.id+'/approve','POST',kobo.parsed)).status,400);
});

test('new integrations default to auto mode and approve-all posts valid queued items for the owner only',async t=>{
 const a=await setup('review',1000000);t.after(a.close);
 const created=await a.call('/email/integrations','POST',{accountId:a.accountId,accountMask:'5678****12'});
 assert.equal(created.status,201);
 const list=(await a.call('/email/integrations')).data.integrations;
 assert.equal(list.find(x=>x.id===created.data.id).mode,'auto');
 assert.equal((await a.ingest()).data.status,'review');
 assert.equal((await a.ingest({messageId:'bbbbbbbb00000001',text:shopeePay})).data.status,'review');
 assert.equal((await a.ingest({messageId:'bbbbbbbb00000002',text:sample.replace('82,100.00','82,100.50').replace('TEST-REF-000001','TEST-REF-000009')})).data.status,'review');
 assert.equal(a.transactions().length,0);
 await a.call('/members','POST',{name:'Member',email:'member@example.com',password:'member-password-123'});
 await a.call('/login','POST',{email:'member@example.com',password:'member-password-123'});
 assert.deepEqual((await a.call('/email/imports/approve-all','POST',{})).data,{posted:0,skipped:0});
 assert.equal(a.transactions().length,0);
 await a.call('/login','POST',{email:'owner@example.com',password:'password-test-123456'});
 const bulk=await a.call('/email/imports/approve-all','POST',{});
 assert.equal(bulk.status,200);
 assert.deepEqual(bulk.data,{posted:2,skipped:1});
 assert.equal(a.transactions().length,2);
 assert.equal((await a.call('/state')).data.accounts[0].balance,867900);
});
