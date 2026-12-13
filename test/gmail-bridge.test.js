import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {parseBcaEmail,parseLivinEmail} from '../src/email-parser.js';
const source=readFileSync(new URL('../integrations/gmail/Code.gs',import.meta.url),'utf8');
function bridge(extra={}){const context=vm.createContext({...extra});vm.runInContext(source,context);return context;}
test('bridge only accepts first Google DMARC result and requires exact aligned domain',()=>{
 const c=bridge(),h=value=>({name:'Authentication-Results',value});
 assert.equal(c.authenticatedBca_([h('mx.google.com; dmarc=pass (p=REJECT) header.from=bca.co.id;')]),true);
 assert.equal(c.authenticatedBca_([h('mx.google.com; dmarc=fail header.from=bca.co.id;'),h('mx.google.com; dmarc=pass header.from=bca.co.id;')]),false);
 assert.equal(c.authenticatedBca_([h('attacker.test; dmarc=pass header.from=bca.co.id;')]),false);
 assert.equal(c.authenticatedBca_([h('mx.google.com; dmarc=pass header.from=bca.co.id.evil;')]),false);
});
test('bridge HTML fallback preserves bank table fields',()=>{
 const c=bridge({Utilities:{base64DecodeWebSafe:x=>Buffer.from(x,'base64url'),newBlob:b=>({getDataAsString:()=>b.toString()})}});
 assert.match(c.messageText_({mimeType:'text/html',body:{data:Buffer.from('<table><tr><td>Status</td><td>: Berhasil</td></tr><tr><td>Total Bayar</td><td>: IDR 82,100.00</td></tr></table>').toString('base64url')}}),/Status : Berhasil\s*\nTotal Bayar : IDR 82,100.00/);
});
test('bridge labels a message only after server accepts it; HTTP failure leaves message retryable',()=>{
 for(const code of [200,503]){
  const calls=[],c=bridge({PropertiesService:{getScriptProperties:()=>({getProperty:k=>({OURWALLET_URL:'https://wallet.example',OURWALLET_TOKEN:'owe_'+'a'.repeat(64),IMPORT_AFTER:'1700000000'})[k],setProperty(){},deleteProperty(){}})},LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},UrlFetchApp:{fetch:(url,options)=>({getResponseCode:()=>code,getContentText:()=>JSON.stringify({status:'review'})})}});
  c.gmailApi_=(path,options)=>{calls.push(path);if(path==='labels')return {labels:[{name:'OurWallet-Processed',id:'L1'},{name:'OurWallet-Error',id:'L2'}]};if(path.startsWith('messages?'))return {messages:[{id:'abcdef001122'}]};if(path.endsWith('format=full'))return {id:'abcdef001122',payload:{headers:[{name:'From',value:'BCA <bca@bca.co.id>'},{name:'Subject',value:'Internet Transaction Journal'}]}};return {};};
  c.messageText_=()=>'Example bank notification';
  c.Utilities={sleep(){}};if(code===200)c.syncBcaEmails();else assert.throws(()=>c.syncBcaEmails());
  assert.equal(calls.some(p=>p.endsWith('/batchModify')),code===200);
 }
});

