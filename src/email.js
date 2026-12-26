import {readJson} from './request.js';
import {all,one} from './db.js';
import {parseBcaEmail,parseBcaDebitEmail,isBcaDebitSubject,parseLivinEmail,maskKey,successfulBca,isLivinSubject} from './email-parser.js';
import {expenseCategoryFromText,incomeCategoryFromText,EXPENSE_CATEGORIES} from './categories.js';
const json=(d,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
const bad=(s,c=400)=>json({error:s},c);
const sha=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
const now=()=>new Date().toISOString();
const money=x=>Number.isSafeInteger(x)&&x>0&&x<=1e12;
const validDate=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const body=req=>readJson(req,40000);
const trim=(v,n=100)=>typeof v==='string'?v.trim().slice(0,n):'';
function emailExpenseCategory(title,parsed){
 const fromRemarks=expenseCategoryFromText(parsed.transferDetails?.remarks);
 return fromRemarks==='Lainnya'?expenseCategoryFromText(title):fromRemarks;
}
const idr=new Intl.NumberFormat('id-ID',{maximumFractionDigits:0});
function emailNote(parsed){
 const source=parsed.provider==='mandiri'?'Dicatat dari email Livin’':'Dicatat dari email BCA';
 const details=parsed.transferDetails;
 const payment=parsed.paymentDetails;
 if(!details&&!payment)return source;
 const lines=[source];
 for(const [key,label] of Object.entries({recipient:'Penerima',recipientBank:'Bank tujuan',remarks:'Berita',purpose:'Tujuan',service:'Layanan'})){
  if(details?.[key])lines.push(label+': '+details[key]);
 }
 for(const [key,label] of Object.entries({merchant:'Merchant',location:'Lokasi',product:'Produk'})){
  if(payment?.[key])lines.push(label+': '+payment[key]);
 }
 for(const [key,label] of Object.entries({principal:'Nominal pembayaran',fee:'Biaya admin',total:'Total pembayaran'})){
  if(Number.isSafeInteger(payment?.[key]))lines.push(label+': Rp'+idr.format(payment[key]));
 }
 if(parsed.transferPrincipal)lines.push('Nominal transfer: Rp'+idr.format(parsed.transferPrincipal));
 if(Number.isSafeInteger(parsed.transferFee))lines.push('Biaya admin: Rp'+idr.format(parsed.transferFee));
 return lines.join('\n').slice(0,500);
}
const normalize=value=>value.normalize('NFKC').toLowerCase().replace(/\s+/g,' ').replace(/\s*\/\s*/g,'/').trim();
const ruleKey=match=>match.kind==='bank-transfer'?match.key:normalize(match.label);
const encoder=new TextEncoder();
async function recipientKey(secret,integrationId,details,account){
 const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const signed=await crypto.subtle.sign('HMAC',key,encoder.encode(JSON.stringify([integrationId,normalize(details.recipientBank),normalize(details.recipient),account])));
 return Array.from(new Uint8Array(signed),b=>b.toString(16).padStart(2,'0')).join('');
}
function emailTitle(parsed,showRecipient){
 const details=parsed.transferDetails;
 if(!details)return parsed.title;
 const remarks=details.remarks;
 const base=remarks?remarks[0].toUpperCase()+remarks.slice(1):details.recipient?'Transfer':parsed.kind||'Transfer';
 const shorten=(value,max)=>value.length<=max?value:value.slice(0,max-1).trimEnd()+'…';
 if(!showRecipient||!details.recipient)return shorten(base,90);
 return shorten(base,45)+' — '+shorten(details.recipient,42);
}
const securityPattern=/\b(?:OTP|one[ -]time password|kode (?:verifikasi|otorisasi|akses))\b/i;
const receiptFormatter=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit'});
function receivedDate(value){
 if(typeof value!=='string'||!/^\d{13}$/.test(value))return '';
 const date=new Date(Number(value));
 if(date.getTime()>Date.now()+86400000||date.getUTCFullYear()<2004)return '';
 const parts=Object.fromEntries(receiptFormatter.formatToParts(date).map(part=>[part.type,part.value]));
 return parts.year+'-'+parts.month+'-'+parts.day;
}
const labelPattern=/^[\p{L}][\p{L} .()/\-]{1,43}$/u;
function syncLabels(input){
 const counts=Object.create(null);
 for(const [label,count] of Object.entries(input||{}).slice(0,16)){
  if(labelPattern.test(label)&&Number.isSafeInteger(count)&&count>0&&count<=40)counts[label]=count;
 }
 return counts;
}
const balance=`a.opening_balance+COALESCE((SELECT SUM(CASE WHEN t.type='income' AND t.account_id=a.id THEN t.amount WHEN t.type IN ('expense','transfer') AND t.account_id=a.id THEN -t.amount WHEN t.type='transfer' AND t.to_account_id=a.id THEN t.amount ELSE 0 END) FROM transactions t WHERE t.household_id=a.household_id AND (t.account_id=a.id OR t.to_account_id=a.id)),0)`;
export function makeEmailApi(db,secret){
 let ready;
 async function init(){ready??=(async()=>{
  await db.exec(`CREATE TABLE IF NOT EXISTS email_integrations (id TEXT PRIMARY KEY,household_id TEXT NOT NULL,user_id TEXT NOT NULL,account_id TEXT NOT NULL,account_mask TEXT NOT NULL,mode TEXT NOT NULL DEFAULT 'auto',active INTEGER NOT NULL DEFAULT 1,token_hash TEXT UNIQUE,created_at TEXT NOT NULL,provider TEXT NOT NULL DEFAULT 'bca')`);
  await db.exec(`CREATE TABLE IF NOT EXISTS email_imports (id TEXT PRIMARY KEY,household_id TEXT NOT NULL,integration_id TEXT NOT NULL,user_id TEXT NOT NULL,account_id TEXT NOT NULL,message_key TEXT NOT NULL,dedupe_key TEXT NOT NULL,payload TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'review',reason TEXT NOT NULL DEFAULT '',transaction_id TEXT,created_at TEXT NOT NULL,UNIQUE(integration_id,message_key),UNIQUE(household_id,dedupe_key))`);
  async function addColumn(table,column,definition){
   if((await all(db,'PRAGMA table_info('+table+')')).some(item=>item.name===column))return;
   try{await db.exec('ALTER TABLE '+table+' ADD COLUMN '+column+' '+definition);}
   catch(error){if(!(await all(db,'PRAGMA table_info('+table+')')).some(item=>item.name===column))throw error;}
  }
  await addColumn('email_integrations','provider',"TEXT NOT NULL DEFAULT 'bca'");
  await addColumn('email_integrations','show_recipient','INTEGER NOT NULL DEFAULT 1');
  await db.exec(`CREATE TABLE IF NOT EXISTS email_rules (
   id TEXT PRIMARY KEY,integration_id TEXT NOT NULL,kind TEXT NOT NULL,match_key TEXT NOT NULL,match_label TEXT NOT NULL,
   title TEXT NOT NULL,category TEXT NOT NULL,UNIQUE(integration_id,kind,match_key))`);
  await addColumn('email_rules','max_amount','INTEGER');
  await db.exec('CREATE INDEX IF NOT EXISTS idx_email_imports_user ON email_imports(user_id,created_at)');
  await db.exec('CREATE INDEX IF NOT EXISTS idx_email_imports_page ON email_imports(user_id,household_id,created_at DESC,id DESC)');
  await db.exec('CREATE INDEX IF NOT EXISTS idx_email_reference_lookup ON email_imports(household_id,dedupe_key COLLATE NOCASE)');
  await db.exec('CREATE INDEX IF NOT EXISTS idx_email_imports_status ON email_imports(user_id,household_id,status)');
  await db.exec('CREATE INDEX IF NOT EXISTS idx_email_integrations_user ON email_integrations(user_id,household_id,created_at DESC)');
  await db.exec('CREATE INDEX IF NOT EXISTS idx_email_similar_transaction ON transactions(household_id,account_id,occurred_on,type,amount)');
  await db.exec(`CREATE TABLE IF NOT EXISTS email_sync_state (integration_id TEXT PRIMARY KEY,last_attempt TEXT NOT NULL,last_success TEXT,last_error TEXT NOT NULL DEFAULT '',processed INTEGER NOT NULL DEFAULT 0,failed INTEGER NOT NULL DEFAULT 0,backlog INTEGER NOT NULL DEFAULT 0)`);
  await addColumn('email_sync_state','unknown_labels',"TEXT NOT NULL DEFAULT '{}'");
 })().catch(e=>{ready=null;throw e});await ready;}
 async function post(event,values,user,ruleId=null,automatic=false){
  const parsed=JSON.parse(event.payload);
  const type=values.type,amount=Number(values.amount),date=values.date,title=trim(values.title,90),category=trim(values.category,50)||(type==='income'?incomeCategoryFromText(title):emailExpenseCategory(title,parsed));
  if(!['expense','income','transfer'].includes(type)||!money(amount)||!validDate(date)||!title)return bad('Lengkapi jenis, nominal rupiah bulat, tanggal, dan keterangan.');
  const to=type==='transfer'?trim(values.toAccountId,80):null;
  if(type==='transfer'&&(!to||to===event.account_id||!await one(db,'SELECT id FROM accounts WHERE id=? AND household_id=? AND archived=0 AND kind=?',[to,event.household_id,'Rekening bank'])))return bad('Pilih rekening tujuan lain yang aktif.');
  const transferFee=type==='transfer'&&money(parsed.transferFee)?parsed.transferFee:0;
  const debit=amount+transferFee;
  if(!money(debit))return bad('Total nominal dan biaya transfer di luar batas.');
  const transactionId='email-'+event.id;
  // A stable transaction ID makes retry safe even after a crash between insert and status update.
  const existing=await one(db,'SELECT id FROM transactions WHERE id=? AND household_id=?',[transactionId,event.household_id]);
  if(!existing){
   const ts=now();
   const result=await db.exec(`INSERT OR IGNORE INTO transactions (id,household_id,type,amount,title,category,person,member_id,account_id,to_account_id,occurred_on,note,created_by,created_at,updated_at)
    SELECT CASE WHEN f.is_fee=1 THEN ? ELSE ? END, a.household_id,
      CASE WHEN f.is_fee=1 THEN 'expense' ELSE ? END,
      CASE WHEN f.is_fee=1 THEN ? ELSE ? END,
      CASE WHEN f.is_fee=1 THEN 'Biaya transfer' ELSE ? END,
      CASE WHEN f.is_fee=1 THEN 'Biaya Bank' ELSE ? END,
      ?,?,a.id,CASE WHEN f.is_fee=0 THEN ? END,?,?,?,?,?
    FROM accounts a CROSS JOIN (SELECT 0 AS is_fee UNION ALL SELECT 1 WHERE ?>0) f
    WHERE a.id=? AND a.household_id=? AND a.archived=0 AND a.kind='Rekening bank'
    AND (?='income' OR (${balance})>=?)
    AND EXISTS(SELECT 1 FROM email_imports e WHERE e.id=? AND e.status='review')
    AND NOT EXISTS(SELECT 1 FROM transactions WHERE id=?)
    AND (?=0 OR EXISTS(SELECT 1 FROM email_integrations i WHERE i.id=? AND i.active=1 AND i.mode='auto'))
    AND (? IS NULL OR EXISTS(SELECT 1 FROM email_rules r
      WHERE r.id=? AND r.integration_id=? AND (r.max_amount IS NULL OR r.max_amount>=?)))`,
    [transactionId+'-fee',transactionId,type,transferFee,amount,title,type==='transfer'?'Transfer':category,
     user.name,user.id,to,date,emailNote(parsed),user.id,ts,ts,
     transferFee,event.account_id,event.household_id,type,debit,event.id,transactionId,automatic?1:0,event.integration_id,ruleId,ruleId,event.integration_id,amount]);
   if(result.affected<1&&!await one(db,'SELECT id FROM transactions WHERE id=?',[transactionId]))return bad('Rekening tidak aktif, saldo tidak cukup, atau email sudah ditinjau.',409);
  }
  await db.exec("UPDATE email_imports SET status='posted',transaction_id=?,reason='' WHERE id=? AND status='review'",[transactionId,event.id]);
  return json({status:'posted',transactionId});
 }
 return async function emailApi(request,user=null){
  const path=new URL(request.url).pathname,method=request.method;
  await init();
  if(['/api/email/ingest','/api/email/sync-status'].includes(path)&&method==='POST'){
   const token=request.headers.get('Authorization')?.match(/^Bearer (owe_[a-f0-9]{64})$/)?.[1];
   if(!token)return bad('Token email tidak valid.',401);
   const i=await one(db,"SELECT * FROM email_integrations WHERE token_hash=? AND active=1",[await sha(token)]);
   if(!i)return bad('Integrasi tidak aktif atau token telah dicabut.',401);
   const d=await body(request);
   if(path==='/api/email/sync-status'){
    const codes=new Set(['','gmail_error','wallet_error','invalid_message','label_error','time_budget','configuration_error']);
    if(!codes.has(d.error)||typeof d.ok!=='boolean'||(d.ok&&(d.error||d.failed))||![d.processed,d.failed,d.backlog].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=1000000))return bad('Status sinkronisasi tidak valid.');
    const ts=now();
    await db.exec(`INSERT INTO email_sync_state (integration_id,last_attempt,last_success,last_error,processed,failed,backlog,unknown_labels) VALUES (?,?,?,?,?,?,?,?)
     ON CONFLICT(integration_id) DO UPDATE SET last_attempt=excluded.last_attempt,last_success=CASE WHEN ? THEN excluded.last_attempt ELSE email_sync_state.last_success END,last_error=excluded.last_error,processed=excluded.processed,failed=excluded.failed,backlog=excluded.backlog,
     unknown_labels=CASE WHEN excluded.processed>0 AND ? THEN excluded.unknown_labels ELSE email_sync_state.unknown_labels END`,
     [i.id,ts,d.ok?ts:null,d.error,d.processed,d.failed,d.backlog,JSON.stringify(syncLabels(d.unknownLabels)),d.ok?1:0,d.unknownLabels?1:0]);
    return json({ok:true});
   }
   if(!/^[a-z0-9]{8,100}$/i.test(d.messageId||''))return bad('ID Gmail tidak valid.');
   const sender=trim(d.sender,160).toLowerCase(),subject=trim(d.subject,160);
   const isMandiri=i.provider==='mandiri';
   const isBcaDebit=!isMandiri&&sender==='pasporbca@klikbca.com'&&isBcaDebitSubject(subject);
   const matches=isMandiri?/^[a-z0-9._+-]+@bankmandiri\.co\.id$/.test(sender)&&isLivinSubject(subject)
    :isBcaDebit||(sender==='bca@bca.co.id'&&['Internet Transaction Journal','Tarik Tunai Berhasil'].includes(subject));
   if(!matches)return json({status:'ignored',reason:'Pengirim atau subjek di luar format integrasi.'});
   if(typeof d.text!=='string'||d.text.length>30000)return bad('Isi email tidak valid.');
   const parsed=isMandiri?{...parseLivinEmail(d.text,subject),provider:'mandiri'}:isBcaDebit?parseBcaDebitEmail(d.text):parseBcaEmail(d.text);
   if(!parsed)return json({status:'ignored',reason:'Format notifikasi Debit Online BCA tidak cocok.'});
   const {securityMessage,destinationAccount,unknownLabels,...p}=parsed;
   if(securityMessage||(!isBcaDebit&&(isMandiri||!p.kind||!p.reference||!p.date||!p.amount)&&securityPattern.test(d.text)))return json({status:'ignored',reason:'Email keamanan tidak diimpor.'});
   const verified=d.authenticated===true&&p.mask===maskKey(i.account_mask);
   if(!verified)delete p.ruleMatch;
   if(verified&&destinationAccount&&secret){
    const details=p.transferDetails;
    p.ruleMatch={kind:'bank-transfer',label:details.recipient+' · '+details.recipientBank,
     key:await recipientKey(secret,i.id,details,destinationAccount)};
   }
   if(!p.date){const received=receivedDate(d.internalDate);if(received)p.receivedDate=received;}
   const respond=result=>json({...result,...(verified&&unknownLabels?.length?{unknownLabels}:{})});
   const rule=p.ruleMatch?await one(db,'SELECT id,title,category,max_amount FROM email_rules WHERE integration_id=? AND kind=? AND match_key=?',
    [i.id,p.ruleMatch.kind,ruleKey(p.ruleMatch)]):null;
   const messageKey=await sha(d.messageId),dedupe=p.reference?i.provider+':'+p.reference.toUpperCase():i.id+':'+messageKey;
   let event=await one(db,'SELECT * FROM email_imports WHERE household_id=? AND (dedupe_key=? COLLATE NOCASE OR (integration_id=? AND message_key=?)) ORDER BY (dedupe_key=? COLLATE NOCASE) DESC LIMIT 1',[i.household_id,dedupe,i.id,messageKey,dedupe]);
   if(event?.status==='posted'&&event.integration_id===i.id&&event.message_key===messageKey&&verified&&p.autoEligible){
    const stored=JSON.parse(event.payload);
    if(stored.reference===p.reference&&stored.amount===p.amount&&stored.date===p.date){
     const enriched={...stored};
     for(const key of ['transferDetails','paymentDetails','ruleMatch']){
      if(p[key])enriched[key]={...stored[key],...p[key]};
     }
     const payload=JSON.stringify(enriched);
     if(payload!==event.payload)await db.exec("UPDATE email_imports SET payload=? WHERE id=? AND status='posted' AND payload=?",
      [payload,event.id,event.payload]);
    }
   }
   if(event&&event.status!=='review')return respond({status:event.status,duplicate:true});
   if(event&&event.integration_id!==i.id)return respond({status:event.status,duplicate:true});
   const reasons=[...p.reasons];
   if(d.authenticated!==true)reasons.push('Autentikasi pengirim belum terverifikasi.');
   if(p.mask&&p.mask!==maskKey(i.account_mask))reasons.push('Rekening sumber berbeda dari pemetaan integrasi.');
   const similar=p.amount&&p.date&&(p.type||rule)?await one(db,`SELECT id FROM transactions WHERE household_id=? AND account_id=? AND occurred_on=? AND id<>?
    AND ((type=? AND amount=?) OR (type='transfer' AND amount=?)) LIMIT 1`,
    [i.household_id,i.account_id,p.date,'email-'+(event?.id||''),p.type||'expense',p.amount,p.transferPrincipal||null]):null;
   const aboveLimit=rule?.max_amount!=null&&p.amount>rule.max_amount;
   if(aboveLimit)reasons.push('Nominal melebihi batas otomatis untuk penerima ini.');
   if(similar)reasons.push('Ada transaksi dengan rekening, tanggal, jenis, dan nominal yang sama. Periksa agar tidak ganda.');
   if(!event){
    const eid=await sha(i.household_id+':'+dedupe);
    await db.exec(`INSERT OR IGNORE INTO email_imports (id,household_id,integration_id,user_id,account_id,message_key,dedupe_key,payload,status,reason,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,[eid,i.household_id,i.id,i.user_id,i.account_id,messageKey,dedupe,JSON.stringify(p),p.failed?'ignored':'review',reasons.join(' '),now()]);
    event=await one(db,'SELECT * FROM email_imports WHERE household_id=? AND dedupe_key=? COLLATE NOCASE',[i.household_id,dedupe]);
   }
   if(!event)return bad('Email belum tersimpan, coba lagi.',503);
   if(event.status!=='review'||event.integration_id!==i.id)return respond({status:event.status,duplicate:true});
   // Reparse a pending legacy import only from its original authenticated Gmail message.
   const stored=JSON.parse(event.payload);
   const canRepair=stored.amount===null&&!isMandiri&&event.message_key===messageKey&&
    (!stored.reference||stored.reference===p.reference)&&p.amount&&p.date&&p.kind&&p.reference&&
    successfulBca(p.status)&&d.authenticated===true&&p.mask===maskKey(i.account_mask)&&
    !p.reasons.includes('Ada detail transaksi yang bertentangan.');
   if(canRepair){
    const reason=['Detail email dibaca ulang. Periksa sebelum mencatat.',...reasons].join(' ');
    await db.exec(`UPDATE OR IGNORE email_imports SET dedupe_key=?,payload=?,reason=?
      WHERE id=? AND status='review' AND payload=? AND NOT EXISTS(SELECT 1 FROM transactions WHERE id=?)`,
     [dedupe,JSON.stringify({...p,autoEligible:false,requiresManualApproval:true}),reason,event.id,event.payload,'email-'+event.id]);
    return respond({status:'review',id:event.id});
   }
   if(!stored.requiresManualApproval&&verified&&event.message_key===messageKey&&stored.reference&&stored.reference===p.reference&&stored.amount===p.amount&&
      stored.date===p.date&&event.payload!==JSON.stringify(p)&&p.autoEligible){
    await db.exec("UPDATE email_imports SET payload=?,reason=? WHERE id=? AND status='review' AND payload=?",
     [JSON.stringify(p),reasons.join(' ')||'Detail email diperbarui. Periksa sebelum mencatat.',event.id,event.payload]);
    return respond({status:'review',id:event.id});
   }
   if(aboveLimit&&event.reason!==reasons.join(' ')){
    await db.exec("UPDATE email_imports SET reason=? WHERE id=? AND status='review' AND payload=?",
     [reasons.join(' '),event.id,event.payload]);
   }
   // ruleMatch is available only after parser, sender, and source-account checks.
   const validRule=rule&&!aboveLimit&&!similar&&(rule.max_amount==null||p.autoEligible);
   if(i.mode==='auto'&&(validRule||(stored.autoEligible&&reasons.length===0))&&JSON.stringify(stored)===JSON.stringify(p)){
    const owner=await one(db,'SELECT id,name FROM users WHERE id=? AND household_id=?',[i.user_id,i.household_id]);
    if(!owner)return bad('Pemilik integrasi tidak tersedia.',409);
    const autoTitle=emailTitle(stored,i.show_recipient);
    const values=validRule?{...stored,type:'expense',title:rule.title,category:rule.category}:{...stored,title:autoTitle,category:stored.type==='income'?incomeCategoryFromText(autoTitle):emailExpenseCategory(stored.title,stored)};
    const result=await post(event,values,owner,validRule?rule.id:null,true);
    if(result.ok)return respond(await result.json());
    if(result.status!==409)return result;
    const reason=validRule?'Aturan atau rekening tidak aktif, saldo tidak mencukupi, atau email sudah ditinjau.':'Rekening tidak aktif atau saldo tidak mencukupi. Periksa sebelum menyetujui.';
    await db.exec("UPDATE email_imports SET reason=? WHERE id=? AND status='review'",[reason,event.id]);
   }
   return respond({status:'review',id:event.id});
  }
  if(!user)return bad('Silakan masuk.',401);
  const uid=user.id,h=user.household_id;
  if(path==='/api/email/rules'&&method==='GET'){
   const rules=await all(db,`SELECT r.id,r.match_label,r.kind,r.title,r.category,r.max_amount,a.name AS account_name,i.mode,i.active
    FROM email_rules r JOIN email_integrations i ON i.id=r.integration_id LEFT JOIN accounts a ON a.id=i.account_id
    WHERE i.user_id=? AND i.household_id=? AND i.token_hash IS NOT NULL ORDER BY r.match_label,r.id`,[uid,h]);
   return json({rules});
  }
  const rulePath=path.match(/^\/api\/email\/rules\/([a-f0-9-]+)$/);
  if(rulePath&&method==='DELETE'){
   const deleted=await db.exec(`DELETE FROM email_rules WHERE id=? AND integration_id IN
    (SELECT id FROM email_integrations WHERE user_id=? AND household_id=?)`,[rulePath[1],uid,h]);
   return deleted.affected?json({ok:true}):bad('Aturan tidak ditemukan.',404);
  }
  if(path==='/api/email/integrations'&&method==='GET')return json({integrations:await all(db,"SELECT e.id,e.account_id,e.account_mask,e.provider,e.mode,e.active,e.show_recipient,e.created_at,a.name AS account_name,(e.token_hash IS NULL) AS revoked,s.last_attempt,s.last_success,s.last_error,s.processed,s.failed,s.backlog,s.unknown_labels FROM email_integrations e LEFT JOIN accounts a ON a.id=e.account_id LEFT JOIN email_sync_state s ON s.integration_id=e.id WHERE e.user_id=? AND e.household_id=? ORDER BY e.created_at DESC",[uid,h])});
  if(path==='/api/email/integrations'&&method==='POST'){
   const d=await body(request),accountId=trim(d.accountId,80),provider=d.provider??'bca',mode=d.mode??'auto';
   if(!['bca','mandiri'].includes(provider))return bad('Pilih bank yang didukung.');
   let mask=maskKey(d.accountMask);
   if(provider==='mandiri'&&/^\*{2,16}\d{4}$/.test(mask))mask='****'+mask.slice(-4);
   if(!(provider==='mandiri'?/^\*{4}\d{4}$/:/^\d{2,8}\*{2,12}\d{2,6}$/).test(mask)||!['auto','review'].includes(mode))return bad('Isi nomor tersamar dari email. BCA: 1234****56. Livin’: ****1234.');
   const account=await one(db,"SELECT id FROM accounts WHERE id=? AND household_id=? AND archived=0 AND kind='Rekening bank'",[accountId,h]);
   if(!account)return bad('Pilih rekening bank aktif.');
   const token='owe_'+Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join(''),eid=crypto.randomUUID();
   await db.exec('INSERT INTO email_integrations (id,household_id,user_id,account_id,account_mask,mode,token_hash,created_at,provider) VALUES (?,?,?,?,?,?,?,?,?)',[eid,h,uid,accountId,mask,mode,await sha(token),now(),provider]);
   return json({id:eid,token},201);
  }
  const integrationMatch=path.match(/^\/api\/email\/integrations\/([a-f0-9-]+)$/);
  if(integrationMatch&&['PATCH','DELETE'].includes(method)){
   const existing=await one(db,'SELECT * FROM email_integrations WHERE id=? AND user_id=? AND household_id=?',[integrationMatch[1],uid,h]);
   if(!existing)return bad('Integrasi tidak ditemukan.',404);
   if(method==='DELETE'){await db.exec('UPDATE email_integrations SET active=0,token_hash=NULL WHERE id=?',[existing.id]);return json({ok:true});}
   if(!existing.token_hash)return bad('Token telah dicabut. Buat integrasi baru.',409);
   const d=await body(request);
   if((d.mode!==undefined&&!['auto','review'].includes(d.mode))||(d.active!==undefined&&![0,1].includes(d.active))||
      (d.showRecipient!==undefined&&![0,1].includes(d.showRecipient)))return bad('Pengaturan integrasi tidak valid.');
   await db.exec('UPDATE email_integrations SET mode=COALESCE(?,mode),active=COALESCE(?,active),show_recipient=COALESCE(?,show_recipient) WHERE id=?',
    [d.mode??null,d.active??null,d.showRecipient??null,existing.id]);return json({ok:true});
  }
  if(path==='/api/email/imports'&&method==='GET'){
   const cursor=new URL(request.url).searchParams.get('before');let before='~',beforeId='~';
   if(cursor){try{const parts=JSON.parse(cursor);if(!Array.isArray(parts)||parts.length!==2||parts.some(v=>typeof v!=='string'))return bad('Cursor tidak valid.');[before,beforeId]=parts;}catch{return bad('Cursor tidak valid.');}}
   const filter=new URL(request.url).searchParams.get('status')||'';
   if(filter&&!['review','posted','rejected','ignored'].includes(filter))return bad('Filter status tidak valid.');
   const rows=await all(db,'SELECT e.*,a.name AS account_name,t.title AS transaction_title,t.category AS transaction_category,t.amount AS transaction_amount,t.type AS transaction_type,i.show_recipient FROM email_imports e JOIN email_integrations i ON i.id=e.integration_id LEFT JOIN accounts a ON a.id=e.account_id LEFT JOIN transactions t ON t.id=e.transaction_id AND t.household_id=e.household_id WHERE e.user_id=? AND e.household_id=? AND (?=\'\' OR e.status=?) AND (e.created_at<? OR (e.created_at=? AND e.id<?)) ORDER BY e.created_at DESC,e.id DESC LIMIT 51',[uid,h,filter,filter,before,before,beforeId]);
   const items=rows.slice(0,50),last=items.at(-1);
   const counts=await all(db,'SELECT status,COUNT(*) AS count FROM email_imports WHERE user_id=? AND household_id=? GROUP BY status',[uid,h]);
   const imports=items.map(({message_key,dedupe_key,payload,show_recipient,...event})=>{
    const parsed=JSON.parse(payload);
    const categorySuggestion=event.status==='review'&&(parsed.type==='expense'||parsed.ruleMatch)?emailExpenseCategory(parsed.title,parsed):null;
    parsed.title=emailTitle(parsed,show_recipient);
    if(parsed.ruleMatch)parsed.ruleMatch={kind:parsed.ruleMatch.kind,label:parsed.ruleMatch.label};
    return {...event,parsed,categorySuggestion};
   });
   const reviewIntegrations=await all(db,"SELECT id FROM email_integrations WHERE user_id=? AND household_id=? AND token_hash IS NOT NULL AND active=1 AND mode!='auto'",[uid,h]);
   return json({counts:Object.fromEntries(counts.map(r=>[r.status,r.count])),imports,reviewIntegrationIds:reviewIntegrations.map(r=>r.id),hasMore:rows.length>50,nextCursor:last?JSON.stringify([last.created_at,last.id]):null});
  }
  if(path==='/api/email/imports/approve-all'&&method==='POST'){
   const pending=await all(db,`SELECT e.*,i.show_recipient FROM email_imports e JOIN email_integrations i ON i.id=e.integration_id
    WHERE e.user_id=? AND e.household_id=? AND e.status='review' ORDER BY e.created_at ASC,e.id ASC LIMIT 200`,[uid,h]);
   let posted=0,skipped=0;
   for(const event of pending){
    const parsed=JSON.parse(event.payload);
    const type=parsed.type||(parsed.ruleMatch?'expense':'');
    const amount=Number(parsed.amount);
    const date=parsed.date;
    const matchKey=parsed.ruleMatch?ruleKey(parsed.ruleMatch):'';
    const rule=matchKey&&type==='expense'?await one(db,'SELECT title,category FROM email_rules WHERE integration_id=? AND kind=? AND match_key=?',
     [event.integration_id,parsed.ruleMatch.kind,matchKey]):null;
    const title=rule?rule.title:emailTitle(parsed,event.show_recipient);
    const category=rule?rule.category:'';
    if(!['expense','income'].includes(type)||!money(amount)||!validDate(date)||!title){skipped++;continue;}
    const result=await post(event,{type,amount,date,title,category},user,null,false);
    if(result.ok)posted++;else skipped++;
   }
   return json({posted,skipped});
  }
  const description=path.match(/^\/api\/email\/imports\/([a-f0-9]{64})\/description$/);
  if(description&&['GET','POST'].includes(method)){
   const row=await one(db,`SELECT e.payload,t.id,t.title,t.category,t.note,t.type,t.updated_at,i.show_recipient
    FROM email_imports e JOIN transactions t ON t.id=e.transaction_id AND t.household_id=e.household_id
    JOIN email_integrations i ON i.id=e.integration_id
    WHERE e.id=? AND e.user_id=? AND e.household_id=? AND e.status='posted'`,[description[1],uid,h]);
   if(!row)return bad('Transaksi email tidak ditemukan.',404);
   const parsed=JSON.parse(row.payload);
   if(!parsed.transferDetails&&!parsed.paymentDetails)return bad('Belum ada rincian dari email. Sinkronkan ulang email aslinya.',409);
   const current={title:row.title,category:row.category,note:row.note};
   const title=emailTitle(parsed,row.show_recipient);
   const suggestedCategory=emailExpenseCategory(parsed.title,parsed);
   const note=emailNote(parsed),lines=new Set(String(row.note||'').split('\n'));
   const suggestedNote=!row.note||/^Dicatat dari email (?:BCA|Livin’)(?:\n|$)/.test(row.note)&&
     [...lines].every(line=>note.split('\n').includes(line))?note:
     [row.note,...note.split('\n').filter(line=>!lines.has(line))].join('\n');
   const suggested={title,category:row.type==='expense'&&row.category==='Lainnya'?suggestedCategory:row.category,
    note:suggestedNote.length<=500?suggestedNote:row.note};
   const revision=await sha(JSON.stringify([row.id,row.updated_at,current,suggested,row.payload]));
   if(method==='GET')return json({current,suggested,revision});
   const d=await body(request);
   if(d.revision!==revision)return bad('Rincian sudah berubah. Buka ulang pratinjau.',409);
   const updated=await db.exec(`UPDATE transactions SET title=?,category=?,note=?,updated_at=?
    WHERE id=? AND household_id=? AND updated_at IS ? AND title IS ? AND category IS ? AND note IS ?
    AND EXISTS(SELECT 1 FROM email_imports WHERE id=? AND payload=?)`,
    [suggested.title,suggested.category,suggested.note,now(),row.id,h,row.updated_at,row.title,row.category,row.note,description[1],row.payload]);
   return updated.affected===1?json({ok:true}):bad('Rincian sudah berubah. Buka ulang pratinjau.',409);
  }
  const match=path.match(/^\/api\/email\/imports\/([a-f0-9]{64})\/(approve|reject)$/);
  if(match&&method==='POST'){
   const event=await one(db,'SELECT * FROM email_imports WHERE id=? AND user_id=? AND household_id=?',[match[1],uid,h]);
   if(!event)return bad('Email tidak ditemukan.',404);
   if(match[2]==='reject'){
    if(event.status!=='review')return json({status:event.status,duplicate:true});
    if(await one(db,'SELECT id FROM transactions WHERE id=?',['email-'+event.id]))return bad('Transaksi sudah tersimpan. Muat ulang dan tinjau dari halaman Transaksi.',409);
    const result=await db.exec("UPDATE email_imports SET status='rejected' WHERE id=? AND status='review' AND NOT EXISTS(SELECT 1 FROM transactions WHERE id=?)",[event.id,'email-'+event.id]);
    if(result.affected!==1)return bad('Transaksi sedang atau sudah dicatat. Muat ulang riwayat.',409);
    return json({status:'rejected'});
   }
   if(!['review','posted'].includes(event.status))return json({status:event.status,duplicate:true});
   const values=await body(request);
   if(values.rememberRule!==true)return event.status==='review'?post(event,values,user):json({status:event.status,duplicate:true});
   const parsed=JSON.parse(event.payload);
   const recorded=event.status==='posted'?await one(db,'SELECT title,category,type,amount FROM transactions WHERE id=? AND household_id=?',[event.transaction_id,h]):null;
   if(event.status==='posted'&&(!recorded||recorded.type!=='expense'))return bad('Aturan hanya tersedia untuk pengeluaran yang masih tercatat.',409);
   const title=trim(recorded?.title??values.title,90);
   const category=trim(recorded?.category??values.category,50)||emailExpenseCategory(title,parsed);
   if(!parsed.ruleMatch||(!recorded&&values.type!=='expense')||!title||!EXPENSE_CATEGORIES.includes(category)){
    return bad('Pilih Pengeluaran dan kategori yang tersedia untuk menyimpan aturan.');
   }
   const maxAmount=parsed.ruleMatch.kind==='bank-transfer'?Number(values.maxAmount):null;
   if(maxAmount!==null&&(!money(maxAmount)||maxAmount<Number(recorded?.amount??values.amount)||maxAmount<parsed.amount)){
    return bad('Isi batas otomatis setidaknya sebesar nominal transaksi ini.');
   }
   const result=event.status==='review'?await post(event,values,user):json({status:'posted',transactionId:event.transaction_id});
   if(!result.ok)return result;
   const transactionId='email-'+event.id;
   const transaction=await one(db,'SELECT title,category,type FROM transactions WHERE id=? AND household_id=?',[transactionId,h]);
   if(transaction?.type!=='expense'||transaction.title!==title||transaction.category!==category){
    return json({status:'posted',transactionId,ruleSaved:false});
   }
   await db.exec(`INSERT OR IGNORE INTO email_rules (id,integration_id,kind,match_key,match_label,title,category,max_amount)
    SELECT ?,id,?,?,?,?,?,? FROM email_integrations WHERE id=? AND user_id=? AND household_id=? AND token_hash IS NOT NULL`,
    [crypto.randomUUID(),parsed.ruleMatch.kind,ruleKey(parsed.ruleMatch),parsed.ruleMatch.label,title,category,maxAmount,event.integration_id,uid,h]);
   const saved=await one(db,'SELECT title,category,max_amount FROM email_rules WHERE integration_id=? AND kind=? AND match_key=?',
    [event.integration_id,parsed.ruleMatch.kind,ruleKey(parsed.ruleMatch)]);
   return json({status:'posted',transactionId,ruleSaved:saved?.title===title&&saved.category===category&&saved.max_amount===maxAmount});
  }
  return bad('Endpoint email tidak ditemukan.',404);
 };
}
