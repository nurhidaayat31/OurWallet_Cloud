import {readJson} from './request.js';
import {googleEnabled,googleStart,googleProfile,pendingProfile,pendingCookie,cookie as authCookie,redirect} from './google.js';
import {register,createInvite,revokeInvites,removeMember,findOrLinkGoogleUser} from './households.js';
import {makeEmailApi} from './email.js';
import {all,one,init,initFinance} from './db.js';
import {hashPassword,checkPassword,issueToken,verifyToken} from './auth.js';
import {classifyExpense,classifyIncome,expenseCategoryFromText as smartExpenseCategory,incomeCategoryFromText as smartIncomeCategory,EXPENSE_CATEGORIES} from './categories.js';
const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...headers}});
const bad=(message,status=400)=>json({error:message},status);
const str=(v,max=120)=>typeof v==='string'?v.trim().slice(0,max):'';
const money=v=>Number.isSafeInteger(v)&&v>0&&v<=1_000_000_000_000;
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const monthKey=v=>typeof v==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(v);
const nonNegativeMoney=v=>Number.isSafeInteger(v)&&v>=0&&v<=1_000_000_000_000;
const budgetGroups=new Set(['primary','secondary','saving','debt']);
const budgetCadence=new Set(['monthly','weekly']);
const FAMILY_BUDGET_PERSON='__family__';
const id=()=>crypto.randomUUID();
const now=()=>new Date().toISOString();
async function resolveOwner(db,householdId,value,fallbackUser=null){
 const raw=str(value,80);
 if(raw===FAMILY_BUDGET_PERSON||raw.toLowerCase()==='keluarga')return {owner_type:'family',member_id:null,person:FAMILY_BUDGET_PERSON,key:FAMILY_BUDGET_PERSON};
 let member=null;
 if(raw)member=await one(db,'SELECT id,name FROM users WHERE household_id=? AND (id=? OR lower(name)=lower(?)) LIMIT 1',[householdId,raw,raw]);
 if(!member&&!raw&&fallbackUser)member={id:fallbackUser.id,name:fallbackUser.name};
 return member?{owner_type:'member',member_id:member.id,person:member.name,key:member.id}:null;
}
async function hasBudgetCategoryConflict(db,householdId,month,owner,categories,excludeId=''){
 const rows=owner.owner_type==='family'
  ?await all(db,"SELECT id,categories FROM budget_items WHERE household_id=? AND month=? AND owner_type='family'",[householdId,month])
  :await all(db,"SELECT id,categories FROM budget_items WHERE household_id=? AND month=? AND owner_type='member' AND member_id=?",[householdId,month,owner.member_id]);
 const wanted=new Set(categories);
 for(const row of rows){
  if(excludeId&&row.id===excludeId)continue;
  for(const cat of String(row.categories||'').split('|').filter(Boolean))if(wanted.has(cat))return cat;
 }
 return '';
}
function daysInMonth(y,m){return new Date(Date.UTC(y,m,0)).getUTCDate();}
function recurringDueDate(year,month,day){return `${year}-${String(month).padStart(2,'0')}-${String(Math.min(day,daysInMonth(year,month))).padStart(2,'0')}`;}
async function ensureRecurringInstances(db,householdId,anchor=new Date().toISOString().slice(0,10)){
 // Satu insert untuk seluruh jadwal, bukan satu fetch Turso untuk tiap tanggal.
 await db.exec(`WITH months(month_start) AS (
  VALUES(date(?,'start of month','-1 month')),(date(?,'start of month')),
        (date(?,'start of month','+1 month')),(date(?,'start of month','+2 month'))
 ), candidates AS (
  SELECT r.id AS rule_id,r.household_id,r.start_date,r.end_date,
   date(m.month_start,'+'||(MIN(r.day_of_month,CAST(strftime('%d',date(m.month_start,'+1 month','-1 day')) AS INTEGER))-1)||' days') AS due
  FROM recurring_rules r CROSS JOIN months m WHERE r.household_id=? AND r.active=1
 ) INSERT OR IGNORE INTO recurring_instances (id,household_id,rule_id,due_date,status,transaction_id,paid_at,created_at)
 SELECT lower(hex(randomblob(16))),household_id,rule_id,due,'pending',NULL,'',?
 FROM candidates WHERE due>=start_date AND (end_date='' OR due<=end_date)`,[anchor,anchor,anchor,anchor,householdId,now()]);
}