function syncHarness(messages,overrides={}){
 const calls=[],sent=[],properties={OURWALLET_URL:'https://wallet.example',OURWALLET_TOKEN:'owe_'+'a'.repeat(64),IMPORT_AFTER:'1700000000',PROCESSED_LABEL_ID:'DONE',ERROR_LABEL_ID:'ERROR'};
 const c=bridge({PropertiesService:{getScriptProperties:()=>({getProperty:k=>properties[k],setProperty:(k,v)=>properties[k]=v,deleteProperty:k=>delete properties[k]})},LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){calls.push('unlock');}})},Utilities:{sleep(){}},UrlFetchApp:{fetch:(url,opts)=>{const data=JSON.parse(opts.payload);sent.push({url,data});return {getResponseCode:()=>200,getContentText:()=>JSON.stringify(url.endsWith('/sync-status')?{ok:true}:{status:'review'})};}}});
 c.gmailApi_=(path,options)=>{calls.push({path,options});if(path.startsWith('messages?'))return {messages:messages.map(x=>({id:x.id})),resultSizeEstimate:messages.length};if(path.endsWith('?format=full'))return messages.find(x=>path.includes(x.id));return {};};
 c.messageText_=p=>p.testText;Object.assign(c,overrides);return {c,calls,sent,properties};
}
const mail=(id='abc123456789')=>({id,payload:{testText:'Payment notification',headers:[{name:'From',value:'BCA <bca@bca.co.id>'},{name:'Subject',value:'Internet Transaction Journal'}]}});
test('AUDIT: malformed email is quarantined and does not stop the following valid email',()=>{
 const bad=mail('bad123456789');bad.payload.testText='x'.repeat(30001);
 const h=syncHarness([bad,mail()]);assert.throws(()=>h.c.syncBcaEmails());
 assert.equal(h.sent.filter(x=>x.url.endsWith('/ingest')).length,1);
 const modifications=h.calls.filter(x=>x.path==='messages/batchModify').map(x=>JSON.parse(x.options.payload));
 assert.equal(modifications.length,2);assert.ok(modifications.some(x=>x.ids.includes(bad.id)&&x.addLabelIds.includes('ERROR')));
 const health=h.sent.find(x=>x.url.endsWith('/sync-status')).data;assert.equal(health.processed,1);assert.equal(health.failed,1);assert.equal(health.error,'invalid_message');assert.equal(h.calls.at(-1),'unlock');
});
test('AUDIT: processed messages are batch-acknowledged and cached labels avoid idle label reads',()=>{
 const h=syncHarness([mail('aaaa12345678'),mail('bbbb12345678')]);h.c.syncBcaEmails();
 assert.equal(h.calls.filter(x=>x.path==='labels').length,0);assert.equal(h.calls.filter(x=>x.path==='messages/batchModify').length,1);
 assert.equal(JSON.parse(h.calls.find(x=>x.path==='messages/batchModify').options.payload).ids.length,2);
 const idle=syncHarness([]);idle.c.syncBcaEmails();assert.equal(idle.calls.filter(x=>x.path).length,1);assert.equal(idle.sent.length,1);assert.equal(idle.sent[0].data.ok,true);
});
test('AUDIT: temporary Gmail errors retry with bounded increasing delays; permission errors do not retry',()=>{
 for(const code of [503,403]){
  let calls=0;const waits=[],c=bridge({Utilities:{sleep:ms=>waits.push(ms)},UrlFetchApp:{fetch:()=>{calls++;return {getResponseCode:()=>calls<3?code:200,getContentText:()=>JSON.stringify({error:{errors:[{reason:'forbidden'}]}})};}}});
  const r=c.fetchWithRetry_('https://example.com',{},'gmail');assert.equal(calls,code===503?3:1);
  if(code===503){assert.equal(r.getResponseCode(),200);assert.ok(waits[0]>=1000&&waits[0]<1250);assert.ok(waits[1]>=2000&&waits[1]<2250);}
 }
});
test('AUDIT: server 401 aborts the batch without labelling any message as processed',()=>{
 const h=syncHarness([mail('aaaa12345678'),mail('bbbb12345678')]);h.c.sendWallet_=(config,path,data)=>{h.sent.push({path,data});return {getResponseCode:()=>401,getContentText:()=>''};};
 assert.throws(()=>h.c.syncBcaEmails());assert.equal(h.sent.filter(x=>x.path==='ingest').length,1);assert.equal(h.calls.filter(x=>x.path==='messages/batchModify').length,0);assert.equal(h.calls.at(-1),'unlock');
});
test('AUDIT: attached text files are not parsed as the bank message',()=>{
 const c=bridge({Utilities:{base64DecodeWebSafe:x=>Buffer.from(x,'base64url'),newBlob:b=>({getDataAsString:()=>b.toString()})}});
 const data=x=>Buffer.from(x).toString('base64url');
 assert.equal(c.messageText_({parts:[{mimeType:'text/plain',body:{data:data('Bank notification')}},{mimeType:'text/plain',filename:'invoice.txt',body:{data:data('Conflicting total')}}]}),'Bank notification');
});
test('AUDIT: runtime budget leaves messages unacknowledged and reports continuation',()=>{
 const h=syncHarness([mail()]);let calls=0;const real=h.c.gmailApi_;
 h.c.gmailApi_=(path,opts)=>{const r=real(path,opts);if(path.startsWith('messages?'))h.c.syncDeadline_=Date.now()-1;return r;};
 assert.throws(()=>h.c.syncBcaEmails());assert.equal(h.sent.filter(x=>x.url.endsWith('/ingest')).length,0);assert.equal(h.sent.find(x=>x.url.endsWith('/sync-status')).data.error,'time_budget');
});
test('AUDIT: batch acknowledgement failure resets cached labels for recovery',()=>{
 const h=syncHarness([mail()]);const real=h.c.gmailApi_;h.c.gmailApi_=(path,opts)=>{if(path==='messages/batchModify')throw Error('Deleted label');return real(path,opts);};
 assert.throws(()=>h.c.syncBcaEmails());assert.equal(h.properties.PROCESSED_LABEL_ID,undefined);assert.equal(h.sent.find(x=>x.url.endsWith('/sync-status')).data.error,'label_error');
});
test('AUDIT: idle health reporting is throttled while Gmail is still checked every run',()=>{
 const h=syncHarness([]);h.c.syncBcaEmails();h.c.syncBcaEmails();
 assert.equal(h.calls.filter(x=>x.path&&x.path.startsWith('messages?')).length,2);
 assert.equal(h.sent.filter(x=>x.url.endsWith('/sync-status')).length,1);
});
test('AUDIT: Gmail API accepts an empty successful batch response',()=>{
 const c=bridge({ScriptApp:{getOAuthToken:()=> 'test'},UrlFetchApp:{fetch:()=>({getResponseCode:()=>204,getContentText:()=>''})}});
 assert.equal(Object.keys(c.gmailApi_('messages/batchModify',{method:'post'})).length,0);
});