async function accountBalanceExcluding(db,householdId,accountId,excludeId=''){
 const row=await one(db,`SELECT a.id,a.name,a.holder,a.kind,a.archived,a.opening_balance + COALESCE(SUM(CASE WHEN t.type='income' AND t.account_id=a.id THEN t.amount WHEN t.type='expense' AND t.account_id=a.id THEN -t.amount WHEN t.type='transfer' AND t.account_id=a.id THEN -t.amount WHEN t.type='transfer' AND t.to_account_id=a.id THEN t.amount ELSE 0 END),0) AS balance FROM accounts a LEFT JOIN transactions t ON t.household_id=a.household_id AND (t.account_id=a.id OR t.to_account_id=a.id) AND (?='' OR t.id<>?) WHERE a.household_id=? AND a.id=? GROUP BY a.id`,[excludeId,excludeId,householdId,accountId]);
 return row;
}
function titleCase(v){return v?v.charAt(0).toUpperCase()+v.slice(1):v;}
const categoryFromText=text=>smartExpenseCategory(text);
const incomeCategoryFromText=text=>smartIncomeCategory(text);
function parseQuickExpense(raw){
 const original=str(raw,280); if(!original)return null;
 let amount=0,amountText='';
 const unit=/(-?\d+(?:[.,]\d+)?)\s*(jt|juta|rb|ribu|k)\b/ig;
 const unitMatches=[...original.matchAll(unit)];
 if(unitMatches.length){
  const m=unitMatches[unitMatches.length-1],n=Number(m[1].replace(',','.'));
  const mult=/^(jt|juta)$/i.test(m[2])?1_000_000:1_000;
  amount=Math.round(n*mult);amountText=m[0];
 }else{
  const nums=[...original.matchAll(/\b\d{1,3}(?:[.]\d{3})+\b|\b\d{4,12}\b/g)];
  if(nums.length){const m=nums[nums.length-1];amount=Number(m[0].replace(/\./g,''));amountText=m[0];}
 }
 if(!money(amount))return null;
 let title=original;
 if(amountText)title=title.replace(amountText,' ');
 title=title.replace(/^\s*(pengeluaran|keluar|expense|bayar|dibayar|habis)\b\s*[:\-]?\s*/i,'')
            .replace(/\s{2,}/g,' ').replace(/^[,;:\-\s]+|[,;:\-\s]+$/g,'').trim();
 title=title.replace(/\s+(?:dari|from|pakai|pake|via|lewat)\s+[a-z0-9 ._-]{1,50}$/i,'').trim();
 title=titleCase(title||'Pengeluaran');
 return {amount,title,category:categoryFromText(original),raw:original};
}
function parseReceiptMoney(raw){
 let value=String(raw||'').toLowerCase().replace(/\b(?:rp|idr)\.?/g,'').replace(/\s+/g,'').replace(/[^0-9.,]/g,'');
 if(!value)return 0;
 const dots=(value.match(/\./g)||[]).length,commas=(value.match(/,/g)||[]).length;
 if(dots&&commas){
  const decimal=value.lastIndexOf('.')>value.lastIndexOf(',')?'.':',';
  const parts=value.split(decimal),fraction=parts.pop();
  const integer=parts.join(decimal).replace(/[.,]/g,'');
  value=fraction.length===2?integer:`${integer}${fraction}`;
 }else if(dots||commas){
  const sep=dots?'.':',',parts=value.split(sep),last=parts[parts.length-1];
  if(last.length===2&&parts.slice(0,-1).join('').length>=4)value=parts.slice(0,-1).join('');
  else value=parts.join('');
 }
 const amount=Number(value);
 return money(amount)?amount:0;
}
function receiptAmounts(text){
 const matches=String(text||'').match(/(?:\b(?:rp|idr)\.?\s*)?(?:\d{1,3}(?:[., ]\d{3})+(?:[.,]\d{2})?|\d{3,12}(?:[.,]\d{2})?)/ig)||[];
 return matches.map(raw=>({raw,amount:parseReceiptMoney(raw)})).filter(x=>x.amount);
}
function receiptDate(text){
 const make=(y,m,d)=>{
  y=Number(y);m=Number(m);d=Number(d);if(y<100)y+=2000;
  const value=`${String(y).padStart(4,'0')}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
  return date(value)?value:'';
 };
 let m=String(text||'').match(/\b(20\d{2})[\/.\-](\d{1,2})[\/.\-](\d{1,2})\b/);
 if(m)return make(m[1],m[2],m[3]);
 m=String(text||'').match(/\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](20\d{2}|\d{2})\b/);
 if(m)return make(m[3],m[2],m[1]);
 const months={jan:1,feb:2,mar:3,apr:4,mei:5,may:5,jun:6,jul:7,agu:8,aug:8,sep:9,okt:10,oct:10,nov:11,des:12,dec:12};
 m=String(text||'').toLowerCase().match(/\b(\d{1,2})\s+(jan|feb|mar|apr|mei|may|jun|jul|agu|aug|sep|okt|oct|nov|des|dec)[a-z]*\s+(20\d{2}|\d{2})\b/);
 return m?make(m[3],months[m[2]],m[1]):'';
}
function receiptMerchant(lines){
 const noise=/\b(receipt|struk|invoice|faktur|tax|npwp|telp|telepon|phone|kasir|cashier|tanggal|date|time|waktu|subtotal|total|jumlah|tunai|cash|change|kembali|terima kasih|thank you)\b/i;
 for(const raw of lines.slice(0,12)){
  const line=raw.replace(/^[^a-z0-9]+|[^a-z0-9 .&'()\-/]+$/ig,'').replace(/\s{2,}/g,' ').trim();
  if(line.length<2||line.length>80||noise.test(line)||receiptDate(line)||/^(?:rp\.?|idr)?\s*[\d., ]+$/i.test(line))continue;
  const letters=(line.match(/[a-z]/ig)||[]).length;if(letters<2)continue;
  return str(line,80);
 }
 return 'Belanja dari struk';
}
function parseReceipt(raw){
 const original=typeof raw==='string'?raw.trim().slice(0,12000):'';
 if(!original)return {error:'Teks OCR struk kosong.'};
 const lines=original.split(/\r?\n/).map(x=>x.replace(/\s{2,}/g,' ').trim()).filter(Boolean).slice(0,240);
 const labelRules=[
  {rx:/\b(grand\s*total|total\s+(?:bayar|pembayaran|payment|belanja|tagihan|akhir|netto)|amount\s+due|total\s+due|jumlah\s+bayar)\b/i,score:120},
  {rx:/\btotal\b/i,score:100},
  {rx:/\bjumlah\b/i,score:80}
 ];
 const reject=/\b(sub\s*total|subtotal|diskon|discount|hemat|saving|pajak|tax|ppn|kembali|change|kembalian|qty|quantity|item)\b/i;
 const candidates=[];
 for(let i=0;i<lines.length;i++){
  const line=lines[i];if(reject.test(line))continue;
  const rule=labelRules.find(r=>r.rx.test(line));if(!rule)continue;
  const match=line.match(rule.rx);
  let amounts=receiptAmounts(line.slice((match?.index||0)+(match?.[0]?.length||0)));
  let source=line;
  if(!amounts.length&&i+1<lines.length&&!reject.test(lines[i+1])){amounts=receiptAmounts(lines[i+1]);source=`${line} ${lines[i+1]}`;}
  if(amounts.length)candidates.push({amount:amounts[0].amount,ambiguous:new Set(amounts.map(x=>x.amount)).size>1,score:rule.score,line:str(source,140)});
 }
 if(!candidates.length)return {error:'Total struk tidak ditemukan. Pastikan foto memperlihatkan baris TOTAL atau GRAND TOTAL dengan jelas.'};
 candidates.sort((a,b)=>b.score-a.score);
 const bestScore=candidates[0].score,best=candidates.filter(x=>x.score===bestScore),amounts=[...new Set(best.map(x=>x.amount))];
 if(amounts.length!==1||best.some(x=>x.ambiguous))return {error:'Total struk ambigu. Ada lebih dari satu nilai TOTAL yang berbeda; periksa foto atau masukkan transaksi lewat Keyboard.'};
 const amount=amounts[0];
 const title=receiptMerchant(lines),readDate=receiptDate(original),occurred=readDate||new Date().toISOString().slice(0,10);
 const merchantCategory=categoryFromText(title),category=merchantCategory==='Lainnya'?categoryFromText(original):merchantCategory;
 return {amount,title,category,date:occurred,totalLine:best.find(x=>x.amount===amount)?.line||best[0].line,confidence:readDate?'high':'medium',dateInferred:!readDate};
}
function rupiah(value){return `Rp${String(value).replace(/\B(?=(\d{3})+(?!\d))/g,'.')}`;}
function displayDate(value){const [y,m,d]=String(value).split('-');return y&&m&&d?`${d}/${m}/${y}`:value;}
async function tokenHash(token){const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));return [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,'0')).join('');}
const pickAccount=(db,h,a)=>one(db,'SELECT * FROM accounts WHERE household_id=? AND id=? AND archived=0',[h,a]);
function norm(v){return String(v||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();}
function isBankAccount(account){return /bank/i.test(String(account?.kind||''));}
function accountFromText(accounts,text){
 const raw=` ${norm(text)} `;
 const named=[...accounts].sort((a,b)=>norm(b.name).length-norm(a.name).length).find(a=>{const n=norm(a.name);return n.length>=2&&raw.includes(` ${n} `)});
 if(named)return named;
 const cash=/\b(cash|tunai)\b/i.test(text)?accounts.filter(a=>/tunai|cash/i.test(`${a.name} ${a.kind}`)):[];
 return cash.length===1?cash[0]:null;
}
function accountMentions(accounts,text){
 const raw=norm(text);
 return [...accounts].map(account=>({account,name:norm(account.name),index:raw.indexOf(norm(account.name))}))
  .filter(x=>x.name.length>=2&&x.index>=0).sort((a,b)=>a.index-b.index);
}
function accountAfter(accounts,text,words){
 const raw=norm(text);
 for(const word of words){
  const idx=raw.indexOf(norm(word));if(idx<0)continue;
  const rest=` ${raw.slice(idx+norm(word).length).trim()} `;
  const matches=accounts.map(account=>{const name=norm(account.name);return {account,name,index:name.length>=2?rest.indexOf(` ${name} `):-1};})
   .filter(x=>x.index>=0).sort((a,b)=>a.index-b.index||b.name.length-a.name.length);
  if(matches.length)return matches[0].account;
 }
 return null;
}
function transferIntent(accounts,text,defaultAccountId){
 const raw=String(text||'');
 const move=/\b(transfer|pindah saldo|pindahin saldo|pindahkan saldo)\b/i.test(raw);
 if(!move)return null;
 const bankAccounts=accounts.filter(isBankAccount);
 const mentions=accountMentions(bankAccounts,raw);
 let source=accountAfter(bankAccounts,raw,['dari','from','pakai','pake','via']);
 let destination=accountAfter(bankAccounts,raw,['ke','to','tujuan']);
 source=source||mentions[0]?.account||bankAccounts.find(a=>a.id===defaultAccountId)||null;
 destination=destination||mentions.find(x=>x.account.id!==source?.id)?.account||null;
 if(!source)return {error:'Rekening asal transfer belum terbaca. Tambahkan kata “dari BCA” atau atur rekening default Shortcut.'};
 if(!destination)return {error:'Rekening tujuan transfer belum terbaca. Contoh: “transfer dari BCA ke Mandiri 50rb”.'};
 if(source.id===destination.id)return {error:'Rekening asal dan tujuan transfer harus berbeda.'};
 return {source,destination,kind:'transfer'};
}

const balances=`SELECT a.id,a.name,a.holder,a.kind,a.opening_balance,a.created_at,a.archived, a.opening_balance + COALESCE((SELECT SUM(CASE WHEN t.type='income' AND t.account_id=a.id THEN t.amount WHEN t.type='expense' AND t.account_id=a.id THEN -t.amount WHEN t.type='transfer' AND t.account_id=a.id THEN -t.amount WHEN t.type='transfer' AND t.to_account_id=a.id THEN t.amount ELSE 0 END) FROM transactions t WHERE t.household_id=a.household_id AND (t.account_id=a.id OR t.to_account_id=a.id)),0) AS balance FROM accounts a WHERE a.household_id=? ORDER BY a.archived,a.created_at`;
const currentBalance=`a.opening_balance + COALESCE((SELECT SUM(CASE WHEN t.type='income' AND t.account_id=a.id THEN t.amount WHEN t.type='expense' AND t.account_id=a.id THEN -t.amount WHEN t.type='transfer' AND t.account_id=a.id THEN -t.amount WHEN t.type='transfer' AND t.to_account_id=a.id THEN t.amount ELSE 0 END) FROM transactions t WHERE t.household_id=a.household_id AND (t.account_id=a.id OR t.to_account_id=a.id)),0)`;
const body=req=>readJson(req,16000);
function setCookie(token,secure){return `ourwallet_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800${secure?'; Secure':''}`;}
export function makeApi(db,env){
 let initialized;const financeInitialized={};const emailApi=makeEmailApi(db,env.SESSION_SECRET);
 async function ready(){initialized??=init(db).catch(e=>{initialized=null;throw e});await initialized;}
 async function financeReady(module){financeInitialized[module]??=initFinance(db,module).catch(e=>{delete financeInitialized[module];throw e});await financeInitialized[module];}
 return async function api(request){
  const url=new URL(request.url), path=url.pathname, method=request.method;
  try {
   if(!env.SESSION_SECRET||env.SESSION_SECRET.length<24) return bad('SESSION_SECRET harus diatur minimal 24 karakter.',503);
   await ready();
   if(!['GET','HEAD'].includes(method)){const origin=request.headers.get('Origin');if(origin&&origin!==url.origin)return bad('Asal permintaan tidak cocok.',403);}
   if(path==='/api/health'&&method==='GET')return json({ok:true,database:'connected'});
   const passwordAuth=env.ALLOW_PASSWORD_AUTH==='1';
   if(path==='/api/status'&&method==='GET'){
    if(passwordAuth)return json({setup:(await one(db,'SELECT COUNT(*) AS n FROM users')).n===0});
    const pending=googleEnabled(env)?await pendingProfile(request,env):null;
    return json({setup:false,google:true,configured:googleEnabled(env),signupOpen:env.SIGNUP_OPEN==='1',pending:pending&&{name:pending.name,email:pending.email}});
   }
   if(path.startsWith('/api/auth/google/')&&method==='GET'){
    if(!googleEnabled(env))return bad('Login Google belum dikonfigurasi.',503);
    if(path==='/api/auth/google/start')return googleStart(request,env);
    if(path==='/api/auth/google/callback'){
     const {profile,error}=await googleProfile(request,env);
     const done=authCookie(request,'ow_oauth','',0);
     if(error)return redirect('/?gagal='+error,[done]);
     const known=await findOrLinkGoogleUser(db,profile);
     if(known)return redirect('/',[done,setCookie(await issueToken(known,env.SESSION_SECRET),url.protocol==='https:')]);
     return redirect('/',[done,await pendingCookie(request,env,profile)]);
    }
   }
   if(path==='/api/register'&&method==='POST'){
    const profile=await pendingProfile(request,env);
    if(!profile)return bad('Sesi pendaftaran habis. Tekan Masuk dengan Google lagi.',401);
    const result=await register(db,env,profile,await body(request));
    if(result.error)return bad(result.error,result.status);
    const response=json({ok:true},201,{'Set-Cookie':setCookie(await issueToken(result.user,env.SESSION_SECRET),url.protocol==='https:')});
    response.headers.append('Set-Cookie',authCookie(request,'ow_pending','',0));
    return response;
   }
   if(!passwordAuth&&['/api/setup','/api/login','/api/members'].includes(path))return bad('Gunakan Masuk dengan Google dan kode undangan.',404);
   if(path==='/api/setup'&&method==='POST'){
    if(!env.SETUP_SECRET||env.SETUP_SECRET.length<16)return bad('SETUP_SECRET harus diatur minimal 16 karakter.',503);
    const data=await body(request); if(!str(data.secret,256)||data.secret!==env.SETUP_SECRET)return bad('Kode penyiapan salah.',403);
    if((await one(db,'SELECT COUNT(*) AS n FROM users')).n!==0)return bad('Penyiapan awal sudah selesai.',409);
    const name=str(data.name,70), email=str(data.email,160).toLowerCase(),pass=data.password;
    if(!name||!/^\S+@\S+\.\S+$/.test(email)||typeof pass!=='string'||pass.length<12)return bad('Isi nama, email valid, dan kata sandi minimal 12 karakter.');
    const h=id(),u=id(),ts=now(),pw=await hashPassword(pass);
    await db.exec('INSERT INTO households (id,name,created_at) VALUES (?,?,?)',[h,str(data.householdName,80)||'Keluarga kita',ts]);
    await db.exec('INSERT INTO users (id,household_id,name,email,role,salt,password_hash,created_at) VALUES (?,?,?,?,?,?,?,?)',[u,h,name,email,'owner',pw.salt,pw.hash,ts]);
    const token=await issueToken({id:u,household_id:h},env.SESSION_SECRET);
    return json({ok:true},201, {'Set-Cookie':setCookie(token,url.protocol==='https:')});
   }
   if(path==='/api/login'&&method==='POST'){
    const data=await body(request),email=str(data.email,160).toLowerCase();
    const user=await one(db,'SELECT * FROM users WHERE email=?',[email]);
    if(!user||typeof data.password!=='string'||!(await checkPassword(data.password,user.salt,user.password_hash)))return bad('Email atau kata sandi salah.',401);
    return json({ok:true},200,{'Set-Cookie':setCookie(await issueToken(user,env.SESSION_SECRET),url.protocol==='https:')});
   }
   if(['/api/email/ingest','/api/email/sync-status'].includes(path))return await emailApi(request);
   const auth=request.headers.get('Authorization')||'';
   if(auth.startsWith('Bearer owe_'))return bad('Token email hanya dapat mengirim notifikasi email.',403);
   const shortcut=auth.startsWith('Bearer ow_');
   if(shortcut&&!((path==='/api/shortcut/accounts'&&method==='GET')||(path==='/api/shortcut/quick-expense'&&method==='POST')||(path==='/api/shortcut/receipt/preview'&&method==='POST')||(path==='/api/shortcut/receipt'&&method==='POST')||(path==='/api/transactions'&&method==='POST')))return bad('Token Shortcut hanya dapat membaca rekening dan mencatat transaksi.',403);
   let user;
   if(shortcut){
    const credential=auth.slice(7);
    if(!/^ow_[a-f0-9]{64}$/.test(credential))return bad('Token Shortcut tidak valid.',401);
    user=await one(db,'SELECT u.id,u.household_id,u.name,u.email,u.role,s.account_id AS shortcut_account_id FROM shortcut_tokens s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?',[await tokenHash(credential)]);
   } else {
    const raw=request.headers.get('Cookie')?.match(/(?:^|;\s*)ourwallet_session=([^;]+)/)?.[1]||'';
    const session=await verifyToken(raw,env.SESSION_SECRET);
    if(!session)return bad('Silakan masuk terlebih dahulu.',401);
    user=await one(db,'SELECT id,household_id,name,email,role FROM users WHERE id=? AND household_id=?',[session.id,session.household]);
   }
   if(!user)return bad('Sesi tidak berlaku.',401);
   const h=user.household_id;
   if(path.startsWith('/api/email/'))return await emailApi(request,user);
   if(path==='/api/categorize'&&method==='POST'){
    const d=await body(request),type=str(d.type,20),text=str(d.text,280);
    if(!text)return bad('Keterangan transaksi diperlukan.');
    const result=type==='income'?classifyIncome(text):classifyExpense(text);
    return json(result);
   }
   if(path==='/api/shortcut/accounts'&&method==='GET')return json({accounts:(await all(db,'SELECT id,name,holder,kind FROM accounts WHERE household_id=? AND archived=0 ORDER BY created_at',[h])).filter(isBankAccount)});
   if(path==='/api/shortcut/quick-expense'&&method==='POST'){
    const d=await body(request),parsed=parseQuickExpense(d.text),occurred=date(d.date)?d.date:new Date().toISOString().slice(0,10),shortcutPerson=str(d.person,50)===FAMILY_BUDGET_PERSON?FAMILY_BUDGET_PERSON:user.name;
    if(!parsed)return bad('Nominal tidak terbaca. Contoh: skincare 20rb, bensin 100rb, top up GoPay 50rb, atau tarik tunai 200rb dari BCA.');
    const accounts=(await all(db,'SELECT id,name,holder,kind FROM accounts WHERE household_id=? AND archived=0 ORDER BY created_at',[h])).filter(isBankAccount);
    const requested=str(d.accountId,80),storedDefault=str(user.shortcut_account_id,80),defaultAccountId=(accounts.find(a=>a.id===requested)?.id)||(accounts.find(a=>a.id===storedDefault)?.id)||(accounts.length===1?accounts[0].id:'');
    const move=transferIntent(accounts,parsed.raw,defaultAccountId);
    const cols='id,household_id,type,amount,title,category,person,member_id,account_id,to_account_id,occurred_on,note,created_by,created_at,updated_at';
    if(move){
     if(move.error)return bad(move.error,409);
     const tr={id:id(),household_id:h,type:'transfer',amount:parsed.amount,title:move.kind==='cash-withdrawal'?'Tarik tunai':move.kind==='topup'?`Top up ${move.destination.name}`:parsed.title,category:'Transfer',person:user.name,member_id:user.id,account_id:move.source.id,to_account_id:move.destination.id,occurred_on:occurred,note:`Dicatat lewat Shortcut pintar · ${move.source.name} → ${move.destination.name}`,created_by:user.id,created_at:now()};
     const params=[tr.id,h,tr.type,tr.amount,tr.title,tr.category,tr.person,tr.member_id,tr.account_id,tr.to_account_id,occurred,tr.note,user.id,tr.created_at,tr.created_at];
     const result=await db.exec(`INSERT INTO transactions (${cols}) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,? FROM accounts a WHERE a.id=? AND a.household_id=? AND a.archived=0 AND (${currentBalance})>=?`,[...params,tr.account_id,h,tr.amount]);
     if(result.affected!==1)return bad(`Saldo ${move.source.name} tidak mencukupi.`);
     return json({transaction:tr,parsed:{type:'transfer',amount:tr.amount,title:tr.title,category:'Transfer',date:tr.occurred_on,account:move.source.name,toAccount:move.destination.name,transferKind:move.kind}},201);
    }
    const hinted=accountFromText(accounts,parsed.raw),accountId=requested||hinted?.id||str(user.shortcut_account_id,80)||(accounts.length===1?accounts[0].id:'');
    const account=accounts.find(a=>a.id===accountId);
    if(!account)return bad('Pilih rekening default untuk token Shortcut di Pengaturan OurWallet.',409);
    const tr={id:id(),household_id:h,type:'expense',amount:parsed.amount,title:parsed.title,category:parsed.category,person:shortcutPerson,member_id:shortcutPerson===FAMILY_BUDGET_PERSON?null:user.id,account_id:accountId,to_account_id:null,occurred_on:occurred,note:`Dicatat lewat Shortcut pintar · ${account.name}`,created_by:user.id,created_at:now()};
    const params=[tr.id,h,tr.type,tr.amount,tr.title,tr.category,tr.person,tr.member_id,accountId,null,occurred,tr.note,user.id,tr.created_at,tr.created_at];
    const result=await db.exec(`INSERT INTO transactions (${cols}) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,? FROM accounts a WHERE a.id=? AND a.household_id=? AND a.archived=0 AND (${currentBalance})>=?`,[...params,accountId,h,tr.amount]);
    if(result.affected!==1)return bad('Saldo rekening asal tidak mencukupi.');
    return json({transaction:tr,parsed:{type:'expense',amount:tr.amount,title:tr.title,category:tr.category,date:tr.occurred_on,account:account.name}},201);
   }
   if((path==='/api/shortcut/receipt/preview'||path==='/api/shortcut/receipt')&&method==='POST'){
    const d=await body(request),parsed=parseReceipt(d.text),shortcutPerson=str(d.person,50)===FAMILY_BUDGET_PERSON?FAMILY_BUDGET_PERSON:user.name;
    if(parsed.error)return bad(parsed.error,422);
    const accounts=(await all(db,'SELECT id,name,holder,kind FROM accounts WHERE household_id=? AND archived=0 ORDER BY created_at',[h])).filter(isBankAccount);
    const requested=str(d.accountId,80),storedDefault=str(user.shortcut_account_id,80),accountId=(accounts.find(a=>a.id===requested)?.id)||(accounts.find(a=>a.id===storedDefault)?.id)||(accounts.length===1?accounts[0].id:'');
    const account=accounts.find(a=>a.id===accountId);
    if(!account)return bad('Pilih rekening default untuk token Shortcut di Pengaturan OurWallet.',409);
    const balanceRow=await one(db,`SELECT * FROM (${balances}) WHERE id=?`,[h,accountId]);
    if(!balanceRow||balanceRow.balance<parsed.amount)return bad(`Saldo ${account.name} tidak mencukupi untuk ${rupiah(parsed.amount)}.`,409);
    const preview={amount:parsed.amount,title:parsed.title,category:parsed.category,date:parsed.date,accountId,account:account.name,totalLine:parsed.totalLine,confidence:parsed.confidence};
    const message=`${preview.title}\n${rupiah(preview.amount)} · ${preview.category}\nTanggal ${displayDate(preview.date)}${parsed.dateInferred?' (tanggal struk tidak terbaca; periksa sebelum menyimpan)':''}\nRekening ${preview.account}\n\nTotal terbaca dari: ${preview.totalLine}`;
    if(path==='/api/shortcut/receipt/preview')return json({preview,message});
    const confirmed=d.confirm===true||String(d.confirm||'').toLowerCase()==='true'||d.confirm===1;
    if(!confirmed)return bad('Konfirmasi struk diperlukan sebelum transaksi disimpan. Gunakan preview lalu kirim confirm=true.',400);
    const tr={id:id(),household_id:h,type:'expense',amount:parsed.amount,title:parsed.title,category:parsed.category,person:shortcutPerson,member_id:shortcutPerson===FAMILY_BUDGET_PERSON?null:user.id,account_id:accountId,to_account_id:null,occurred_on:parsed.date,note:`Dipindai dari struk lewat Shortcut · ${account.name}`,created_by:user.id,created_at:now()};
    const params=[tr.id,h,tr.type,tr.amount,tr.title,tr.category,tr.person,tr.member_id,accountId,null,tr.occurred_on,tr.note,user.id,tr.created_at,tr.created_at];
    const cols='id,household_id,type,amount,title,category,person,member_id,account_id,to_account_id,occurred_on,note,created_by,created_at,updated_at';
    const result=await db.exec(`INSERT INTO transactions (${cols}) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,? FROM accounts a WHERE a.id=? AND a.household_id=? AND a.archived=0 AND (${currentBalance})>=?`,[...params,accountId,h,tr.amount]);
    if(result.affected!==1)return bad('Saldo rekening asal tidak mencukupi.');
    return json({transaction:tr,parsed:preview,message:`Tersimpan: ${tr.title} · ${rupiah(tr.amount)}`},201);
   }
   if(path==='/api/shortcut/tokens'&&method==='GET')return json({installUrl:/^https:\/\/www\.icloud\.com\/shortcuts\/[a-f0-9]{32}\/?$/i.test(env.SHORTCUT_URL||'')?env.SHORTCUT_URL:'',tokens:await all(db,'SELECT s.id,s.name,s.account_id,a.name AS account_name,s.created_at FROM shortcut_tokens s LEFT JOIN accounts a ON a.id=s.account_id WHERE s.user_id=? ORDER BY s.created_at DESC',[user.id])});
   if(path==='/api/shortcut/tokens'&&method==='POST'){
    const d=await body(request),name=str(d.name,60)||'iPhone',accountId=str(d.accountId,80);
    if(accountId){const shortcutAccount=await pickAccount(db,h,accountId);if(!shortcutAccount||!isBankAccount(shortcutAccount))return bad('Rekening default Shortcut harus berupa rekening bank aktif.',404);}
    const secret='ow_'+[...crypto.getRandomValues(new Uint8Array(32))].map(x=>x.toString(16).padStart(2,'0')).join('');
    await db.exec('INSERT INTO shortcut_tokens (id,user_id,token_hash,name,account_id,created_at) VALUES (?,?,?,?,?,?)',[id(),user.id,await tokenHash(secret),name,accountId||null,now()]);
    return json({token:secret},201);
   }
   if(path.startsWith('/api/shortcut/tokens/')&&method==='DELETE'){
    const result=await db.exec('DELETE FROM shortcut_tokens WHERE id=? AND user_id=?',[path.slice('/api/shortcut/tokens/'.length),user.id]);
    return result.affected?json({ok:true}):bad('Token tidak ditemukan.',404);
   }
   if(path==='/api/logout'&&method==='POST')return json({ok:true},200,{'Set-Cookie':`ourwallet_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${url.protocol==='https:'?'; Secure':''}`});
   if(path==='/api/state'&&method==='GET'){
    const month=url.searchParams.get('month');
    if(month!==null&&!monthKey(month))return bad('Periode transaksi tidak valid.');
    const [accounts,transactions,household,members,adjustments]=await Promise.all([
     all(db,balances,[h]),
     all(db,`SELECT t.*,CASE WHEN t.person='${FAMILY_BUDGET_PERSON}' THEN '${FAMILY_BUDGET_PERSON}' ELSE COALESCE(u.name,t.person) END AS person FROM transactions t LEFT JOIN users u ON u.id=t.member_id AND u.household_id=t.household_id WHERE t.household_id=? AND (t.id IN (SELECT id FROM transactions WHERE household_id=? ORDER BY occurred_on DESC,created_at DESC LIMIT 1000) OR (? IS NOT NULL AND substr(t.occurred_on,1,7)=?)) ORDER BY t.occurred_on DESC,t.created_at DESC`,[h,h,month,month]),
     one(db,'SELECT name FROM households WHERE id=?',[h]),
     all(db,'SELECT id,name,email,role FROM users WHERE household_id=? ORDER BY created_at',[h]),
     all(db,'SELECT b.id,b.account_id,b.balance_before,b.balance_after,b.difference,b.note,b.created_at,u.name AS created_by_name,a.name AS account_name FROM balance_adjustments b LEFT JOIN users u ON u.id=b.created_by LEFT JOIN accounts a ON a.id=b.account_id WHERE b.household_id=? ORDER BY b.created_at DESC LIMIT 100',[h])]);
    return json({user,household,accounts,transactions,members,balanceAdjustments:adjustments});
   }
   if(path==='/api/budget'&&method==='GET'){
    await financeReady('budget');
    const month=monthKey(url.searchParams.get('month'))?url.searchParams.get('month'):new Date().toISOString().slice(0,7);
    const row=await one(db,'SELECT month,expected_income,needs_limit,wants_limit,savings_target,updated_at FROM budgets WHERE household_id=? AND month=?',[h,month]);
    return json({budget:row||{month,expected_income:0,needs_limit:0,wants_limit:0,savings_target:0,updated_at:''}});
   }
   if(path==='/api/budget'&&method==='PUT'){
    await financeReady('budget');
    const d=await body(request),month=str(d.month,7),expected=Number(d.expectedIncome),needs=Number(d.needsLimit),wants=Number(d.wantsLimit),savings=Number(d.savingsTarget);
    if(!monthKey(month)||![expected,needs,wants,savings].every(nonNegativeMoney))return bad('Periode dan nominal budget harus valid.');
    const updated=now();
    await db.exec(`INSERT INTO budgets (household_id,month,expected_income,needs_limit,wants_limit,savings_target,updated_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(household_id,month) DO UPDATE SET expected_income=excluded.expected_income,needs_limit=excluded.needs_limit,wants_limit=excluded.wants_limit,savings_target=excluded.savings_target,updated_at=excluded.updated_at`,[h,month,expected,needs,wants,savings,updated]);
    return json({budget:{month,expected_income:expected,needs_limit:needs,wants_limit:wants,savings_target:savings,updated_at:updated}});
   }
   if(path==='/api/budget-items'&&method==='GET'){
    await financeReady('budget');
    const month=monthKey(url.searchParams.get('month'))?url.searchParams.get('month'):new Date().toISOString().slice(0,7);
    const items=await all(db,`SELECT b.id,b.month,CASE WHEN b.owner_type='family' THEN '${FAMILY_BUDGET_PERSON}' ELSE COALESCE(u.name,b.person) END AS person,b.owner_type,b.member_id,b.group_name,b.label,b.categories,b.target_min,b.target_max,b.cadence,b.sort_order,b.created_at,b.updated_at FROM budget_items b LEFT JOIN users u ON u.id=b.member_id AND u.household_id=b.household_id WHERE b.household_id=? AND b.month=? ORDER BY b.owner_type,b.member_id,CASE b.group_name WHEN 'primary' THEN 1 WHEN 'secondary' THEN 2 WHEN 'saving' THEN 3 ELSE 4 END,b.sort_order,b.created_at`,[h,month]);
    return json({items});
   }
   if(path==='/api/budget-items'&&method==='DELETE'){
    await financeReady('budget');
    const month=url.searchParams.get('month'),person=url.searchParams.get('person');
    if(!monthKey(month)||!person)return bad('Bulan dan scope budget wajib dipilih.');
    const owner=await resolveOwner(db,h,person);
    if(!owner)return bad('Scope budget tidak valid.');
    const result=await db.exec("DELETE FROM budget_items WHERE household_id=? AND month=? AND owner_type=? AND COALESCE(member_id,'')=COALESCE(?,'')",[h,month,owner.owner_type,owner.member_id]);
    return json({ok:true,deleted:result.affected,month,person:owner.key});
   }
   if(path==='/api/budget-items'&&method==='POST'){
    await financeReady('budget');
    const d=await body(request),month=str(d.month,7),owner=await resolveOwner(db,h,d.ownerKey||d.memberId||d.person,user),group=str(d.group,16),label=str(d.label,70),cadence=str(d.cadence,10)||'monthly',targetMin=Number(d.targetMin||0),targetMax=Number(d.targetMax||0);
    const categories=Array.isArray(d.categories)?d.categories.map(x=>str(x,50)).filter(x=>EXPENSE_CATEGORIES.includes(x)).slice(0,12):[];
    if(!monthKey(month)||!owner||!budgetGroups.has(group)||!label||!budgetCadence.has(cadence)||!nonNegativeMoney(targetMin)||!nonNegativeMoney(targetMax)||(targetMax&&targetMax<targetMin))return bad('Item budget belum valid.');
    if(!categories.length&&group!=='debt')return bad('Pilih minimal satu kategori transaksi untuk item budget.');
    const conflict=await hasBudgetCategoryConflict(db,h,month,owner,categories);
    if(conflict)return bad(`Kategori ${conflict} sudah dipakai item budget lain pada scope yang sama.`);
    const maxOrder=await one(db,'SELECT COALESCE(MAX(sort_order),0) AS n FROM budget_items WHERE household_id=? AND month=? AND owner_type=? AND COALESCE(member_id,\'\')=COALESCE(?,\'\') AND group_name=?',[h,month,owner.owner_type,owner.member_id,group]);
    const item={id:id(),month,person:owner.person,owner_type:owner.owner_type,member_id:owner.member_id,group_name:group,label,categories:categories.join('|'),target_min:targetMin,target_max:targetMax||targetMin,cadence,sort_order:Number(maxOrder?.n||0)+1,created_at:now(),updated_at:now()};
    await db.exec('INSERT INTO budget_items (id,household_id,month,person,owner_type,member_id,group_name,label,categories,target_min,target_max,cadence,sort_order,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',[item.id,h,month,item.person,item.owner_type,item.member_id,group,label,item.categories,item.target_min,item.target_max,item.cadence,item.sort_order,item.created_at,item.updated_at]);
    return json({item},201);
   }
   if(path.startsWith('/api/budget-items/')&&method==='PATCH'){
    await financeReady('budget');
    const bid=path.slice('/api/budget-items/'.length),existing=await one(db,'SELECT id,month FROM budget_items WHERE id=? AND household_id=?',[bid,h]);
    if(!existing)return bad('Item budget tidak ditemukan.',404);
    const d=await body(request),owner=await resolveOwner(db,h,d.ownerKey||d.memberId||d.person,user),group=str(d.group,16),label=str(d.label,70),cadence=str(d.cadence,10)||'monthly',targetMin=Number(d.targetMin||0),targetMax=Number(d.targetMax||0);
    const categories=Array.isArray(d.categories)?d.categories.map(x=>str(x,50)).filter(x=>EXPENSE_CATEGORIES.includes(x)).slice(0,12):[];
    if(!owner||!budgetGroups.has(group)||!label||!budgetCadence.has(cadence)||!nonNegativeMoney(targetMin)||!nonNegativeMoney(targetMax)||(targetMax&&targetMax<targetMin))return bad('Item budget belum valid.');
    if(!categories.length&&group!=='debt')return bad('Pilih minimal satu kategori transaksi untuk item budget.');
    const conflict=await hasBudgetCategoryConflict(db,h,existing.month,owner,categories,bid);
    if(conflict)return bad(`Kategori ${conflict} sudah dipakai item budget lain pada scope yang sama.`);
    await db.exec('UPDATE budget_items SET person=?,owner_type=?,member_id=?,group_name=?,label=?,categories=?,target_min=?,target_max=?,cadence=?,updated_at=? WHERE id=? AND household_id=?',[owner.person,owner.owner_type,owner.member_id,group,label,categories.join('|'),targetMin,targetMax||targetMin,cadence,now(),bid,h]);
    return json({ok:true});
   }
   if(path.startsWith('/api/budget-items/')&&method==='DELETE'){
    await financeReady('budget');
    const bid=path.slice('/api/budget-items/'.length),result=await db.exec('DELETE FROM budget_items WHERE id=? AND household_id=?',[bid,h]);
    return result.affected?json({ok:true}):bad('Item budget tidak ditemukan.',404);
   }
   if(path==='/api/budget-copy'&&method==='POST'){
    await financeReady('budget');
    const d=await body(request),month=d.month,sourceMonth=d.sourceMonth;
    const owner=await resolveOwner(db,h,d.ownerKey||d.memberId||d.person,user);
    if(!monthKey(month)||!monthKey(sourceMonth)||month===sourceMonth||!owner)return bad('Pilih bulan sumber dan tujuan yang berbeda serta pemilik budget yang valid.');
    const scope="household_id=? AND month=? AND owner_type=? AND COALESCE(member_id,'')=COALESCE(?,'')";
    const args=[h,sourceMonth,owner.owner_type,owner.member_id];
    const source=await one(db,`SELECT COUNT(*) AS n FROM budget_items WHERE ${scope}`,args);
    if(!source.n)return bad('Belum ada budget pada bulan sumber untuk scope ini.',404);
    const targetArgs=[h,month,owner.owner_type,owner.member_id];
    const target=await one(db,`SELECT COUNT(*) AS n FROM budget_items WHERE ${scope}`,targetArgs);
    if(target.n)return bad('Budget bulan tujuan untuk scope ini sudah terisi. Pilih bulan atau scope yang masih kosong agar pengaturan yang ada tetap tersimpan.',409);
    const ts=now();
    // Satu pernyataan atomik: tidak ada salinan parsial dan pengecekan tujuan diulang saat insert.
    const result=await db.exec(`INSERT INTO budget_items (id,household_id,month,person,owner_type,member_id,group_name,label,categories,target_min,target_max,cadence,sort_order,created_at,updated_at)
     SELECT lower(hex(randomblob(16))),household_id,?,person,owner_type,member_id,group_name,label,categories,target_min,target_max,cadence,sort_order,?,?
     FROM budget_items WHERE ${scope} AND NOT EXISTS (SELECT 1 FROM budget_items WHERE ${scope})`,[month,ts,ts,...args,...targetArgs]);
    if(!result.affected)return bad('Budget tujuan sudah terisi atau sumber berubah. Muat ulang dan coba lagi.',409);
    return json({ok:true,copied:result.affected,month,sourceMonth});
   }
   if(path==='/api/budget-template'&&method==='POST'){
    await financeReady('budget');
    const d=await body(request),month=str(d.month,7),owner=await resolveOwner(db,h,d.ownerKey||d.memberId||d.person,user);
    if(!monthKey(month)||!owner)return bad('Periode dan pemilik budget wajib diisi.');
    const templates=owner.owner_type==='family'?[
      ['primary','Belanja dapur',['Groceries'],2500000,3000000,'monthly'],
      ['primary','Tagihan rumah',['Tagihan Rumah'],1000000,1500000,'monthly'],
      ['primary','Hunian',['Sewa & Hunian'],0,3000000,'monthly'],
      ['primary','Kebutuhan rumah',['Perlengkapan Rumah','Perbaikan Rumah'],500000,1000000,'monthly'],
      ['primary','Anak & bayi',['Anak & Bayi'],500000,1500000,'monthly'],
      ['primary','Kesehatan keluarga',['Kesehatan'],500000,1000000,'monthly'],
      ['primary','Pendidikan',['Pendidikan'],500000,1500000,'monthly'],
      ['secondary','Hiburan keluarga',['Hiburan'],300000,800000,'monthly'],
      ['secondary','Travel keluarga',['Travel'],500000,1500000,'monthly'],
      ['saving','Dana darurat keluarga',['Dana Darurat'],1000000,2000000,'monthly'],
      ['saving','Tabungan keluarga',['Tabungan & Investasi'],2000000,5000000,'monthly'],
      ['debt','Cicilan keluarga',['Cicilan & Utang'],0,0,'monthly']
    ]:[
      ['primary','Skincare',['Skincare','Skincare & Kosmetik'],800000,800000,'monthly'],
      ['primary','Makeup',['Makeup & Kosmetik'],800000,800000,'monthly'],
      ['primary','Jajan harian',['Makanan & Minuman'],2000000,2000000,'monthly'],
      ['primary','Transportasi',['BBM','Transportasi Online','Parkir & Tol','Transportasi Publik','Servis Kendaraan'],1200000,1200000,'monthly'],
      ['primary','Internet & langganan',['Internet & Pulsa','Langganan Digital'],100000,100000,'monthly'],
      ['secondary','Entertainment',['Hiburan'],800000,1000000,'weekly'],
      ['secondary','Self-care',['Barber & Salon','Perawatan Tubuh & Parfum'],500000,500000,'monthly'],
      ['secondary','Self reward / shopping',['Fashion','Elektronik','Belanja Lainnya'],500000,1000000,'monthly'],
      ['secondary','Hobi & olahraga',['Hobi & Olahraga'],500000,1000000,'monthly'],
      ['saving','Dana darurat',['Dana Darurat'],1000000,1000000,'monthly'],
      ['saving','Saving',['Tabungan & Investasi'],3000000,5000000,'monthly'],
      ['debt','Cicilan / utang',['Cicilan & Utang'],0,0,'monthly']
    ];
    await db.exec("DELETE FROM budget_items WHERE household_id=? AND month=? AND owner_type=? AND COALESCE(member_id,'')=COALESCE(?,'')",[h,month,owner.owner_type,owner.member_id]);
    let order=0;
    for(const [group,label,cats,min,max,cadence] of templates){
      order++;
      await db.exec('INSERT INTO budget_items (id,household_id,month,person,owner_type,member_id,group_name,label,categories,target_min,target_max,cadence,sort_order,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',[id(),h,month,owner.person,owner.owner_type,owner.member_id,group,label,cats.join('|'),min,max,cadence,order,now(),now()]);
    }
    return json({ok:true});
   }
   if(path==='/api/recurring'&&method==='GET'){
    await financeReady('recurring');
    const anchor=date(url.searchParams.get('date'))?url.searchParams.get('date'):new Date().toISOString().slice(0,10);
    await ensureRecurringInstances(db,h,anchor);
    const rules=await all(db,`SELECT r.*,CASE WHEN r.owner_type='family' THEN '${FAMILY_BUDGET_PERSON}' ELSE COALESCE(u.name,r.person) END AS person FROM recurring_rules r LEFT JOIN users u ON u.id=r.member_id WHERE r.household_id=? ORDER BY r.active DESC,r.day_of_month,r.created_at`,[h]);
    const instances=await all(db,`SELECT i.id,i.rule_id,i.due_date,i.status,i.transaction_id,i.paid_at,r.title,r.amount,r.type,r.category,r.account_id,r.to_account_id,r.owner_type,r.member_id,CASE WHEN r.owner_type='family' THEN '${FAMILY_BUDGET_PERSON}' ELSE COALESCE(u.name,r.person) END AS person FROM recurring_instances i JOIN recurring_rules r ON r.id=i.rule_id LEFT JOIN users u ON u.id=r.member_id WHERE i.household_id=? AND i.due_date>=date(?, '-40 day') AND i.due_date<=date(?, '+70 day') ORDER BY i.due_date,i.created_at`,[h,anchor,anchor]);
    return json({rules,instances:instances.map(x=>({...x,display_status:x.status==='pending'&&x.due_date<anchor?'overdue':x.status}))});
   }
   if(path==='/api/recurring'&&method==='POST'){
    await financeReady('recurring');
    const d=await body(request),type=str(d.type,20),amount=Number(d.amount),title=str(d.title,90),category=str(d.category,50),owner=await resolveOwner(db,h,d.ownerKey||d.memberId||d.person,user),accountId=str(d.accountId,80),toId=str(d.toAccountId,80),day=Number(d.dayOfMonth),startDate=date(d.startDate)?d.startDate:new Date().toISOString().slice(0,10),endDate=str(d.endDate,10),note=str(d.note,500);
    if(!['income','expense','transfer'].includes(type)||!money(amount)||!title||!owner||!Number.isSafeInteger(day)||day<1||day>31||(endDate&&!date(endDate)))return bad('Data transaksi berulang belum valid.');
    const source=await pickAccount(db,h,accountId);if(!source||!isBankAccount(source))return bad('Pilih rekening bank aktif.',404);
    if(type==='transfer'){const destination=await pickAccount(db,h,toId);if(!destination||!isBankAccount(destination)||accountId===toId)return bad('Pilih rekening tujuan yang berbeda.');}
    const ts=now(),rule={id:id(),household_id:h,type,amount,title,category:type==='transfer'?'Transfer':category||'Lainnya',owner_type:owner.owner_type,member_id:owner.member_id,person:owner.person,account_id:accountId,to_account_id:type==='transfer'?toId:null,frequency:'monthly',day_of_month:day,start_date:startDate,end_date:endDate,note,active:1,created_by:user.id,created_at:ts,updated_at:ts};
    await db.exec('INSERT INTO recurring_rules (id,household_id,type,title,amount,category,owner_type,member_id,person,account_id,to_account_id,frequency,day_of_month,start_date,end_date,note,active,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',[rule.id,h,type,title,amount,rule.category,rule.owner_type,rule.member_id,rule.person,accountId,rule.to_account_id,'monthly',day,startDate,endDate,note,1,user.id,ts,ts]);
    await ensureRecurringInstances(db,h,startDate);
    return json({rule},201);
   }
   if(path.startsWith('/api/recurring/instances/')&&path.endsWith('/pay')&&method==='POST'){
    await financeReady('recurring');
    const instanceId=path.slice('/api/recurring/instances/'.length,-'/pay'.length),instance=await one(db,'SELECT i.*,r.type,r.amount,r.title,r.category,r.person,r.owner_type,r.member_id,r.account_id,r.to_account_id,r.note FROM recurring_instances i JOIN recurring_rules r ON r.id=i.rule_id WHERE i.id=? AND i.household_id=?',[instanceId,h]);
    if(!instance)return bad('Tagihan tidak ditemukan.',404);if(instance.status==='paid')return bad('Tagihan ini sudah dibayar.',409);if(instance.status==='skipped')return bad('Tagihan ini sudah dilewati.',409);
    const d=await body(request).catch(()=>({})),occurred=date(d.date)?d.date:instance.due_date,source=await pickAccount(db,h,instance.account_id);
    if(!source||!isBankAccount(source))return bad('Rekening sumber tidak tersedia.',409);
    if(instance.type==='transfer'){const destination=await pickAccount(db,h,instance.to_account_id);if(!destination||!isBankAccount(destination))return bad('Rekening tujuan tidak tersedia.',409);}
    // ID tetap per jatuh tempo: retry setelah koneksi putus tidak mendebit dua kali.
    const ts=now(),trId=`recurring-${instance.id}`;
    const recorded=await one(db,'SELECT id FROM transactions WHERE id=? AND household_id=?',[trId,h]);
    if(!recorded){
     const cols='id,household_id,type,amount,title,category,person,member_id,account_id,to_account_id,occurred_on,note,created_by,created_at,updated_at';
     const args=[trId,h,instance.type,instance.amount,instance.title,instance.type==='transfer'?'Transfer':instance.category,instance.person,instance.member_id,instance.account_id,instance.to_account_id,occurred,instance.note,user.id,ts,ts];
     const result=await db.exec(`INSERT OR IGNORE INTO transactions (${cols}) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?
      FROM accounts a WHERE a.id=? AND a.household_id=? AND a.archived=0
      AND EXISTS (SELECT 1 FROM recurring_instances WHERE id=? AND household_id=? AND status='pending')
      AND (?='income' OR (${currentBalance})>=?)`,[...args,instance.account_id,h,instance.id,h,instance.type,instance.amount]);
     if(!result.affected&&!(await one(db,'SELECT id FROM transactions WHERE id=? AND household_id=?',[trId,h])))return bad('Saldo tidak mencukupi, rekening diarsipkan, atau status tagihan sudah berubah.',409);
    }
    await db.exec("UPDATE recurring_instances SET status='paid',transaction_id=?,paid_at=? WHERE id=? AND household_id=? AND status IN ('pending','paid')",[trId,ts,instanceId,h]);
    return json({ok:true,transactionId:trId});
   }
   if(path.startsWith('/api/recurring/instances/')&&path.endsWith('/skip')&&method==='POST'){
    await financeReady('recurring');
    const instanceId=path.slice('/api/recurring/instances/'.length,-'/skip'.length),result=await db.exec("UPDATE recurring_instances SET status='skipped' WHERE id=? AND household_id=? AND status='pending' AND NOT EXISTS (SELECT 1 FROM transactions WHERE id=? AND household_id=?)",[instanceId,h,`recurring-${instanceId}`,h]);
    return result.affected?json({ok:true}):bad('Tagihan tidak ditemukan atau statusnya sudah berubah.',409);
   }
   if(path.startsWith('/api/recurring/')&&method==='DELETE'){
    await financeReady('recurring');
    const rid=path.slice('/api/recurring/'.length),rule=await one(db,'SELECT id FROM recurring_rules WHERE id=? AND household_id=?',[rid,h]);if(!rule)return bad('Transaksi berulang tidak ditemukan.',404);
    await db.exec('UPDATE recurring_rules SET active=0,updated_at=? WHERE id=? AND household_id=?',[now(),rid,h]);
    return json({ok:true});
   }
   if(path==='/api/goals'&&method==='GET'){
    await financeReady('goals');
    return json({goals:await all(db,'SELECT id,name,target_amount,current_amount,target_date,icon,created_at FROM goals WHERE household_id=? ORDER BY created_at DESC',[h])});
   }
   if(path==='/api/goals'&&method==='POST'){
    await financeReady('goals');
    const d=await body(request),name=str(d.name,80),target=Number(d.targetAmount),current=Number(d.currentAmount||0),targetDate=str(d.targetDate,10),iconValue=str(d.icon,8)||'🎯';
    if(!name||!money(target)||!nonNegativeMoney(current)||current>target||(targetDate&&!date(targetDate)))return bad('Nama, target, progres, dan tanggal tujuan harus valid.');
    const goal={id:id(),household_id:h,name,target_amount:target,current_amount:current,target_date:targetDate,icon:iconValue,created_at:now()};
    await db.exec('INSERT INTO goals (id,household_id,name,target_amount,current_amount,target_date,icon,created_at) VALUES (?,?,?,?,?,?,?,?)',[goal.id,h,name,target,current,targetDate,iconValue,goal.created_at]);
    return json({goal},201);
   }
   if(path.startsWith('/api/goals/')&&method==='PATCH'){
    await financeReady('goals');
    const gid=path.slice('/api/goals/'.length),existing=await one(db,'SELECT * FROM goals WHERE id=? AND household_id=?',[gid,h]);
    if(!existing)return bad('Tujuan keuangan tidak ditemukan.',404);
    const d=await body(request),name=str(d.name??existing.name,80),target=Number(d.targetAmount??existing.target_amount),current=Number(d.currentAmount??existing.current_amount),targetDate=str(d.targetDate??existing.target_date,10),iconValue=str(d.icon??existing.icon,8)||'🎯';
    if(!name||!money(target)||!nonNegativeMoney(current)||current>target||(targetDate&&!date(targetDate)))return bad('Nama, target, progres, dan tanggal tujuan harus valid.');
    await db.exec('UPDATE goals SET name=?,target_amount=?,current_amount=?,target_date=?,icon=? WHERE id=? AND household_id=?',[name,target,current,targetDate,iconValue,gid,h]);
    return json({ok:true});
   }
   if(path.startsWith('/api/goals/')&&method==='DELETE'){
    await financeReady('goals');
    const gid=path.slice('/api/goals/'.length),result=await db.exec('DELETE FROM goals WHERE id=? AND household_id=?',[gid,h]);
    return result.affected?json({ok:true}):bad('Tujuan keuangan tidak ditemukan.',404);
   }
   if(path==='/api/accounts'&&method==='POST'){
    const d=await body(request),name=str(d.name,70),holder=str(d.holder,70),kind='Rekening bank',opening=Number(d.openingBalance);
    if(!name||!holder||!Number.isSafeInteger(opening)||opening<0||opening>1_000_000_000_000)return bad('Nama, pemilik, dan saldo awal harus valid.');
    const account={id:id(),household_id:h,name,holder,kind,opening_balance:opening};
    await db.exec('INSERT INTO accounts (id,household_id,name,holder,kind,opening_balance,created_at) VALUES (?,?,?,?,?,?,?)',[account.id,h,name,holder,kind,opening,now()]);return json({account},201);
   }
   if(path.startsWith('/api/accounts/')&&method==='PATCH'){
    const aid=path.slice('/api/accounts/'.length),account=await one(db,`SELECT * FROM (${balances}) WHERE id=?`,[h,aid]);
    if(!account||account.archived)return bad('Rekening tidak ditemukan.',404);
    const d=await body(request),name=str(d.name,70),holder=str(d.holder,70),kind='Rekening bank',desired=d.balance===undefined?Number(account.balance):Number(d.balance),adjustmentNote=str(d.adjustmentNote,240);
    if(!name||!holder||!Number.isSafeInteger(desired)||desired<0||desired>1_000_000_000_000)return bad('Isi nama, pemilik, dan saldo rekening yang valid.');
    const before=Number(account.balance),difference=desired-before,opening=Number(account.opening_balance)+difference;
    await db.exec('UPDATE accounts SET name=?,holder=?,kind=?,opening_balance=? WHERE id=? AND household_id=?',[name,holder,kind,opening,account.id,h]);
    if(difference!==0)await db.exec('INSERT INTO balance_adjustments (id,household_id,account_id,balance_before,balance_after,difference,note,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?)',[id(),h,account.id,before,desired,difference,adjustmentNote||'Koreksi saldo manual',user.id,now()]);
    return json({ok:true,balance:desired,adjusted:difference!==0});
   }
   if(path.startsWith('/api/accounts/')&&method==='DELETE'){
    const aid=path.slice('/api/accounts/'.length),account=await one(db,`SELECT * FROM (${balances}) WHERE id=?`,[h,aid]);
    if(!account)return bad('Rekening tidak ditemukan.',404);
    if(url.searchParams.get('permanent')==='1'){
     const linked=(await one(db,'SELECT COUNT(*) AS n FROM transactions WHERE household_id=? AND (account_id=? OR to_account_id=?)',[h,aid,aid]))?.n||0;
     await db.exec('UPDATE shortcut_tokens SET account_id=NULL WHERE account_id=?',[aid]);
     await db.exec('DELETE FROM transactions WHERE household_id=? AND (account_id=? OR to_account_id=?)',[h,aid,aid]);
     const result=await db.exec('DELETE FROM accounts WHERE id=? AND household_id=?',[aid,h]);
     return result.affected?json({ok:true,permanent:true,deletedTransactions:linked}):bad('Rekening tidak ditemukan.',404);
    }
    if(account.archived)return bad('Rekening sudah diarsipkan.',400);
    if(account.balance!==0)return bad('Rekening hanya bisa diarsipkan saat saldo nol.');
    await db.exec('UPDATE accounts SET archived=1 WHERE id=? AND household_id=?',[aid,h]);return json({ok:true});
   }
   if(path==='/api/transactions'&&method==='POST'){
    const d=await body(request),type=d.type,amount=Number(d.amount),title=str(d.title,90),category=str(d.category,50),owner=await resolveOwner(db,h,d.memberId||d.person,user),accountId=str(d.accountId,80),toId=str(d.toAccountId,80),occurred=date(d.date)?d.date:'';
    if(!['income','expense','transfer'].includes(type)||!money(amount)||!title||!occurred||!owner)return bad('Jenis, nominal, keterangan, tanggal, dan pemilik harus valid.');
    const sourceAccount=await pickAccount(db,h,accountId);
    if(!sourceAccount||!isBankAccount(sourceAccount))return bad('Rekening asal harus berupa rekening bank aktif.',404);
    if(type==='transfer'){const destinationAccount=await pickAccount(db,h,toId);if(accountId===toId||!destinationAccount||!isBankAccount(destinationAccount))return bad('Pilih rekening bank tujuan lain yang masih aktif.');}
    const ts=now(),tr={id:id(),household_id:h,type,amount,title,category:type==='transfer'?'Transfer':category||'Lainnya',person:owner.person,member_id:owner.member_id,account_id:accountId,to_account_id:type==='transfer'?toId:null,occurred_on:occurred,note:str(d.note,500),created_by:user.id,created_at:ts,updated_at:ts};
    const params=[tr.id,h,type,amount,title,tr.category,tr.person,tr.member_id,accountId,tr.to_account_id,occurred,tr.note,user.id,ts,ts];
    const cols='id,household_id,type,amount,title,category,person,member_id,account_id,to_account_id,occurred_on,note,created_by,created_at,updated_at';
    if(type==='income')await db.exec(`INSERT INTO transactions (${cols}) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,params);
    else {
     const result=await db.exec(`INSERT INTO transactions (${cols}) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,? FROM accounts a WHERE a.id=? AND a.household_id=? AND a.archived=0 AND (${currentBalance})>=?`,[...params,accountId,h,amount]);
     if(result.affected!==1)return bad('Saldo rekening asal tidak mencukupi.');
    }
    return json({transaction:tr},201);
   }
   if(path.startsWith('/api/transactions/')&&method==='PATCH'){
    const tid=path.slice('/api/transactions/'.length),existing=await one(db,'SELECT * FROM transactions WHERE id=? AND household_id=?',[tid,h]);
    if(!existing)return bad('Transaksi tidak ditemukan.',404);
    const d=await body(request),type=d.type,amount=Number(d.amount),title=str(d.title,90),category=str(d.category,50),owner=await resolveOwner(db,h,d.memberId||d.person,user),accountId=str(d.accountId,80),toId=str(d.toAccountId,80),occurred=date(d.date)?d.date:'';
    if(!['income','expense','transfer'].includes(type)||!money(amount)||!title||!occurred||!owner)return bad('Jenis, nominal, keterangan, tanggal, dan pemilik harus valid.');
    const source=await accountBalanceExcluding(db,h,accountId,tid);
    if(!source||source.archived||!isBankAccount(source))return bad('Rekening asal harus berupa rekening bank aktif.',404);
    if(type==='transfer'){const destination=await pickAccount(db,h,toId);if(accountId===toId||!destination||!isBankAccount(destination))return bad('Pilih rekening bank tujuan lain yang masih aktif.');}
    if(type!=='income'&&Number(source.balance)<amount)return bad('Saldo rekening asal tidak mencukupi setelah transaksi lama dibatalkan.');
    const ts=now();
    await db.exec('UPDATE transactions SET type=?,amount=?,title=?,category=?,person=?,member_id=?,account_id=?,to_account_id=?,occurred_on=?,note=?,updated_at=? WHERE id=? AND household_id=?',[type,amount,title,type==='transfer'?'Transfer':category||'Lainnya',owner.person,owner.member_id,accountId,type==='transfer'?toId:null,occurred,str(d.note,500),ts,tid,h]);
    const transaction=await one(db,'SELECT * FROM transactions WHERE id=? AND household_id=?',[tid,h]);
    return json({transaction});
   }
   if(path.startsWith('/api/transactions/')&&method==='DELETE'){
    const result=await db.exec('DELETE FROM transactions WHERE id=? AND household_id=?',[path.slice('/api/transactions/'.length),h]);
    return result.affected?json({ok:true}):bad('Transaksi tidak ditemukan.',404);
   }
   if(path==='/api/invites'||path.startsWith('/api/members/')){
    if(user.role!=='owner')return bad('Hanya pemilik ruang yang dapat mengatur anggota.',403);
    if(path==='/api/invites'&&method==='POST')return json(await createInvite(db,h),201);
    if(path==='/api/invites'&&method==='DELETE'){await revokeInvites(db,h);return json({ok:true});}
    if(method==='DELETE'&&path.startsWith('/api/members/'))return await removeMember(db,h,path.slice('/api/members/'.length))?json({ok:true}):bad('Anggota tidak ditemukan.',404);
   }
   if(path==='/api/members'&&method==='POST'){
    if(user.role!=='owner')return bad('Hanya pemilik ruang yang dapat menambah anggota.',403);
    const d=await body(request),name=str(d.name,70),email=str(d.email,160).toLowerCase(),password=d.password;
    if(!name||!/^\S+@\S+\.\S+$/.test(email)||typeof password!=='string'||password.length<12)return bad('Isi nama, email valid, dan kata sandi minimal 12 karakter.');
    if(await one(db,'SELECT id FROM users WHERE email=?',[email]))return bad('Email sudah digunakan.',409);
    const pw=await hashPassword(password);
    await db.exec('INSERT INTO users (id,household_id,name,email,role,salt,password_hash,created_at) VALUES (?,?,?,?,?,?,?,?)',[id(),h,name,email,'member',pw.salt,pw.hash,now()]);return json({ok:true},201);
   }
   return bad('Alamat API tidak ditemukan.',404);
  } catch(e){ const rid=crypto.randomUUID().slice(0,8); console.error(`API error [${rid}]`,e); return bad(e.message==='Format permintaan tidak valid.'?e.message:`Permintaan gagal diproses. Kode: ${rid}`,e.message==='Format permintaan tidak valid.'?400:500);}
 };
}