test('Livin bridge uses its own bank filter and checks exact DMARC alignment',()=>{
 const c=bridge(),headers=value=>[{name:'Authentication-Results',value}];
 const properties={OURWALLET_URL:'https://wallet.example',OURWALLET_TOKEN:'owe_'+'a'.repeat(64),IMPORT_AFTER:'1700000000',OURWALLET_BANK:'mandiri'};
 assert.equal(c.config_({getProperty:key=>properties[key]}).provider,'mandiri');
 assert.equal(c.authenticatedSender_(headers('mx.google.com; dmarc=pass header.from=bankmandiri.co.id;'),'bankmandiri.co.id'),true);
 assert.equal(c.authenticatedSender_(headers('mx.google.com; dmarc=pass header.from=bankmandiri.co.id.example;'),'bankmandiri.co.id'),false);
 const message=mail();
 message.payload.headers=[
  {name:'From',value:'Livin <notifications@bankmandiri.co.id>'},
  {name:'Subject',value:'Pembayaran Berhasil!'},
  ...headers('mx.google.com; dmarc=pass header.from=bankmandiri.co.id;'),
 ];
 const h=syncHarness([message]);
 h.properties.OURWALLET_BANK='mandiri';
 h.c.syncBcaEmails();
 assert.match(decodeURIComponent(h.calls[0].path),/from:bankmandiri\.co\.id subject:berhasil \{subject:pembayaran subject:transfer subject:top/);
 assert.equal(h.sent.find(item=>item.url.endsWith('/ingest')).data.authenticated,true);

});


test('bridge chooses detailed bank HTML over a text-only greeting and preserves table fields',()=>{
 const c=bridge({Utilities:{base64DecodeWebSafe:x=>Buffer.from(x,'base64url'),newBlob:b=>({getDataAsString:()=>b.toString()})}});
 const mime=(mimeType,text)=>({mimeType,body:{data:Buffer.from(text).toString('base64url')}});
 const rows=[
  ['Status','Berhasil'],['Tanggal Transaksi','13 Nov 2026 21:52:50'],
  ['Jenis Transaksi','Transfer ke BCA Virtual Account'],['Dari Rekening','1234xxxx56'],
  ['Nama Perusahaan/Produk','PT VISIONET INTERNASIONAL / OVO'],
  ['Nominal Bayar','IDR 10,000.00'],['Total Bayar','IDR 10,000.00'],
  ['Nomor Referensi','REPARSE-OVO-001'],
 ].map(([label,value])=>`<tr><td><div>${label}</div></td><td>&#58;</td><td><p>${value}</p></td></tr>`).join('');
 const payload={parts:[mime('text/plain','Hai. Berikut rincian transaksi Anda.'),mime('text/html','<table><tr><td><table>'+rows+'</table></td></tr></table>')]};
 const text=c.messageText_(payload);
 const parsed=parseBcaEmail(text);
 assert.equal(parsed.title,'Top up OVO');
 assert.equal(parsed.amount,10000);
 assert.equal(parsed.autoEligible,true);

 const withoutColons=rows.replaceAll('<td>&#58;</td>','');
 assert.equal(parseBcaEmail(c.messageText_({parts:[mime('text/html','<table>'+withoutColons+'</table>')]})).autoEligible,true);
});

test('bank HTML retains recipient and remarks when both email alternatives contain the core fields',()=>{
 const c=bridge({Utilities:{base64DecodeWebSafe:x=>Buffer.from(x,'base64url'),newBlob:b=>({getDataAsString:()=>b.toString()})}});
 const mime=(mimeType,text)=>({mimeType,body:{data:Buffer.from(text).toString('base64url')}});
 const core=[['Status','Berhasil'],['Tanggal Transaksi','13 Nov 2026 22:48:30'],['Jenis Transfer','Transfer ke BSI'],['Dari Rekening','1234xxxx56'],['Nominal','IDR 600,000.00'],['Biaya','IDR 2,500.00'],['Nomor Referensi','ARISAN-HTML-01']];
 const plain=core.map(([key,value])=>key+' : '+value).join('\n');
 const html='<table>'+[...core,['Nama Penerima','PENERIMA UJI'],['Bank Tujuan','BSI'],['Berita','arisan'],['Layanan Transfer','BI FAST']]
  .map(([key,value])=>`<tr><td>${key}</td><td>${value}</td></tr>`).join('')+'</table>';
 const parsed=parseBcaEmail(c.messageText_({parts:[mime('text/plain',plain),mime('text/html',html)]}));
 assert.equal(parsed.autoEligible,true);
 assert.equal(parsed.transferDetails.recipientBank,'BSI');
 assert.equal(parsed.transferDetails.remarks,'arisan');
});

test('template sample collector reads one exact sender and prints shapes without private values',()=>{
 const matched=mail(),other=mail('aaa111222333444');
 matched.payload.headers[1].value='Transfer Berhasil RAHASIA123';
 matched.payload.testText='Status: Success\nTanggal Transaksi: 13/11/2026 22:48 WIB\nNominal: IDR 123,456.00\nNama Penerima: ORANG RAHASIA\nNama Pribadi: rahasia\nNo. Ref: SECRET-54321';
 other.payload.headers[0].value='bca@other.example';
 const h=syncHarness([matched,other],{console:{log(){}}});h.properties.OURWALLET_SAMPLE_SENDER='bca@bca.co.id';
 const report=h.c.collectTemplateSamples();
 assert.doesNotMatch(report,/RAHASIA|rahasia|SECRET|123|456|bca@/);
 assert.equal(JSON.parse(report).jumlah,1);
 assert.match(report,/nama penerima|label lain/);
 assert.equal(h.sent.length,0);
 assert.ok(h.calls.every(call=>!call.options?.method));
});

test('Livin top-up HTML parses account cards and is sent through the Mandiri Gmail query',()=>{
 const c=bridge({Utilities:{base64DecodeWebSafe:x=>Buffer.from(x,'base64url'),newBlob:b=>({getDataAsString:()=>b.toString()})}});
 const rows=[['Tanggal','14 Nov 2026'],['Jam','15:00:38 WIB'],['Nominal Top-up','Rp 20.000,00'],
  ['Biaya Transaksi','Rp 0,00'],['Total Transaksi','Rp 20.000,00'],['No. Referensi','700000000000000001'],
  ['Rekening Sumber','<span>PEMILIK UJI</span><br><span>****1000</span>']];
 const html='<h2>Top-up Berhasil</h2><div><span>Penyedia Jasa</span><span>OVO</span><span>****2000</span></div><table>'+
  rows.map(([name,value])=>'<tr><td>'+name+'</td><td>'+value+'</td></tr>').join('')+'</table>';
 const mime=(mimeType,body)=>({mimeType,body:{data:Buffer.from(body).toString('base64url')}});
 const text=c.messageText_({parts:[mime('text/plain','Top-up Berhasil\nBerikut detail transaksi.'),mime('text/html',html)]});
 const parsed=parseLivinEmail(text,'Top-up Berhasil!');
 assert.equal(parsed.title,'Top up OVO');
 assert.equal(parsed.mask,'****1000');
 assert.equal(parsed.amount,20000);
 assert.equal(parsed.autoEligible,true);
 const message=mail();
 message.payload.testText=text;
 message.payload.headers=[
  {name:'From',value:'Livin <notifikasi@bankmandiri.co.id>'},
  {name:'Subject',value:'Top-up Berhasil!'},
  {name:'Authentication-Results',value:'mx.google.com; dmarc=pass header.from=bankmandiri.co.id;'},
 ];
 const h=syncHarness([message]);
 h.properties.OURWALLET_BANK='mandiri';
 h.c.syncBcaEmails();
 assert.match(decodeURIComponent(h.calls[0].path),/subject:top/);
 const ingest=h.sent.find(item=>item.url.endsWith('/ingest'));
 assert.equal(ingest.data.subject,'Top-up Berhasil!');
 assert.equal(ingest.data.authenticated,true);
});

test('Livin bridge preserves QRIS and transfer cards and excludes incoming titles',()=>{
 const c=bridge();
 const html='<h2>Pembayaran Berhasil</h2><p>Berikut adalah detail transaksi Anda dengan QR:</p><table>'+
  '<tr><td>Penerima</td><td><span>TOKO UJI</span><span>JAKARTA PUSAT - ID</span></td></tr>'+
  '<tr><td>Tanggal</td><td>14 Nov 2026</td></tr><tr><td>Nominal Transaksi</td><td>Rp 20.000,00</td></tr>'+
  '<tr><td>No. Referensi</td><td>700000000000000001</td></tr><tr><td>No. Ref. QRIS</td><td>111111111111</td></tr>'+
  '<tr><td>Sumber Dana</td><td><span>PEMILIK UJI</span><span>****1000</span></td></tr></table>';
 const qris=parseLivinEmail(c.bankHtmlText_(html),'Pembayaran Berhasil!');
 assert.equal(qris.autoEligible,true);
 assert.equal(qris.title,'TOKO UJI');
 assert.equal(qris.paymentDetails.location,'JAKARTA PUSAT - ID');
 const transfer=html.replaceAll('Pembayaran Berhasil','Transfer Berhasil').replace('JAKARTA PUSAT - ID','Bank Mandiri - 1000000000007777').replace('Nominal Transaksi','Jumlah Transfer');
 const parsed=parseLivinEmail(c.bankHtmlText_(transfer),'Transfer Berhasil!');
 assert.equal(parsed.autoEligible,true);
 assert.equal(parsed.transferDetails.recipient,'TOKO UJI');
 assert.equal(parsed.transferDetails.recipientBank,'Bank Mandiri');
 for(const subject of ['Transfer Berhasil','Top-up e-money Berhasil','Pembayaran Tagihan Berhasil'])assert.equal(c.livinSubject_(subject),true);
 for(const subject of ['Transfer Masuk Berhasil','Transfer Terjadwal Berhasil','Kode Verifikasi'])assert.equal(c.livinSubject_(subject),false);
});

test('BCA query includes withdrawal subject and forwards it before applying processed label',()=>{
 const message=mail();message.payload.headers.find(h=>h.name==='Subject').value='Tarik Tunai Berhasil';
 const h=syncHarness([message]);h.c.syncBcaEmails();
 const query=decodeURIComponent(h.calls.find(x=>x.path?.startsWith('messages?')).path);
 assert.ok(query.includes('(from:bca@bca.co.id subject:"Internet Transaction Journal") (from:bca@bca.co.id subject:"Tarik Tunai Berhasil")'));
 assert.equal(h.sent.find(x=>x.url.endsWith('/ingest')).data.subject,'Tarik Tunai Berhasil');
 const update=JSON.parse(h.calls.find(x=>x.path==='messages/batchModify').options.payload);
 assert.ok(update.ids.includes(message.id));assert.ok(update.addLabelIds.includes('DONE'));
});

test('PasporBCA debit HTML and sender reach the BCA importer',()=>{
 const c=bridge();
 const html='<table>'+[['Nomor Kartu','XXXX XXXX XXXX 0001'],['Merchant','Grab* TEST'],['Transaksi','DEBIT ONLINE'],['Waktu','20-11-2026 17:28:38 WIB'],['Nilai Transaksi','IDR 101.625']].map(([k,v])=>'<tr><td>'+k+'</td><td></td><td>&#58;</td><td>'+v+'</td></tr>').join('')+'</table>';
 const message=mail();message.payload.testText=c.bankHtmlText_(html);
 message.payload.headers=[
  {name:'From',value:'PasporBCA <PasporBCA@klikbca.com>'},
  {name:'Subject',value:'Informasi Transaksi Online - Debit BCA [BERHASIL]'},
  {name:'Authentication-Results',value:'mx.google.com; dmarc=pass header.from=klikbca.com;'},
 ];
 const h=syncHarness([message]);h.c.syncBcaEmails();
 assert.ok(decodeURIComponent(h.calls[0].path).includes('(from:pasporbca@klikbca.com subject:"Debit BCA")'));
 const {data}=h.sent.find(x=>x.url.endsWith('/ingest'));
 assert.match(data.text,/Nomor Kartu : XXXX XXXX XXXX 0001/);
 assert.match(data.text,/Nilai Transaksi : IDR 101[.]625/);
 assert.equal(data.authenticated,true);
});

test('an ignored PasporBCA email receives the error label and leaves successful messages processed',()=>{
 const debit=mail('abcd12345678');
 debit.payload.headers=[
  {name:'From',value:'PasporBCA <PasporBCA@klikbca.com>'},
  {name:'Subject',value:'Informasi Transaksi Online - Debit BCA [BERHASIL]'},
 ];
 const warnings=[];
 const other=mail();
 const h=syncHarness([debit,other],{console:{warn:message=>warnings.push(message)}});
 const send=h.c.sendWallet_;
 h.c.sendWallet_=(config,path,data)=>path==='ingest'&&data.messageId===debit.id
  ?{getResponseCode:()=>200,getContentText:()=>JSON.stringify({status:'ignored',reason:'Format notifikasi Debit Online BCA tidak cocok.'})}
  :send(config,path,data);
 assert.throws(()=>h.c.syncBcaEmails(),/Sinkronisasi belum lengkap/);
 const labels=h.calls.filter(x=>x.path==='messages/batchModify').map(x=>JSON.parse(x.options.payload));
 assert.deepEqual(labels,[{ids:[other.id],addLabelIds:['DONE']},{ids:[debit.id],addLabelIds:['ERROR']}]);
 assert.match(warnings[0],/rincian Debit Online tidak terbaca/);
 const report=h.sent.find(x=>x.url.endsWith('/sync-status')).data;
 assert.equal(report.error,'invalid_message');assert.equal(report.processed,1);assert.equal(report.failed,1);
});
