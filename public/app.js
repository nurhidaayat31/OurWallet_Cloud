const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rupiah = (v) => new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(Number(v)||0);
const compactRupiah = (v) => {
  const n = Number(v)||0;
  if(n>=1_000_000_000) return `Rp${(n/1_000_000_000).toFixed(n>=10_000_000_000?0:1).replace('.',',')}M`;
  if(n>=1_000_000) return `Rp${(n/1_000_000).toFixed(n>=10_000_000?0:1).replace('.',',')}jt`;
  if(n>=1_000) return `Rp${Math.round(n/1_000)}rb`;
  return rupiah(n);
};
const monthName = (d) => new Date(`${d}-01T12:00:00`).toLocaleDateString('id-ID',{month:'long',year:'numeric'});
const today = () => new Date().toLocaleDateString('en-CA');
const currentMonth = () => today().slice(0,7);
const dateLabel = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('id-ID',{day:'numeric',month:'short',year:'numeric'});
const clamp = (n,min,max) => Math.min(max,Math.max(min,n));
const initialTheme = (() => {
  try{
    const saved = localStorage.getItem('ourwallet-theme');
    if(saved==='light' || saved==='dark') return saved;
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }catch{
    return 'light';
  }
})();
const initialFontSize = (() => {
  try{
    const saved = localStorage.getItem('ourwallet-font-size');
    if(['normal','plus5','large115'].includes(saved)) return saved;
    // Migrasi pilihan V2.12: default lama 112%/125% diturunkan ke 105%.
    if(saved==='xlarge' || saved==='large') return 'plus5';
  }catch{}
  // Tipografi kembali mendekati ukuran awal; default hanya dinaikkan 5%.
  return 'plus5';
})();

const state = {
  data:null,
  budget:null,
  budgetItems:[],
  monthLoading:false,
  budgetCopySource:'',
  goals:[],
  recurringRules:[],
  recurringInstances:[],
  featureFailureSignature:'',
  featureErrors:[],
  view:'Beranda',
  month:currentMonth(),
  search:'',
  txType:'',
  txAccount:'',
  txCategory:'',
  budgetScope:(()=>{try{return localStorage.getItem('ourwallet-budget-default-scope')||'__family__';}catch{return '__family__';}})(),
  calendarDate:today(),
  modal:null,
  setup:false,
  transactionSection:'ledger',emailImportError:'',emailIntegrations:[],emailReviewIntegrationIds:null,emailImports:[],emailRules:[],emailToken:null,emailLoaded:false,emailBefore:null,emailHasMore:false,emailStatusFilter:'',emailCounts:{},
  shortcutToken:null,
  shortcutTokens:[],
  theme:initialTheme,
  fontSize:initialFontSize,
  balanceVisible:false
};

const desktopNav = [
  ['Beranda','⌂','Beranda'],
  ['Transaksi','⇄','Transaksi'],
  ['Rekening','▣','Rekening'],
  ['Budget','◔','Budget'],
  ['Kalender','▦','Kalender'],
  ['Goals','◎','Goals'],
  ['Laporan','▥','Laporan'],
  ['Pengaturan','⚙','Pengaturan']
];
const mobileNav = [
  ['Beranda','⌂','Beranda'],
  ['Rekening','▣','Rekening'],
  ['ADD','＋',''],
  ['Transaksi','⇄','Transaksi'],
  ['Pengaturan','○','Profil']
];
const EXPENSE_CATEGORIES=['Top Up E-Wallet','Tarik Tunai','Skincare','Makeup & Kosmetik','Skincare & Kosmetik','Perawatan Tubuh & Parfum','Barber & Salon','Makanan & Minuman','Groceries','BBM','Transportasi Online','Parkir & Tol','Servis Kendaraan','Transportasi Publik','Internet & Pulsa','Tagihan Rumah','Kesehatan','Anak & Bayi','Pendidikan','Perlengkapan Rumah','Perbaikan Rumah','Sewa & Hunian','Fashion','Elektronik','Langganan Digital','Hiburan','Travel','Hobi & Olahraga','Donasi & Sosial','Pajak & Administrasi','Biaya Bank','Cicilan & Utang','ATK','Upah & Jasa','Dana Darurat','Tabungan & Investasi','Hewan Peliharaan','Belanja Lainnya','Lainnya'];
const WEB_INCOME_CATEGORIES=['Gaji','Bonus & Tunjangan','Usaha & Freelance','Refund & Cashback','Hadiah & Pemberian','Bunga & Imbal Hasil','Pemasukan Lainnya'];
const FAMILY_BUDGET_PERSON='__family__';
const NEEDS = new Set(['Groceries','Makanan & Minuman','BBM','Transportasi Online','Parkir & Tol','Servis Kendaraan','Transportasi Publik','Internet & Pulsa','Tagihan Rumah','Kesehatan','Anak & Bayi','Pendidikan','Perlengkapan Rumah','Perbaikan Rumah','Sewa & Hunian','ATK','Upah & Jasa','Pajak & Administrasi','Biaya Bank','Cicilan & Utang','Hewan Peliharaan']);
const WANTS = new Set(['Top Up E-Wallet','Tarik Tunai','Skincare','Makeup & Kosmetik','Skincare & Kosmetik','Perawatan Tubuh & Parfum','Barber & Salon','Fashion','Elektronik','Langganan Digital','Hiburan','Travel','Hobi & Olahraga','Donasi & Sosial','Belanja Lainnya','Lainnya']);
const categoryIcon = (name) => ({'Top Up E-Wallet':'📲','Tarik Tunai':'🏧',Skincare:'🧴','Makeup & Kosmetik':'💄','Skincare & Kosmetik':'🧴','Perawatan Tubuh & Parfum':'🧼','Barber & Salon':'✂️','Makanan & Minuman':'🍜',Groceries:'🛒',BBM:'⛽','Transportasi Online':'🚕','Parkir & Tol':'🅿️','Servis Kendaraan':'🔧','Transportasi Publik':'🚌','Internet & Pulsa':'📶','Tagihan Rumah':'🧾',Kesehatan:'💊','Anak & Bayi':'👶',Pendidikan:'🎓','Perlengkapan Rumah':'🏠','Perbaikan Rumah':'🛠️','Sewa & Hunian':'🏡',Gaji:'💼','Bonus & Tunjangan':'🎁','Usaha & Freelance':'📈','Refund & Cashback':'↩️','Hadiah & Pemberian':'🎁','Bunga & Imbal Hasil':'📊','Pemasukan Lainnya':'↙','Dana Darurat':'🛟','Tabungan & Investasi':'🏦',Hiburan:'🎬','Langganan Digital':'▶️',Fashion:'👕',Elektronik:'💻',Travel:'✈️','Hobi & Olahraga':'🏃','Donasi & Sosial':'🤝','Pajak & Administrasi':'📄','Biaya Bank':'🏧','Cicilan & Utang':'💳',ATK:'✏️','Upah & Jasa':'🧰','Hewan Peliharaan':'🐾','Belanja Lainnya':'🛍️',Lainnya:'•'}[name] || '•');
const icon = (kind) => ({income:'↙',expense:'↗',transfer:'⇄'}[kind]||'•');
function categoryOptions(type,selected=''){
  const items=type==='income'?WEB_INCOME_CATEGORIES:EXPENSE_CATEGORIES;
  const fallback=type==='income'?'Pemasukan Lainnya':'Lainnya';
  const chosen=selected||fallback;
  return items.map(c=>`<option value="${esc(c)}" ${chosen===c?'selected':''}>${esc(c)}</option>`).join('');
}
let toastTimer;

function toast(message){
  const t=$('#toast');
  if(!t)return;
  t.textContent=message;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>t.classList.remove('show'),3400);
}

function applyTheme(){
  document.documentElement.setAttribute('data-theme', state.theme);
  try{ localStorage.setItem('ourwallet-theme', state.theme); }catch{}
}
function toggleTheme(){
  state.theme = state.theme === 'dark' ? 'light' : 'dark';
  applyTheme();
  if(state.data) render(); else renderLogin();
}
function themeToggle(label=true){
  return `<button class="theme-toggle" id="theme-toggle" type="button" aria-label="Ganti tema"><span class="theme-toggle-icon">${state.theme==='dark'?'☀':'☾'}</span>${label?`<span class="theme-toggle-text">${state.theme==='dark'?'Terang':'Gelap'}</span>`:''}</button>`;
}
function applyFontSize(){
  document.documentElement.setAttribute('data-font-size',state.fontSize);
  try{localStorage.setItem('ourwallet-font-size',state.fontSize);}catch{}
}
function setFontSize(value){
  if(!['normal','plus5','large115'].includes(value)||value===state.fontSize)return;
  state.fontSize=value;
  applyFontSize();
  $$('button[data-font-size-option]').forEach(button=>{
    const selected=button.dataset.fontSizeOption===value;
    button.classList.toggle('active',selected);
    button.setAttribute('aria-pressed',String(selected));
  });
}

const debugEnabled=(()=>{
  try{return new URLSearchParams(location.search).get('debug')==='1';}catch{return false;}
})();
const debugControls=new Set(['email-mask','email-account','email-mode','email-status-filter','search','tx-type','tx-account','tx-category','month','budget-default-scope','shortcut-default-account']);
const debugApiPaths=new Set(['/api/state','/api/status','/api/health','/api/login','/api/setup','/api/email/integrations','/api/email/imports','/api/budget','/api/budget-items','/api/goals','/api/recurring','/api/shortcut/tokens']);
function recordDebug(event){
  if(!debugEnabled)return;
  try{
    const key='ourwallet-debug-events';
    const entries=JSON.parse(sessionStorage.getItem(key)||'[]');
    entries.push({...event,at:Date.now()});
    sessionStorage.setItem(key,JSON.stringify(entries.slice(-40)));
  }catch{}
}
if(debugEnabled){
  for(const [type,action] of Object.entries({focusin:'fokus',focusout:'keluar fokus',pointerdown:'klik',input:'ketik',change:'ubah pilihan'})){
    document.addEventListener(type,event=>{
      const control=event.target.id;
      if(!debugControls.has(control))return;
      recordDebug({kind:'ui',view:state.view,action,control});
    },true);
  }
}

async function request(path,method='GET',body){
  const signal=method==='GET'?AbortSignal.timeout(20000):undefined;
  const debugPath=debugEnabled?'/api'+path.split('?')[0]:'';
  const started=debugEnabled?Date.now():0;
  let status=0,code='';
  try{
    const response=await fetch('/api'+path,{method,signal,credentials:'same-origin',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined});
    status=response.status;
    let value;
    try{value=await response.json();}catch(error){
      if(signal?.aborted)throw error;
      throw Error('Server tidak mengirim respons yang dapat dibaca.');
    }
    if(!response.ok){
      if(debugEnabled&&typeof value?.error==='string')code=value.error.match(/\bKode:\s*([a-f0-9]{8})\b/i)?.[1]||'';
      throw Object.assign(new Error(value?.error||'Permintaan gagal (HTTP '+status+').'),{status});
    }
    return value;
  }catch(error){
    if(signal?.aborted)throw Error('Server belum merespons dalam 20 detik. Silakan coba lagi.');
    throw error;
  }finally{
    if(debugApiPaths.has(debugPath))recordDebug({kind:'api',path:debugPath,status,ms:Date.now()-started,code});
  }
}

let categorySuggestTimer;
async function suggestTransactionCategory(){
  const form=$('#modal-form'),title=$('#transaction-title'),select=$('#transaction-category'),hint=$('#category-suggestion');
  if(!form||!title||!select||!form.elements.type||form.elements.type.value==='transfer')return;
  const text=title.value.trim();
  if(text.length<2){if(hint)hint.textContent='Kategori akan dikenali otomatis dari keterangan.';return;}
  try{
    const type=form.elements.type.value;
    const result=await request('/categorize','POST',{text,type});
    if(!select.isConnected||title.value.trim()!==text||form.elements.type.value!==type||select.dataset.manual==='1')return;
    select.value=result.category;
    if(hint)hint.innerHTML=`Terdeteksi: <b>${esc(result.category)}</b>${result.confidence==='low'?' · Anda bisa mengubahnya':''}`;
  }catch{if(hint)hint.textContent='Kategori dapat dipilih manual.';}
}
function bindSmartCategory(){
  const title=$('#transaction-title'),select=$('#transaction-category');
  if(!title||!select)return;
  select.onchange=()=>{select.dataset.manual='1';const hint=$('#category-suggestion');if(hint)hint.innerHTML=`Kategori manual: <b>${esc(select.value)}</b>`;};
  title.oninput=()=>{select.dataset.manual='0';clearTimeout(categorySuggestTimer);categorySuggestTimer=setTimeout(suggestTransactionCategory,300);};
  if(title.value.trim())suggestTransactionCategory();
}

async function loadBudget(month=state.month){
  const result=await request(`/budget?month=${encodeURIComponent(month)}`);
  if(state.month===month)state.budget=result.budget;
}
async function loadBudgetItems(month=state.month){
  const result=await request(`/budget-items?month=${encodeURIComponent(month)}`);
  if(state.month===month)state.budgetItems=result.items||[];
}
async function loadGoals(){
  const result=await request('/goals');
  state.goals=result.goals||[];
}
async function loadRecurring(){
  const result=await request(`/recurring?date=${encodeURIComponent(today())}`);
  state.recurringRules=result.rules||[];
  state.recurringInstances=result.instances||[];
}
let dataGeneration=0,refreshPromise=null;
function normalizeFeatureError(message){
 return String(message||'Permintaan gagal.').replace(/Kode:\s*[\w-]+/gi,'Kode: [referensi]').replace(/\s+/g,' ').trim();
}
function applyFeatureResults(names,results,notifyFeatureErrors=true){
 const fields={Budget:'budget','Item budget':'budgetItems',Goals:'goals','Tagihan berulang':'recurringRules'};
 const keys={Budget:'budget','Item budget':'items',Goals:'goals','Tagihan berulang':'rules'};
 const failed=[];
 results.forEach((result,i)=>{
  const name=names[i];
  if(result.status==='fulfilled'){
   state[fields[name]]=result.value[keys[name]]||(name==='Budget'?null:[]);
   if(name==='Tagihan berulang')state.recurringInstances=result.value.instances||[];
  }else{
   // Jangan menampilkan data lama seolah-olah hasil pemuatan terbaru berhasil.
   state[fields[name]]=name==='Budget'?null:[];
   if(name==='Tagihan berulang')state.recurringInstances=[];
   failed.push({name,message:result.reason?.message||String(result.reason)});
  }
 });
 state.featureErrors=[...state.featureErrors.filter(x=>!names.includes(x.name)),...failed];
 const signature=state.featureErrors.map(x=>`${x.name}:${normalizeFeatureError(x.message)}`).sort().join('|');
 if(notifyFeatureErrors&&signature&&signature!==state.featureFailureSignature)
  toast(`${state.featureErrors.map(x=>x.name).join(', ')} belum dapat dimuat. Lihat keterangan di halaman ini.`);
 state.featureFailureSignature=signature;
}
function featureWarningBanner(){
 if(!state.featureErrors.length)return '';
 return `<section class="feature-warning-banner" role="status"><div><b>${state.featureErrors.map(x=>esc(x.name)).join(', ')} belum dapat dimuat</b><p>Data fitur tersebut belum tersedia. Catatan transaksi dan rekening tetap bisa digunakan.</p><details><summary>Detail kendala</summary>${state.featureErrors.map(x=>`<p><b>${esc(x.name)}:</b> ${esc(x.message)}</p>`).join('')}</details></div><button type="button" class="btn btn-soft" id="retry-features">Coba lagi</button></section>`;
}
// Native select/month popups may hand focus to browser UI (or BODY on iOS).
// Remember the trigger so a background refresh cannot replace an open picker.
let activeNativePicker=null;
let activeNativePickerAt=0;
const isNativePicker=el=>el?.tagName==='SELECT'||(el?.tagName==='INPUT'&&['date','month','time','week','datetime-local'].includes(el.type));
function trackNativePicker(event){
  const target=event.target;
  if(isNativePicker(target)){
    activeNativePicker=target;
    activeNativePickerAt=Date.now();
  }else if(event.type==='pointerdown'||event.type==='touchstart'||(event.type==='focusin'&&target?.tagName!=='BODY')){
    activeNativePicker=null;
  }
}
function hasActiveControl(){
  return document.activeElement?.isContentEditable||['INPUT','SELECT','TEXTAREA'].includes(document.activeElement?.tagName)||
    !!(activeNativePicker?.isConnected&&Date.now()-activeNativePickerAt<120000);
}
document.addEventListener('pointerdown',trackNativePicker,true);
document.addEventListener('touchstart',trackNativePicker,{capture:true,passive:true});
document.addEventListener('focusin',trackNativePicker,true);
document.addEventListener('change',e=>{if(e.target===activeNativePicker)activeNativePicker=null;},true);
function renderAfterRefresh(){
 if(state.view==='Pengaturan')return;
 if(state.view==='Transaksi'){
  if(!state.modal&&!hasActiveControl())refreshTransactionContent();
  return;
 }
 if(!state.modal&&!hasActiveControl())render();
}
async function refresh({notifyFeatureErrors=true,enterApp=false}={}){
 if(!notifyFeatureErrors&&hasActiveControl())return;
 if(state.monthLoading)return;
 if(refreshPromise)return refreshPromise;
 const generation=++dataGeneration,month=state.month;
 refreshPromise=(async()=>{
  const data=await request(`/state?month=${encodeURIComponent(month)}`);
  if(generation!==dataGeneration||state.month!==month)return;
  state.data=data;
  if(enterApp)render();else renderAfterRefresh();
  const results=await Promise.allSettled([
   request(`/budget?month=${encodeURIComponent(month)}`),request(`/budget-items?month=${encodeURIComponent(month)}`),
   request('/goals'),request(`/recurring?date=${encodeURIComponent(today())}`)
  ]);
  if(generation!==dataGeneration||state.month!==month)return;
  applyFeatureResults(['Budget','Item budget','Goals','Tagihan berulang'],results,notifyFeatureErrors);
  renderAfterRefresh();
 })();
 try{return await refreshPromise;}finally{refreshPromise=null;}
}

async function boot(){
  try{
    applyTheme();
    applyFontSize();
    try{await refresh({enterApp:true});}
    catch(error){
      if(error.status!==401)throw error;
      const status=await request('/status');
      if(typeof status?.setup!=='boolean')throw Error('Status akun belum dapat dibaca.');
      state.setup=status.setup;
      state.auth=status.google?status:null;
      renderLogin();
    }
  }catch(error){
    state.data=null;
    $('#app').innerHTML=`<div class="login-box" style="min-height:100vh"><div class="login-form"><h2>Belum bisa terhubung</h2><p role="alert">${esc(error.message)}</p><button id="retry-startup" type="button" class="btn btn-primary">Coba lagi</button><p><a href="/diagnostik.html">Buka Diagnostik</a></p></div></div>`;
    $('#retry-startup').onclick=()=>location.reload();
  }
}

function brand(){return `<div class="brand"><img src="/logo.svg" alt="Logo ourWallet"><span class="brand-name">our<span>Wallet</span></span></div>`;}
function renderGoogleLogin(){
  const {pending,configured,signupOpen}=state.auth;
  const mode=state.authMode==='signup'?'signup':'signin';
  const failed=typeof location.search==='string'&&location.search.includes('gagal=');
  const field=(label,name,attrs='')=>`<div class="field-group"><label>${label}</label><input name="${name}" ${attrs}></div>`;
  const authTabs=`<div class="auth-tabs" role="tablist"><button type="button" class="auth-tab ${mode==='signin'?'active':''}" data-auth-mode="signin" role="tab" aria-selected="${mode==='signin'}">Sign In</button><button type="button" class="auth-tab ${mode==='signup'?'active':''}" data-auth-mode="signup" role="tab" aria-selected="${mode==='signup'}">Sign Up</button></div>`;
  const startView=mode==='signin'
   ?`${authTabs}<h2>Masuk ke ourWallet</h2><p>Gunakan akun Google Anda yang sudah terdaftar untuk membuka catatan keuangan keluarga.</p>${failed?'<p class="form-error">Login Google gagal. Coba lagi.</p>':''}<a class="btn btn-primary" href="/api/auth/google/start">Sign In dengan Google</a><p class="auth-switch">Belum punya akun? <button type="button" class="auth-link" data-auth-mode="signup">Sign Up di sini</button></p>`
   :`${authTabs}<h2>Daftar ke ourWallet</h2><p>Buat ruang keluarga baru atau bergabung dengan kode undangan memakai akun Google Anda.</p>${failed?'<p class="form-error">Pendaftaran Google gagal. Coba lagi.</p>':''}<a class="btn btn-primary" href="/api/auth/google/start">Sign Up dengan Google</a><p class="auth-switch">Sudah punya akun? <button type="button" class="auth-link" data-auth-mode="signin">Sign In di sini</button></p>`;
  const content=!configured?'<h2>Login belum siap</h2><p>Pengelola perlu mengisi GOOGLE_CLIENT_ID dan GOOGLE_CLIENT_SECRET.</p>'
   :!pending?startView
   :`<h2>Satu langkah lagi</h2><p>${esc(pending.email)}</p>${field('Nama Anda','name',`required maxlength="70" value="${esc(pending.name)}"`)}${field('Kode undangan keluarga','inviteCode','autocomplete="off" placeholder="Isi jika diundang"')}<p>Belum punya undangan? Buat keluarga baru:</p>${field('Nama keluarga','householdName','placeholder="Keluarga kita"')}${signupOpen?'':field('Kode pendaftaran','signupCode','autocomplete="off" placeholder="Opsional jika tidak diatur pengelola"')}<p class="form-error" id="login-error"></p><button class="btn btn-primary" type="submit">Lanjutkan →</button><p><a href="/api/auth/google/start">Ganti akun Google</a></p>`;
  $('#app').innerHTML=`<div class="login-screen"><div class="login-art">${brand()}<div><h1>Lebih rapi saat dikelola bersama.</h1><p>Setiap keluarga punya catatannya sendiri.</p></div></div><div class="login-box"><div class="login-tools">${themeToggle(true)}</div><form class="login-form" id="login-form"><div class="login-mobile-brand">${brand()}</div>${content}</form></div></div>`;
  const themeBtn=$('#theme-toggle');if(themeBtn)themeBtn.onclick=toggleTheme;
  $$('[data-auth-mode]').forEach(el=>el.onclick=()=>{state.authMode=el.dataset.authMode;renderGoogleLogin();});
  const form=$('#login-form');
  if(form)form.onsubmit=async e=>{
    e.preventDefault();
    if(!pending)return;
    const button=form.querySelector('button[type="submit"]');if(button)button.disabled=true;$('#login-error').textContent='';
    try{await request('/register','POST',Object.fromEntries(new FormData(form)));state.auth.pending=null;await refresh({enterApp:true});}
    catch(err){$('#login-error').textContent=err.message;}
    finally{if(button)button.disabled=false;}
  };
}
function renderLogin(){
  if(state.auth){renderGoogleLogin();return;}
  const setup=state.setup;
  $('#app').innerHTML=`<div class="login-screen"><div class="login-art">${brand()}<div><div class="eyebrow" style="color:#d9bf90">Ruang keuangan bersama</div><h1>Lebih rapi saat dikelola berdua.</h1><p>Catat pemasukan, pengeluaran, budget, tujuan, dan perpindahan saldo seluruh rekening keluarga dalam satu tempat.</p></div><div style="font-size:12px;color:#a5c6b7">OURWALLET · KEUANGAN KELUARGA</div></div><div class="login-box"><div class="login-tools">${themeToggle(true)}</div><form class="login-form" id="login-form"><div class="eyebrow">${setup?'MULAI DARI SINI':'SELAMAT DATANG KEMBALI'}</div><h2>${setup?'Buat ruang keluarga':'Masuk ke ourWallet'}</h2><p>${setup?'Siapkan akun pertama untuk keluarga Anda.':'Catatan keuangan Anda menunggu di sini.'}</p>${setup?`<div class="field-group"><label>Nama ruang keluarga</label><input name="householdName" required placeholder="Keluarga kita"></div><div class="field-group"><label>Nama Anda</label><input name="name" required placeholder="Nama lengkap"></div>`:''}<div class="field-group"><label>Email</label><input name="email" type="email" required autocomplete="email" placeholder="nama@email.com"></div><div class="field-group"><label>Kata sandi</label><input name="password" type="password" required minlength="${setup?12:1}" autocomplete="${setup?'new-password':'current-password'}" placeholder="${setup?'Minimal 12 karakter':'Masukkan kata sandi'}"></div>${setup?`<div class="field-group"><label>Kode penyiapan</label><input name="secret" type="password" required placeholder="SETUP_SECRET dari pengelola server"></div>`:''}<p class="form-error" id="login-error"></p><p><a href="/diagnostik.html">Diagnostik</a></p><button class="btn btn-primary" type="submit">${setup?'Buat ruang dan masuk':'Masuk'} →</button></form></div></div>`;
  const themeBtn=$('#theme-toggle');if(themeBtn)themeBtn.onclick=toggleTheme;
  $('#login-form').onsubmit=async e=>{
    e.preventDefault();
    const form=e.currentTarget,btn=form.querySelector('button');btn.disabled=true;$('#login-error').textContent='';
    try{await request(setup?'/setup':'/login','POST',Object.fromEntries(new FormData(form)));state.setup=false;await refresh({enterApp:true});}
    catch(err){$('#login-error').textContent=err.message;}
    finally{btn.disabled=false;}
  };
}

function render(){
  recordDebug({kind:'ui',view:state.view,action:'halaman digambar ulang',control:debugControls.has(document.activeElement?.id)?document.activeElement.id:undefined});
  const d=state.data;
  $('#app').innerHTML=`<div class="app-shell">
    <aside class="sidebar">
      ${brand()}
      <div><div class="sidebar-label">MENU UTAMA</div><div class="nav">${desktopNav.map(([name,symbol,label])=>`<button data-view="${name}" class="${state.view===name?'active':''}"><span class="nav-symbol">${symbol}</span>${label}</button>`).join('')}</div></div>
      <div class="sidebar-bottom"><div class="family-note"><span class="icon">♡</span><b>Lebih dekat ke tujuan bersama.</b><p>Budget, rekening, transaksi, dan goals keluarga tersimpan dalam satu ruang.</p></div><div class="person"><span class="avatar">${esc(d.user.name[0].toUpperCase())}</span><div><b>${esc(d.user.name)}</b><small>${esc(d.household?.name)}</small></div></div></div>
    </aside>
    <div class="content">
      <div class="topbar"><div class="mobile-brand">${brand()}</div><div class="crumb">${esc(d.household?.name)} &nbsp; / &nbsp; <b>${viewLabel(state.view)}</b></div><div class="topbar-actions">${debugEnabled?'<a href="/diagnostik.html">Diagnostik</a>':''}${themeToggle(true)}<div class="date">${new Date().toLocaleDateString('id-ID',{weekday:'long',day:'numeric',month:'long',year:'numeric'})}</div></div></div>
      <main class="main"><div id="feature-warning-slot">${featureWarningBanner()}</div>${pages[state.view]()}</main>
    </div>
    <nav class="bottom-nav" aria-label="Navigasi utama">${mobileNav.map(([name,symbol,label])=>name==='ADD'?`<button class="fab-nav" data-quick-add aria-label="Tambah transaksi"><span>${symbol}</span></button>`:`<button data-view="${name}" class="${state.view===name?'active':''}"><span>${symbol}</span>${label}</button>`).join('')}</nav>
  </div>${state.modal?dialog():''}`;
  bindEvents();
  drawRows();
}

function viewLabel(view){return ({Rekening:'Rekening Bank',Kalender:'Kalender Pengeluaran'}[view]||view);}
function prepareModalForm(form){
  if(!form)return;

  // iOS/Safari: pastikan label benar-benar menargetkan control dan sentuhan pada
  // input tidak hilang karena berada di dalam overlay fixed/scrollable.
  let fieldIndex=0;
  form.querySelectorAll('.field-group').forEach(group=>{
    const control=group.querySelector('input:not([type="hidden"]), select, textarea');
    const label=group.querySelector('label');
    if(!control)return;
    if(!control.id)control.id=`ow-modal-field-${++fieldIndex}`;
    if(label&&!label.htmlFor)label.htmlFor=control.id;
  });

  const focusEditable=(event)=>{
    const field=event.target.closest?.('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), textarea');
    if(!field||field.disabled||field.readOnly)return;
    if(document.activeElement!==field){
      try{field.focus({preventScroll:true});}catch{field.focus();}
    }
  };

  // pointerdown tetap berada di dalam user gesture sehingga keyboard iPhone boleh terbuka.
  form.addEventListener('pointerdown',focusEditable,{passive:true});
  form.addEventListener('touchend',focusEditable,{passive:true});
}

function bindFeatureRetry(){
  const retry=$('#retry-features');
  if(retry)retry.onclick=async()=>{
    retry.disabled=true;
    try{await refresh({notifyFeatureErrors:false});}catch(e){toast(e.message);}finally{retry.disabled=false;}
  };
}
function bindEvents(){
  bindEmailEvents();
  bindFeatureRetry();
  $$('[data-view]').forEach(el=>el.onclick=async()=>{
    state.view=el.dataset.view;state.search='';state.modal=null;
    if(state.view==='Transaksi'){
      state.transactionSection=el.dataset.transactionSection||'ledger';
      if(state.transactionSection==='email'&&state.emailStatusFilter!=='review'){
        state.emailStatusFilter='review';
        state.emailLoaded=false;
        state.emailImports=[];
        state.emailBefore=null;
        state.emailHasMore=false;
      }
    }
    render();window.scrollTo({top:0,behavior:'instant'});
    if(state.view==='Pengaturan')await populateSettings();
    if(state.view==='Transaksi')await refreshEmailImports();
  });
  $$('[data-transaction-tab]').forEach(button=>button.onclick=async()=>{
    if(state.transactionSection===button.dataset.transactionTab)return;
    state.transactionSection=button.dataset.transactionTab;
    render();
    $("[data-transaction-tab][aria-pressed='true']")?.focus();
    if(state.transactionSection==='email')await refreshEmailImports();
  });
  $$('[data-modal]').forEach(el=>el.onclick=()=>{state.modal={type:el.dataset.modal,id:el.dataset.id};render();});
  $$('[data-quick-add]').forEach(el=>el.onclick=()=>{state.modal={type:'quick-add'};render();});
  $$('[data-scroll]').forEach(el=>el.onclick=()=>document.getElementById(el.dataset.scroll)?.scrollIntoView({behavior:'smooth',block:'start'}));
  $$('[data-calendar-date]').forEach(el=>el.onclick=()=>{state.calendarDate=el.dataset.calendarDate;if(el.dataset.calendarOpen==='1')state.view='Kalender';render();if(state.view==='Kalender')window.scrollTo({top:0,behavior:'instant'});});
  $$('[data-delete]').forEach(el=>el.onclick=()=>deleteTransaction(el.dataset.delete));
  $$('[data-edit-transaction]').forEach(el=>el.onclick=()=>{state.modal={type:'edit-transaction',id:el.dataset.editTransaction};render();});
  $$('[data-recurring-pay]').forEach(el=>el.onclick=()=>payRecurring(el.dataset.recurringPay));
  $$('[data-recurring-skip]').forEach(el=>el.onclick=()=>skipRecurring(el.dataset.recurringSkip));
  $$('[data-recurring-delete]').forEach(el=>el.onclick=()=>deleteRecurring(el.dataset.recurringDelete));
  $$('[data-delete-goal]').forEach(el=>el.onclick=()=>deleteGoal(el.dataset.deleteGoal));
  $$('[data-budget-template]').forEach(el=>el.onclick=()=>useBudgetTemplate(el.dataset.budgetTemplate));
  $$('[data-delete-budget-scope]').forEach(el=>el.onclick=()=>{state.modal={type:'delete-budget-scope',person:el.dataset.deleteBudgetScope,month:state.month};render();});
  $$('[data-budget-add]').forEach(el=>el.onclick=()=>{state.modal={type:'budget-item',group:el.dataset.budgetAdd,person:el.dataset.person};render();});
  $$('[data-budget-edit]').forEach(el=>el.onclick=()=>{state.modal={type:'edit-budget-item',id:el.dataset.budgetEdit};render();});
  $$('[data-budget-usage]').forEach(el=>el.onclick=()=>{state.modal={type:'budget-usage',id:el.dataset.budgetUsage};render();});
  $$('[data-budget-delete]').forEach(el=>el.onclick=()=>deleteBudgetItem(el.dataset.budgetDelete));
  $$('[data-archive]').forEach(el=>el.onclick=()=>archiveAccount(el.dataset.archive));
  $$('[data-delete-account]').forEach(el=>el.onclick=()=>deleteAccount(el.dataset.deleteAccount));
  $$('[data-copy-account-id]').forEach(el=>el.onclick=()=>copyAccount(el.dataset.copyAccountId));
  $$('[data-budget-scope]').forEach(el=>el.onclick=()=>{state.budgetScope=el.dataset.budgetScope;render();});
  const budgetDefault=$('#budget-default-scope');if(budgetDefault)budgetDefault.onchange=e=>{state.budgetScope=e.target.value;try{localStorage.setItem('ourwallet-budget-default-scope',state.budgetScope);}catch{}toast('Tampilan default Budget diperbarui.');render();};
  const month=$('#month');if(month)month.onchange=e=>changeMonth(e.target.value);
  $$('[data-month-offset]').forEach(el=>el.onclick=()=>changeMonth(shiftMonth(state.month,Number(el.dataset.monthOffset))));
  const monthNow=$('#month-now');if(monthNow)monthNow.onclick=()=>changeMonth(currentMonth());

  const search=$('#search');if(search)search.oninput=e=>{state.search=e.target.value;drawRows();};
  const txType=$('#tx-type');if(txType)txType.onchange=e=>{state.txType=e.target.value;drawRows();};
  const txAccount=$('#tx-account');if(txAccount)txAccount.onchange=e=>{state.txAccount=e.target.value;drawRows();};
  const txCategory=$('#tx-category');if(txCategory)txCategory.onchange=e=>{state.txCategory=e.target.value;drawRows();};
  const themeBtn=$('#theme-toggle');if(themeBtn)themeBtn.onclick=toggleTheme;
  const balanceToggle=$('[data-toggle-balance]');if(balanceToggle)balanceToggle.onclick=()=>{state.balanceVisible=!state.balanceVisible;render();};
  $$('button[data-font-size-option]').forEach(button=>button.onclick=()=>setFontSize(button.dataset.fontSizeOption));
  const logout=$('#logout');if(logout)logout.onclick=async()=>{await request('/logout','POST');dataGeneration++;state.data=null;state.budget=null;state.budgetItems=[];state.goals=[];state.recurringRules=[];state.recurringInstances=[];state.featureErrors=[];state.featureFailureSignature='';state.monthLoading=false;state.setup=false;state.shortcutToken=null;state.shortcutTokens=[];state.emailToken=null;state.gmailSetup=null;state.emailImports=[];state.emailIntegrations=[];state.emailReviewIntegrationIds=null;state.emailRules=[];state.emailLoaded=false;state.emailBefore=null;state.emailHasMore=false;state.emailCounts={};state.emailStatusFilter='';state.emailImportError='';state.transactionSection='ledger';emailLoadGeneration++;emailImportGeneration++;state.invite=null;state.authMode='signin';try{const status=await request('/status');state.setup=Boolean(status?.setup);state.auth=status?.google?{...status,pending:null}:null;}catch{location.reload();return;}renderLogin();};
  const makeInvite=$('#make-invite');if(makeInvite)makeInvite.onclick=async()=>{try{state.invite=await request('/invites','POST');render();}catch(err){toast(err.message);}};
  const revoke=$('#revoke-invites');if(revoke)revoke.onclick=async()=>{try{await request('/invites','DELETE');state.invite=null;render();toast('Semua kode undangan dibatalkan.');}catch(err){toast(err.message);}};
  $$('[data-remove-member]').forEach(el=>el.onclick=async()=>{if(!confirm('Keluarkan anggota ini? Ia tidak bisa lagi membuka catatan keluarga.'))return;try{await request('/members/'+el.dataset.removeMember,'DELETE');toast('Anggota dikeluarkan.');await refresh();}catch(err){toast(err.message);}});
  const makeShortcut=$('#make-shortcut-token');if(makeShortcut)makeShortcut.onclick=createShortcutToken;
  bindShortcutTokenEvents();
  const close=$('#close-modal');if(close)close.onclick=()=>{state.modal=null;render();};
  const cancel=$('#cancel-modal');if(cancel)cancel.onclick=()=>{state.modal=null;render();};
  const overlay=$('.overlay');
  if(overlay){
    overlay.onclick=e=>{if(e.target===overlay){state.modal=null;render();}};
    const panel=overlay.querySelector('.dialog,.action-sheet');
    if(panel)panel.onclick=e=>e.stopPropagation();
  }
  const form=$('#modal-form');
  if(form){
    form.onsubmit=submitModal;
    prepareModalForm(form);
    // Pasang handler form setelah elemen benar-benar berada di DOM. Hindari timer yang dapat
    // mengganti/fokus ulang field ketika keyboard mobile baru terbuka.
    const transactionType=$('#transaction-type');
    if(transactionType){
      transactionType.onchange=()=>{updateTransactionFields();const category=$('#transaction-category');if(category&&state.modal?.type!=='edit-transaction')category.dataset.manual='0';suggestTransactionCategory();};
      updateTransactionFields();
      bindSmartCategory();
    }
  }
  $$('[name="templateMode"]').forEach(radio=>radio.onchange=()=>{
    const previous=$('[name="templateMode"]:checked')?.value==='previous';
    const field=$('#template-source-field'),source=$('#template-source-month');
    if(field)field.hidden=!previous;if(source)source.disabled=!previous;
  });
  const budgetForm=$('#budget-form');if(budgetForm)budgetForm.onsubmit=saveBudget;
  $$('[data-quick-type]').forEach(el=>el.onclick=()=>{state.modal={type:el.dataset.quickType};render();});
}

const pageHeading=(title,subtitle,action='',modal='')=>`<div class="heading"><div><div class="eyebrow">OURWALLET / ${esc(viewLabel(state.view).toUpperCase())}</div><h1>${title}</h1><p>${subtitle}</p></div>${action?`<button class="btn btn-primary desktop-action" data-modal="${modal}">＋ <span class="desktop-label">${action}</span></button>`:''}</div>`;
const isBankAccount=a=>/bank/i.test(String(a?.kind||''));
const bankAccountsAll=()=>state.data.accounts.filter(isBankAccount);
const active=()=>bankAccountsAll().filter(a=>!a.archived);
const ledger=()=>state.data.transactions;
const memberById=(id)=>state.data?.members?.find(m=>m.id===id);
function ownerKey(value){
  if(value&&typeof value==='object'){
    if(value.owner_type==='family'||value.person===FAMILY_BUDGET_PERSON)return FAMILY_BUDGET_PERSON;
    return value.member_id||state.data?.members?.find(m=>m.name===value.person)?.id||value.person||'';
  }
  if(value===FAMILY_BUDGET_PERSON)return FAMILY_BUDGET_PERSON;
  return memberById(value)?.id||state.data?.members?.find(m=>m.name===value)?.id||String(value||'');
}
function budgetOwnerLabel(value){
  const key=ownerKey(value);
  if(key===FAMILY_BUDGET_PERSON)return 'Keluarga';
  return memberById(key)?.name||(value&&typeof value==='object'?value.person:value)||'';
}
function monthTransactions(month=state.month){return ledger().filter(t=>t.occurred_on.startsWith(month));}
function stats(month=state.month){
  const tr=monthTransactions(month);
  return {
    income:tr.filter(t=>t.type==='income').reduce((s,t)=>s+t.amount,0),
    expense:tr.filter(t=>t.type==='expense').reduce((s,t)=>s+t.amount,0)
  };
}
function empty(label,detail){return `<div class="empty"><b>${label}</b>${detail}</div>`;}
function accountById(id){return state.data.accounts.find(a=>a.id===id);}
function activityRow(t){
  const source=accountById(t.account_id),dest=accountById(t.to_account_id);
  return `<div class="activity-row"><span class="activity-icon ${t.type}">${t.type==='expense'?categoryIcon(t.category):icon(t.type)}</span><div class="grow"><b>${esc(t.title)}</b><small>${esc(t.type==='transfer'?`${source?.name||'Rekening'} → ${dest?.name||'Rekening'}`:(source?.name||'Rekening')+' · '+t.category)} · ${dateLabel(t.occurred_on)}</small></div><strong class="amount ${t.type==='income'?'green':t.type==='expense'?'red':''}">${t.type==='income'?'+':t.type==='expense'?'−':'⇄ '}${rupiah(t.amount)}</strong></div>`;
}
function bucketStats(month=state.month){
  let needs=0,wants=0,savings=0;
  for(const t of monthTransactions(month)){
    if(t.type==='expense'){
      if(t.category==='Tabungan')savings+=t.amount;
      else if(NEEDS.has(t.category))needs+=t.amount;
      else wants+=t.amount;
    }
    if(t.type==='transfer'){
      const dest=accountById(t.to_account_id);
      if(dest && /tabung|saving|deposito/i.test(`${dest.name} ${dest.kind}`))savings+=t.amount;
    }
  }
  return {needs,wants,savings};
}
function progress(value,target){return target>0?clamp(Math.round(value/target*100),0,999):0;}
function previousMonth(month){const [y,m]=month.split('-').map(Number);const d=new Date(y,m-2,1);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;}
function runwayMonths(){
  const total=Math.max(0,active().reduce((v,a)=>v+a.balance,0));
  const monthTotals={};
  for(const t of ledger())if(t.type==='expense')monthTotals[t.occurred_on.slice(0,7)]=(monthTotals[t.occurred_on.slice(0,7)]||0)+t.amount;
  const values=Object.entries(monthTotals).sort((a,b)=>b[0].localeCompare(a[0])).slice(0,3).map(([,v])=>v).filter(Boolean);
  const avg=values.length?values.reduce((a,b)=>a+b,0)/values.length:0;
  return avg?total/avg:0;
}
function monthDays(month){const [y,m]=month.split('-').map(Number);return new Date(y,m,0).getDate();}
function remainingDays(month){
  const days=monthDays(month);
  if(month!==currentMonth())return days;
  return Math.max(1,days-new Date().getDate()+1);
}
function dailyAllowance(){
  if(state.budgetItems.length){
    const totals=coupleBudgetTotals();
    if(!totals.planMax)return 0;
    return Math.max(0,totals.planMax-totals.consumptionActual)/remainingDays(state.month);
  }
  const b=state.budget||{};const spent=bucketStats();
  const limit=(b.needs_limit||0)+(b.wants_limit||0);
  if(!limit)return 0;
  return Math.max(0,limit-spent.needs-spent.wants)/remainingDays(state.month);
}
function dashboardInsight(){
  const nowStats=stats(),prevStats=stats(previousMonth(state.month));
  const totals={};for(const t of monthTransactions())if(t.type==='expense')totals[t.category]=(totals[t.category]||0)+t.amount;
  const top=Object.entries(totals).sort((a,b)=>b[1]-a[1])[0];
  if(nowStats.expense&&prevStats.expense){
    const delta=Math.round((nowStats.expense-prevStats.expense)/prevStats.expense*100);
    return `${delta>0?'Pengeluaran naik':'Pengeluaran turun'} ${Math.abs(delta)}% dibanding bulan lalu${top?`, dan kategori terbesar adalah ${top[0]} (${rupiah(top[1])})`:''}.`;
  }
  if(top)return `Pengeluaran terbesar bulan ini ada di ${top[0]} sebesar ${rupiah(top[1])}.`;
  return 'Mulai catat transaksi agar OurWallet bisa menampilkan insight pola pengeluaran keluarga.';
}

function dashboard(){
  const {income,expense}=stats(),total=active().reduce((v,a)=>v+a.balance,0),allowance=dailyAllowance(),runway=runwayMonths();
  const todayExpense=ledger().filter(t=>t.type==='expense'&&t.occurred_on===today()).reduce((sum,t)=>sum+t.amount,0);
  const budgetUnavailable=state.featureErrors.some(x=>['Budget','Item budget'].includes(x.name));
  const spent=bucketStats(),b=state.budget||{},coupleTotals=state.budgetItems.length?coupleBudgetTotals():null,budgetReady=state.budgetItems.length>0||(b.needs_limit||0)+(b.wants_limit||0)+(b.savings_target||0)>0;
  const budgetUsed=coupleTotals?coupleTotals.consumptionActual:(spent.needs+spent.wants),budgetTarget=coupleTotals?coupleTotals.planMax:((b.needs_limit||0)+(b.wants_limit||0));
  const budgetPct=budgetReady&&budgetTarget?clamp(Math.round(budgetUsed/Math.max(1,budgetTarget)*100),0,100):0;
  const budgetRemaining=budgetReady?Math.max(0,budgetTarget-budgetUsed):0;
  const pendingBills=(state.recurringInstances||[]).filter(x=>['pending','overdue'].includes(x.display_status||x.status)),pendingBillAmount=pendingBills.reduce((sum,x)=>sum+Number(x.amount||0),0),nextBill=pendingBills.slice().sort((a,b)=>a.due_date.localeCompare(b.due_date))[0];
  const cashFlow=income-expense;
  return `<div class="mobile-greeting"><div><div class="eyebrow">OURWALLET</div><h1>Halo, ${esc(state.data.user.name.split(' ')[0])} 👋</h1><p>Ini ringkasan keuangan keluarga saat ini.</p></div></div>
  <div class="desktop-dashboard-heading">${pageHeading('Keuangan kita, lebih jelas.','Pantau rekening, budget, goals, dan aktivitas keluarga dalam satu ruang.','Catat transaksi','transaction')}</div>
  <section class="hero-finance-card">
    <div class="hero-topline"><div><div class="hero-kicker">RINGKASAN KEUANGAN</div><div class="hero-month">${monthName(state.month)}</div></div><span class="hero-account-count">${active().length} rekening aktif</span></div>
    <div class="hero-primary-label">TOTAL SALDO KELUARGA</div>
    <button class="hero-balance-toggle" type="button" data-toggle-balance aria-pressed="${state.balanceVisible?'true':'false'}" aria-label="${state.balanceVisible?'Sembunyikan':'Tampilkan'} total saldo keluarga">
      <span class="hero-value">${state.balanceVisible?rupiah(total):'Rp ••••••••'}</span>
      <span class="hero-balance-hint">${state.balanceVisible?'Ketuk untuk menyembunyikan':'Ketuk untuk melihat'} ${state.balanceVisible?'◉':'◌'}</span>
    </button>
    <div class="hero-caption">Saldo gabungan seluruh rekening bank aktif</div>

    <div class="hero-stats"><div><span>Pemasukan bulan ini</span><b class="hero-green">${rupiah(income)}</b></div><div><span>Pengeluaran bulan ini</span><b class="hero-pink">${rupiah(expense)}</b></div></div>

    <div class="hero-cashflow"><span>Arus kas bulan ini</span><b class="${cashFlow>=0?'hero-green':'hero-pink'}">${cashFlow>=0?'+':''}${rupiah(cashFlow)}</b></div>

    <div class="hero-overview-grid"><div><span>Hari ini</span><b>${rupiah(todayExpense)}</b><small>pengeluaran tercatat</small></div><div><span>Tagihan</span><b>${pendingBills.length?`${pendingBills.length} · ${rupiah(pendingBillAmount)}`:'Tidak ada'}</b><small>${nextBill?`Terdekat ${dateLabel(nextBill.due_date)}`:'Tidak ada tagihan tertunda'}</small></div></div>

    <div class="hero-budget-block">
      <div class="hero-budget-head"><div><span>Budget bulan ini</span><b>${budgetReady&&budgetTarget?`${rupiah(budgetUsed)} dari ${rupiah(budgetTarget)}`:(budgetUnavailable?'Belum dapat dimuat':'Belum diatur')}</b></div><strong>${budgetReady&&budgetTarget?`${budgetPct}%`:'—'}</strong></div>
      <div class="hero-progress-track"><span style="width:${budgetReady&&budgetTarget?budgetPct:0}%"></span></div>
      <div class="hero-budget-foot">${budgetReady&&budgetTarget?`<span>Sisa ${rupiah(budgetRemaining)} · ${remainingDays(state.month)} hari</span><b>Batas aman ≈ ${rupiah(allowance)}/hari</b>`:`<span>Atur budget untuk melihat sisa dan batas aman harian.</span><button class="hero-inline-action" data-view="Budget">Atur budget →</button>`}</div>
    </div>
  </section>

  <section class="dashboard-menu-section"><div class="section-title compact"><h2>Menu Utama</h2><button class="link-btn" data-quick-add>Tambah transaksi ＋</button></div><div class="dashboard-menu-grid">
    ${menuTile('Budget','◔','Budget','Atur batas bulanan')}
    ${menuTile('Kalender','▦','Kalender','Lihat pengeluaran harian')}
    ${menuTile('Goals','◎','Goals','Pantau tujuan keluarga')}
    ${menuTile('Rekening','▣','Aset','Saldo rekening bank')}
    ${menuTile('Laporan','▥','Laporan','Analisis bulanan')}
    ${menuTile('Transaksi','⇄','Transaksi','Cari semua catatan')}
    ${menuTile('Pengaturan','⚙','Keluarga','Anggota & Shortcut')}
    <button class="menu-tile" data-scroll="insight-card"><span class="menu-icon">✦</span><b>Insight</b><small>Ringkasan pola belanja</small></button>
  </div></section>

  <div class="dashboard-two-col">
    <section class="card budget-snapshot"><div class="section-title"><div><span class="mini-label">PROGRES BULAN INI</span><h2>${monthName(state.month)}</h2></div><button class="link-btn" data-view="Budget">Atur →</button></div>
      ${budgetReady?(state.budgetItems.length?coupleBudgetDashboardRows():budgetProgressRows(spent,b)):`<div class="budget-empty"><b>${budgetUnavailable?'Budget belum dapat dimuat.':'Budget belum diatur.'}</b><p>Atur budget keluarga dan pribadi per kategori agar setiap pengeluaran bisa otomatis dibandingkan dengan batasnya.</p><button class="btn btn-soft" data-view="Budget">Atur budget</button></div>`}
    </section>
    <section class="card safety-card"><div class="mini-label">DANA AMAN</div><div class="runway-value">${runway?runway.toFixed(1).replace('.',','):'—'} <span>bulan</span></div><p>${runway?`Perkiraan berdasarkan rata-rata pengeluaran hingga 3 bulan terakhir.`:'Belum cukup data pengeluaran untuk menghitung runway.'}</p><div class="runway-meter"><span style="width:${clamp(runway/6*100,0,100)}%"></span></div><small>Patokan visual: 6 bulan</small></section>
  </div>

  <section class="card calendar-preview"><div class="section-title"><div><span class="mini-label">AKTIVITAS BULAN INI</span><h2>Kalender pengeluaran</h2></div><button class="link-btn" data-view="Kalender">Buka kalender →</button></div>${calendarGrid(state.month,true)}</section>

  <div class="dashboard-two-col">
    <section class="card" id="insight-card"><div class="section-title"><h2>Insight keluarga</h2><span class="insight-spark">✦</span></div><p class="insight-copy">${esc(dashboardInsight())}</p><div class="insight-metrics"><div><span>Saldo tercatat</span><b>${state.balanceVisible?rupiah(total):'••••••••'}</b></div><div><span>Arus kas bulan ini</span><b class="${cashFlow>=0?'green':'red'}">${rupiah(cashFlow)}</b></div></div></section>
    <section class="card"><div class="section-title"><h2>Transaksi terbaru</h2><button class="link-btn" data-view="Transaksi">Lihat semua →</button></div>${ledger().length?ledger().slice(0,5).map(activityRow).join(''):empty('Belum ada aktivitas','Transaksi pertama Anda akan tampil di sini.')}</section>
  </div>`;
}
function menuTile(view,symbol,label,sub){return `<button class="menu-tile" data-view="${view}"><span class="menu-icon">${symbol}</span><b>${label}</b><small>${sub}</small></button>`;}
function coupleBudgetDashboardRows(){
  const scopes=[];
  if(budgetPersonItems(FAMILY_BUDGET_PERSON).length)scopes.push({person:FAMILY_BUDGET_PERSON,label:'Keluarga'});
  for(const m of (state.data.members||[]).slice(0,2))scopes.push({person:m.id,label:m.name});
  return scopes.map(({person,label})=>{
    const items=budgetPersonItems(person).filter(i=>i.group_name!=='saving'),actual=items.reduce((s,i)=>s+budgetItemActual(i),0),target=items.reduce((s,i)=>s+monthlyBudgetValue(i,'target_max'),0),pct=target?progress(actual,target):0;
    return `<div class="budget-progress-row"><div class="budget-progress-head"><div><b>${esc(label)}</b><span>${target?`${rupiah(actual)} dari ${rupiah(target)}`:'Budget belum diatur'}</span></div><strong>${target?`${pct}%`:'—'}</strong></div><div class="budget-track ${pct>100?'debt':'needs'}"><span style="width:${clamp(pct,0,100)}%"></span></div></div>`;
  }).join('')||'<div class="budget-empty"><b>Belum ada budget.</b></div>';
}
function budgetProgressRows(spent,b){
  return `${budgetProgressRow('Kebutuhan',spent.needs,b.needs_limit,'needs')}${budgetProgressRow('Keinginan',spent.wants,b.wants_limit,'wants')}${budgetProgressRow('Tabungan',spent.savings,b.savings_target,'saving')}`;
}
function budgetProgressRow(label,value,target,kind){
  const pct=progress(value,target);return `<div class="budget-progress-row"><div class="budget-progress-head"><div><b>${label}</b><span>${target?`${rupiah(value)} dari ${rupiah(target)}`:'Target belum diatur'}</span></div><strong>${target?`${pct}%`:'—'}</strong></div><div class="budget-track ${kind}"><span style="width:${clamp(pct,0,100)}%"></span></div></div>`;
}

function recurringStatusLabel(status,type='expense'){if(status==='overdue')return 'Terlambat';if(status==='skipped')return 'Dilewati';if(type==='income')return status==='paid'?'Sudah diterima':'Belum diterima';if(type==='transfer')return status==='paid'?'Sudah dijalankan':'Belum dijalankan';return status==='paid'?'Sudah dibayar':'Belum dibayar';}
function recurringSection(){
  const visible=(state.recurringInstances||[]).filter(x=>x.due_date.slice(0,7)>=previousMonth(state.month)).slice(0,10);
  const rules=(state.recurringRules||[]).filter(x=>x.active);
  return `<section class="card recurring-shell"><div class="section-title"><div><span class="mini-label">TAGIHAN & TRANSAKSI BERULANG</span><h2>Jadwal otomatis</h2><p class="muted-line">Buat jadwal bulanan untuk listrik, internet, cicilan, langganan, gaji, atau tabungan rutin.</p></div><button class="btn btn-soft" data-modal="recurring">＋ Tambah jadwal</button></div>${visible.length?`<div class="recurring-list">${visible.map(x=>{const status=x.display_status||x.status;return `<article class="recurring-row"><div class="recurring-date"><b>${new Date(x.due_date+'T12:00:00').toLocaleDateString('id-ID',{day:'2-digit'})}</b><span>${new Date(x.due_date+'T12:00:00').toLocaleDateString('id-ID',{month:'short'})}</span></div><div class="grow"><b>${esc(x.title)}</b><small>${esc(budgetOwnerLabel(x))} · ${esc(x.category)} · ${esc(accountById(x.account_id)?.name||'Rekening')}</small></div><strong>${rupiah(x.amount)}</strong><span class="recurring-status ${status}">${recurringStatusLabel(status,x.type)}</span><div class="recurring-actions">${status==='pending'||status==='overdue'?`<button class="btn btn-soft small" data-recurring-pay="${esc(x.id)}">${x.type==='expense'?'Bayar':x.type==='income'?'Catat masuk':'Jalankan'}</button><button class="icon-btn" data-recurring-skip="${esc(x.id)}" aria-label="Lewati">↷</button>`:''}</div></article>`}).join('')}</div>`:`<div class="budget-empty"><b>Belum ada tagihan terjadwal.</b><p>Tambahkan transaksi berulang agar jatuh tempo dan status pembayaran muncul otomatis.</p></div>`}${rules.length?`<div class="recurring-rule-summary"><span>${rules.length} jadwal aktif</span>${rules.slice(0,4).map(r=>`<button type="button" class="recurring-rule-chip" data-recurring-delete="${esc(r.id)}" title="Nonaktifkan jadwal">${esc(r.title)} · tgl ${r.day_of_month} ×</button>`).join('')}</div>`:''}</section>`;
}
function shiftMonth(month,offset){
  const [y,m]=month.split('-').map(Number),date=new Date(0);
  date.setUTCFullYear(y,m-1+offset,1);
  return `${String(date.getUTCFullYear()).padStart(4,'0')}-${String(date.getUTCMonth()+1).padStart(2,'0')}`;
}
function monthNavigator(){
  return `<div class="month-navigator" aria-label="Navigasi bulan"><button type="button" class="icon-btn" data-month-offset="-1" aria-label="Bulan sebelumnya" ${state.monthLoading?'disabled':''}>‹</button><div class="month-picker"><label for="month">Pilih bulan</label><input id="month" type="month" value="${state.month}" required ${state.monthLoading?'disabled':''}></div><button type="button" class="icon-btn" data-month-offset="1" aria-label="Bulan berikutnya" ${state.monthLoading?'disabled':''}>›</button><button type="button" class="btn btn-soft small" id="month-now" ${state.monthLoading?'disabled':''}>Bulan ini</button><span class="month-status" role="status">${state.monthLoading?'Memuat…':monthName(state.month)}</span></div>`;
}
async function changeMonth(month){
  if(state.monthLoading)return;
  const monthInput=$('#month');
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)){
    if(monthInput)monthInput.value=state.month;
    return;
  }
  if(month===state.month)return;
  const generation=++dataGeneration;
  const transactionView=state.view==='Transaksi';
  state.monthLoading=true;
  if(transactionView){
    if(monthInput)monthInput.disabled=true;
  }else render();
  try{
    const results=await Promise.allSettled([
      request(`/state?month=${encodeURIComponent(month)}`),
      request(`/budget?month=${encodeURIComponent(month)}`),
      request(`/budget-items?month=${encodeURIComponent(month)}`)
    ]);
    if(generation!==dataGeneration)return;
    if(results[0].status==='rejected')throw results[0].reason;
    state.month=month;state.data=results[0].value;state.budgetCopySource='';
    applyFeatureResults(['Budget','Item budget'],results.slice(1),true);
    if(state.view==='Kalender')state.calendarDate=`${month}-01`;
  }catch(e){toast(e.message);}
  finally{
    if(generation===dataGeneration){
      state.monthLoading=false;
      if(state.view==='Transaksi'){
        const currentMonthInput=$('#month');
        if(currentMonthInput){
          currentMonthInput.disabled=false;
          currentMonthInput.value=state.month;
        }
        refreshTransactionContent();
      }else renderAfterRefresh();
    }
  }
}

async function copyBudgetFromMonth(e){
  e.preventDefault();const form=e.currentTarget,button=form.querySelector('[type=submit]');
  const sourceMonth=form.querySelector('[name=sourceMonth]').value,month=state.month,person=state.budgetScope;
  if(sourceMonth===month){toast('Pilih bulan sumber yang berbeda dari bulan tujuan.');return;}
  button.disabled=true;
  try{
    const result=await request('/budget-copy','POST',{sourceMonth,month,person});
    if(state.month===month)await loadBudgetItems(month);
    toast(`${result.copied} item budget berhasil disalin dari ${monthName(sourceMonth)} ke ${monthName(month)}.`);render();
  }catch(err){toast(err.message);}finally{button.disabled=false;}
}
function transactionsPage(){
  const imports=state.transactionSection==='email';
  const sectionButtons=`<nav class="transaction-sections" aria-label="Tampilan transaksi"><button type="button" class="btn btn-soft" data-transaction-tab="ledger" aria-pressed="${!imports}">Riwayat Transaksi</button><button type="button" class="btn btn-soft" data-transaction-tab="email" aria-pressed="${imports}">Impor Email <span id="email-review-count" class="email-review-count" ${state.emailCounts.review?'':'hidden'}>${state.emailCounts.review||0}</span></button></nav>`;
  const heading=pageHeading('Riwayat transaksi','Cari, edit, dan filter pemasukan, pengeluaran, perpindahan saldo, serta tagihan rutin.','Catat transaksi','transaction')+sectionButtons;
  if(imports)return heading+`<section class="card email-settings"><h2>Impor Email</h2>
   <datalist id="email-expense-categories">${EXPENSE_CATEGORIES.map(category=>`<option value="${esc(category)}"></option>`).join('')}</datalist>
   <div id="email-import-data">${emailImportData()}</div></section>`;
  const categories=[...new Set(ledger().map(t=>t.category).filter(Boolean))].sort();
  return heading+recurringSection()+`<section class="card transaction-shell"><div class="transaction-toolbar"><div class="search-box"><span>⌕</span><input id="search" placeholder="Cari catatan..." aria-label="Cari transaksi" value="${esc(state.search)}"></div><div class="filter-scroll"><input id="month" class="filter-control" type="month" value="${state.month}" aria-label="Bulan transaksi"><select id="tx-type" class="filter-control" aria-label="Jenis transaksi"><option value="">Semua jenis</option><option value="expense" ${state.txType==='expense'?'selected':''}>Pengeluaran</option><option value="income" ${state.txType==='income'?'selected':''}>Pemasukan</option><option value="transfer" ${state.txType==='transfer'?'selected':''}>Transfer</option></select><select id="tx-account" class="filter-control" aria-label="Rekening transaksi"><option value="">Semua rekening</option>${active().map(a=>`<option value="${esc(a.id)}" ${state.txAccount===a.id?'selected':''}>${esc(a.name)}</option>`).join('')}</select><select id="tx-category" class="filter-control" aria-label="Kategori transaksi"><option value="">Semua kategori</option>${categories.map(c=>`<option ${state.txCategory===c?'selected':''}>${esc(c)}</option>`).join('')}</select></div></div><div id="rows"></div></section>`;
}
function filteredTransactions(){
  const q=state.search.toLowerCase();
  return monthTransactions().filter(t=>{
    const text=[t.title,t.category,budgetOwnerLabel(t),t.note,accountById(t.account_id)?.name,accountById(t.to_account_id)?.name].join(' ').toLowerCase();
    const accountMatch=!state.txAccount||t.account_id===state.txAccount||t.to_account_id===state.txAccount;
    return text.includes(q)&&(!state.txType||t.type===state.txType)&&accountMatch&&(!state.txCategory||t.category===state.txCategory);
  });
}
function refreshTransactionContent(){
  const warning=$('#feature-warning-slot');
  if(warning){
    const html=featureWarningBanner();
    if(warning.innerHTML!==html&&!warning.querySelector('details[open]')){
      warning.innerHTML=html;
      bindFeatureRetry();
    }
  }
  drawRows();
}
function drawRows(){
  const target=$('#rows');if(!target)return;
  const tr=filteredTransactions();
  if(!tr.length){target.innerHTML=empty('Belum ada transaksi','Coba ubah filter atau catat transaksi baru.');return;}
  const grouped={};for(const t of tr)(grouped[t.occurred_on]??=[]).push(t);
  target.innerHTML=`<div class="desktop-transaction-table"><div class="table-wrap"><table class="table"><thead><tr><th>Tanggal</th><th>Keterangan</th><th>Jenis</th><th>Rekening</th><th>Nominal</th><th></th></tr></thead><tbody>${tr.map(transactionTableRow).join('')}</tbody></table></div></div><div class="mobile-transaction-list">${Object.entries(grouped).map(([day,items])=>`<section class="transaction-day"><div class="transaction-day-head"><span>${dateLabel(day).toUpperCase()}</span><b>− ${rupiah(items.filter(x=>x.type==='expense').reduce((s,x)=>s+x.amount,0))}</b></div>${items.map(transactionCard).join('')}</section>`).join('')}</div>`;
  $$('[data-delete]').forEach(el=>el.onclick=()=>deleteTransaction(el.dataset.delete));
  $$('[data-edit-transaction]').forEach(el=>el.onclick=()=>{state.modal={type:'edit-transaction',id:el.dataset.editTransaction};render();});
}
function transactionEmailNote(t){
  return t.id?.startsWith('email-')&&t.note?.includes('\n')
    ? `<small class="transaction-email-note">${esc(t.note)}</small>`
    : '';
}
function transactionTableRow(t){
  const source=accountById(t.account_id),dest=accountById(t.to_account_id);
  return `<tr><td>${esc(t.occurred_on)}</td><td><b>${esc(t.title)}</b><br><small>${esc(budgetOwnerLabel(t))} · ${esc(t.category)}</small>${transactionEmailNote(t)}</td><td><span class="pill ${t.type}">${{income:'Pemasukan',expense:'Pengeluaran',transfer:'Transfer'}[t.type]}</span></td><td>${esc(source?.name||'-')}${dest?` → ${esc(dest.name)}`:''}</td><td><b class="${t.type==='expense'?'red':t.type==='income'?'green':''}">${t.type==='expense'?'− ':t.type==='income'?'+ ':''}${rupiah(t.amount)}</b></td><td><div class="row-actions"><button class="icon-btn" data-edit-transaction="${esc(t.id)}" aria-label="Edit transaksi">✎</button><button class="icon-btn danger-icon" data-delete="${esc(t.id)}" aria-label="Hapus">✕</button></div></td></tr>`;
}
function transactionCard(t){
  const source=accountById(t.account_id),dest=accountById(t.to_account_id);
  return `<article class="transaction-card"><span class="transaction-card-icon ${t.type}">${t.type==='expense'?categoryIcon(t.category):icon(t.type)}</span><div class="grow"><b>${esc(t.title)}</b><small>${esc(t.type==='transfer'?`${source?.name||'Rekening'} → ${dest?.name||'Rekening'}`:`${t.category} · ${source?.name||'Rekening'} · ${budgetOwnerLabel(t)}`)}</small>${transactionEmailNote(t)}</div><div class="transaction-card-amount"><b class="${t.type==='expense'?'red':t.type==='income'?'green':''}">${t.type==='expense'?'−':t.type==='income'?'+':'⇄'} ${rupiah(t.amount)}</b><div class="row-actions"><button class="icon-btn" data-edit-transaction="${esc(t.id)}" aria-label="Edit transaksi">✎</button><button class="icon-btn danger-icon" data-delete="${esc(t.id)}" aria-label="Hapus">✕</button></div></div></article>`;
}

function accountsPage(){
  const banks=bankAccountsAll(),activeBanks=banks.filter(a=>!a.archived),legacy=state.data.accounts.filter(a=>!isBankAccount(a));
  const total=activeBanks.reduce((v,a)=>v+a.balance,0),adjustments=state.data.balanceAdjustments||[];
  return pageHeading('Rekening bank','Kelola saldo rekening dan lihat jejak koreksi saldo keluarga.','Tambah rekening bank','account')+`<section class="wallet-total-card"><div><span class="mini-label">TOTAL SALDO BANK</span><strong>${rupiah(total)}</strong><small>${activeBanks.length} rekening bank aktif</small></div><button class="wallet-add" data-modal="account">＋</button></section><div class="account-cards">${banks.map(a=>`<article class="account-tile ${a.archived?'archive':''}"><div class="tile-top"><span class="account-icon">▣</span><div class="account-tile-actions">${!a.archived?`<button class="icon-btn" data-modal="edit-account" data-id="${a.id}" aria-label="Ubah rekening dan saldo">✎</button><button class="icon-btn" data-archive="${a.id}" aria-label="Arsipkan rekening">⌑</button>`:''}<button class="icon-btn danger-icon" data-delete-account="${a.id}" aria-label="Hapus rekening permanen">✕</button></div></div><h3>${esc(a.name)}</h3><div class="sub">${esc(a.holder)} · Rekening bank ${a.archived?'· Diarsipkan':''}</div><div class="balance">${rupiah(a.balance)}</div><div class="sub">${a.archived?'Tidak masuk total saldo aktif':'Saldo saat ini'}</div>${!a.archived?`<button class="link-btn" data-copy-account-id="${esc(a.id)}" style="margin-top:12px">Salin ID untuk Shortcut</button>`:''}</article>`).join('')||`<div class="card">${empty('Belum ada rekening bank','Tambahkan rekening bank pertama Anda.')}</div>`}</div>${legacy.length?`<div class="tip"><b>${legacy.length} akun non-bank lama disembunyikan</b>Saldo akun e-wallet/tunai lama tidak lagi dihitung pada dashboard. Riwayat transaksi lama tetap disimpan agar histori tidak rusak.</div>`:''}<section class="card adjustment-history"><div class="section-title"><div><span class="mini-label">AUDIT SALDO</span><h2>Histori koreksi saldo</h2></div><small>${adjustments.length?`${adjustments.length} catatan terbaru`:'Belum ada koreksi'}</small></div>${adjustments.length?`<div class="adjustment-list">${adjustments.slice(0,12).map(a=>`<div class="adjustment-row"><div><b>${esc(a.account_name||'Rekening')}</b><small>${new Date(a.created_at).toLocaleString('id-ID')} · ${esc(a.created_by_name||'Anggota')}</small>${a.note?`<p>${esc(a.note)}</p>`:''}</div><div class="adjustment-values"><span>${rupiah(a.balance_before)} → ${rupiah(a.balance_after)}</span><b class="${a.difference>=0?'green':'red'}">${a.difference>=0?'+':''}${rupiah(a.difference)}</b></div></div>`).join('')}</div>`:empty('Belum ada koreksi saldo','Saat saldo rekening diedit, saldo sebelum, saldo sesudah, waktu, alasan, dan pengubah akan tercatat di sini.')}</section><div class="tip"><b>Edit saldo:</b> perubahan nominal diperlakukan sebagai koreksi saldo saat ini dan dicatat pada audit. Histori transaksi lama tetap dipertahankan. <b>Hapus permanen:</b> rekening dan seluruh transaksi terkait akan dihapus setelah konfirmasi.</div>`;
}

const BUDGET_GROUP_META={
  primary:{label:'PRIMER',title:'Pengeluaran rutin',desc:'Kebutuhan yang memang direncanakan setiap bulan.',className:'primary'},
  secondary:{label:'SEKUNDER',title:'Fleksibel / adjustable',desc:'Boleh berubah sesuai kondisi dan prioritas bulan berjalan.',className:'secondary'},
  saving:{label:'SAVING',title:'Dana masa depan',desc:'Dana darurat, tabungan, dan investasi. Bukan konsumsi.',className:'saving'},
  debt:{label:'DEBT',title:'Cicilan',desc:'Kewajiban utang/cicilan. Jika tidak ada, biarkan nol.',className:'debt'}
};
function budgetItemCats(item){return String(item.categories||'').split('|').map(x=>x.trim()).filter(Boolean);}
function monthlyBudgetValue(item,key='target_max'){
  const value=Number(item[key]||0);
  return item.cadence==='weekly'?Math.round(value*4.33):value;
}
function budgetItemMatchesCategory(item,category){return budgetItemCats(item).includes(category);}
function assignedBudgetItem(tx){
  if(!tx||tx.type!=='expense')return null;
  const txOwner=ownerKey(tx),explicitFamily=txOwner===FAMILY_BUDGET_PERSON;
  const personal=explicitFamily?[]:state.budgetItems.filter(i=>ownerKey(i)===txOwner&&budgetItemMatchesCategory(i,tx.category));
  const family=state.budgetItems.filter(i=>ownerKey(i)===FAMILY_BUDGET_PERSON&&budgetItemMatchesCategory(i,tx.category));
  return (explicitFamily?family[0]:(personal[0]||family[0]))||null;
}
function budgetItemTransactions(item){
  return monthTransactions().filter(t=>t.type==='expense'&&assignedBudgetItem(t)?.id===item.id);
}
function budgetItemActual(item){return budgetItemTransactions(item).reduce((sum,t)=>sum+t.amount,0);}
function budgetUnallocatedTransactions(){return monthTransactions().filter(t=>t.type==='expense'&&!assignedBudgetItem(t));}
function budgetPersonItems(person){const key=ownerKey(person);return state.budgetItems.filter(i=>ownerKey(i)===key);}
function coupleBudgetTotals(){
  const spendItems=state.budgetItems.filter(i=>i.group_name!=='saving');
  const savingItems=state.budgetItems.filter(i=>i.group_name==='saving');
  const actual=spendItems.reduce((s,i)=>s+budgetItemActual(i),0);
  const savingActual=savingItems.reduce((s,i)=>s+budgetItemActual(i),0);
  const monthExpense=monthTransactions().filter(t=>t.type==='expense').reduce((s,t)=>s+t.amount,0);
  return {
    planMin:spendItems.reduce((s,i)=>s+monthlyBudgetValue(i,'target_min'),0),
    planMax:spendItems.reduce((s,i)=>s+monthlyBudgetValue(i,'target_max'),0),
    actual,
    savingMin:savingItems.reduce((s,i)=>s+monthlyBudgetValue(i,'target_min'),0),
    savingMax:savingItems.reduce((s,i)=>s+monthlyBudgetValue(i,'target_max'),0),
    savingActual,
    allocatedExpense:actual+savingActual,
    monthExpense,
    unallocated:Math.max(0,monthExpense-actual-savingActual),
    consumptionActual:Math.max(0,monthExpense-savingActual)
  };
}
function budgetRange(min,max,cadence='monthly'){
  min=Number(min||0);max=Number(max||0)||min;
  if(!min&&!max)return 'Rp0';
  const value=min===max?rupiah(min):`${rupiah(min)} – ${rupiah(max)}`;
  return cadence==='weekly'?`${value} / minggu`:value;
}
function budgetGroupSection(person,group){
  const meta=BUDGET_GROUP_META[group],items=budgetPersonItems(person).filter(i=>i.group_name===group);
  const actual=items.reduce((s,i)=>s+budgetItemActual(i),0),max=items.reduce((s,i)=>s+monthlyBudgetValue(i,'target_max'),0);
  return `<section class="budget-group ${meta.className}"><div class="budget-group-head"><div><span class="mini-label">${meta.label}</span><h3>${meta.title}</h3><p>${meta.desc}</p></div><button class="budget-add-line" type="button" data-budget-add="${group}" data-person="${esc(person)}" aria-label="Tambah item ${meta.label}">＋</button></div>${items.length?`<div class="budget-item-list">${items.map(item=>{const txs=budgetItemTransactions(item),itemActual=txs.reduce((sum,t)=>sum+t.amount,0),target=monthlyBudgetValue(item,'target_max'),pct=target?clamp(Math.round(itemActual/target*100),0,999):0;return `<article class="budget-line"><div class="budget-line-main"><div class="budget-line-icon">${categoryIcon(budgetItemCats(item)[0]||'Lainnya')}</div><div class="grow"><b>${esc(item.label)}</b><small>${budgetRange(item.target_min,item.target_max,item.cadence)} · ${budgetItemCats(item).map(esc).join(', ')||'Tanpa kategori'}</small></div><div class="budget-line-actions"><button class="icon-btn" data-budget-edit="${esc(item.id)}" aria-label="Edit">✎</button><button class="icon-btn" data-budget-delete="${esc(item.id)}" aria-label="Hapus">✕</button></div></div><div class="budget-line-progress"><div class="budget-line-values"><span>Terpakai <b>${rupiah(itemActual)}</b></span><span>${target?`${pct}%`:(group==='debt'?(itemActual?'Belum dianggarkan':'Tidak ada cicilan'):'Belum ada batas')}</span></div><div class="budget-track ${group==='primary'?'needs':group==='secondary'?'wants':group==='saving'?'saving':'debt'}"><span style="width:${clamp(pct,0,100)}%"></span></div><button class="budget-usage-link" type="button" data-budget-usage="${esc(item.id)}">${txs.length?`Lihat ${txs.length} transaksi`:'Belum ada transaksi'}</button></div></article>`}).join('')}</div>`:`<div class="budget-group-empty">Belum ada item di kelompok ini.</div>`}<div class="budget-group-total"><span>Total aktual</span><b>${rupiah(actual)}</b>${max?`<small>dari batas bulanan ${rupiah(max)}</small>`:''}</div></section>`;
}
function budgetScopeCard(person,displayName,label,description,avatar='♡',extraClass=''){
  const items=budgetPersonItems(person),spend=items.filter(i=>i.group_name!=='saving'),saving=items.filter(i=>i.group_name==='saving');
  const actual=spend.reduce((s,i)=>s+budgetItemActual(i),0),max=spend.reduce((s,i)=>s+monthlyBudgetValue(i,'target_max'),0),saveMax=saving.reduce((s,i)=>s+monthlyBudgetValue(i,'target_max'),0),pct=max?clamp(Math.round(actual/max*100),0,999):0;
  return `<article class="person-budget-card ${extraClass}"><div class="person-budget-header"><div class="person-budget-avatar">${esc(avatar)}</div><div class="grow"><span class="mini-label">${esc(label)}</span><h2>${esc(displayName)}</h2><p>${esc(description)}</p></div>${!items.length?`<button class="btn btn-soft" data-budget-template="${esc(person)}">Gunakan template</button>`:`<button type="button" class="btn btn-plain danger-icon" data-delete-budget-scope="${esc(person)}">Hapus budget bulan ini</button>`}</div><div class="person-budget-summary"><div><span>Rencana pengeluaran</span><b>${max?rupiah(max):'Belum diatur'}</b></div><div><span>Aktual</span><b>${rupiah(actual)}</b></div><div><span>Saving target</span><b>${saveMax?rupiah(saveMax):'Rp0'}</b></div><div><span>Terpakai</span><b>${max?`${pct}%`:'—'}</b></div></div>${['primary','secondary','saving','debt'].map(g=>budgetGroupSection(person,g)).join('')}</article>`;
}
function budgetPersonCard(member,index){
  return budgetScopeCard(member.id,member.name,`BUDGET ${index===0?'SUAMI':index===1?'ISTRI':'PRIBADI'}`,'Pengeluaran pribadi bulan ini dihitung dari kategori transaksi milik anggota ini.',member.name[0]?.toUpperCase()||'?');
}
function budgetFamilyCard(){
  return budgetScopeCard(FAMILY_BUDGET_PERSON,'Keluarga','BUDGET KELUARGA','Untuk kebutuhan bersama. Transaksi kategori keluarga otomatis masuk ke sini bila tidak sudah masuk budget pribadi, atau saat transaksi ditandai Keluarga.','⌂','family-budget-card');
}
function budgetScopeStats(person){
  const items=budgetPersonItems(person),spendItems=items.filter(i=>i.group_name!=='saving'),savingItems=items.filter(i=>i.group_name==='saving');
  const routed=monthTransactions().filter(t=>t.type==='expense'&&ownerKey(assignedBudgetItem(t))===ownerKey(person));
  const unallocated=monthTransactions().filter(t=>t.type==='expense'&&ownerKey(t)===ownerKey(person)&&!assignedBudgetItem(t));
  return {
    planMin:spendItems.reduce((s,i)=>s+monthlyBudgetValue(i,'target_min'),0),
    planMax:spendItems.reduce((s,i)=>s+monthlyBudgetValue(i,'target_max'),0),
    expense:routed.reduce((s,t)=>s+t.amount,0)+unallocated.reduce((s,t)=>s+t.amount,0),
    allocated:routed.reduce((s,t)=>s+t.amount,0),
    unallocated:unallocated.reduce((s,t)=>s+t.amount,0),
    unallocatedCount:unallocated.length,
    savingTarget:savingItems.reduce((s,i)=>s+monthlyBudgetValue(i,'target_max'),0)
  };
}
function budgetPage(){
  if(state.featureErrors.some(x=>['Budget','Item budget'].includes(x.name)))return pageHeading('Budget bulanan','Budget belum dapat dimuat. Tekan Coba lagi setelah koneksi pulih.');
  const b=state.budget||{expected_income:0,needs_limit:0,wants_limit:0,savings_target:0},members=state.data.members||[];
  const scopes=[{value:FAMILY_BUDGET_PERSON,label:'Bersama',member:null},...members.slice(0,2).map((m,i)=>({value:m.id,label:i===0?'Suami':'Istri',member:m,index:i}))];
  if(!scopes.some(x=>x.value===state.budgetScope))state.budgetScope=FAMILY_BUDGET_PERSON;
  let savedDefault;try{savedDefault=localStorage.getItem('ourwallet-budget-default-scope')||FAMILY_BUDGET_PERSON;}catch{savedDefault=FAMILY_BUDGET_PERSON;}
  if(!scopes.some(x=>x.value===savedDefault))savedDefault=FAMILY_BUDGET_PERSON;
  const selected=scopes.find(x=>x.value===state.budgetScope)||scopes[0],scopeStats=budgetScopeStats(selected.value);
  const scopeCard=selected.value===FAMILY_BUDGET_PERSON?budgetFamilyCard():budgetPersonCard(selected.member,selected.index);
  const scopeButtons=scopes.map(x=>`<button type="button" class="budget-scope-btn ${x.value===state.budgetScope?'active':''}" data-budget-scope="${esc(x.value)}"><span>${x.value===FAMILY_BUDGET_PERSON?'⌂':esc(x.member?.name?.[0]?.toUpperCase()||'?')}</span>${esc(x.label)}${x.member?`<small>${esc(x.member.name)}</small>`:''}</button>`).join('');
  const defaultOptions=scopes.map(x=>`<option value="${esc(x.value)}" ${x.value===savedDefault?'selected':''}>${esc(x.label)}${x.member?` · ${esc(x.member.name)}`:''}</option>`).join('');
  return pageHeading('Budget bulanan','Pilih budget bersama, suami, atau istri. Hanya satu scope ditampilkan pada satu waktu.')+`<section class="budget-scope-toolbar card"><div><span class="mini-label">TAMPILKAN BUDGET</span><div class="budget-scope-switcher">${scopeButtons}</div></div><div class="budget-default-control"><label for="budget-default-scope">Tampilan default</label><select id="budget-default-scope">${defaultOptions}</select><small>Tersimpan pada browser ini.</small></div></section><section class="budget-overview card"><div class="budget-overview-main"><div><span class="mini-label">${esc(selected.label.toUpperCase())} · PERIODE BUDGET</span><h2>${monthName(state.month)}</h2><p>Ringkasan di bawah hanya menghitung scope yang sedang dipilih. Transaksi tetap dialokasikan otomatis berdasarkan kategori dan pemilik.</p></div><div class="budget-month-control"><label for="month">Periode</label><input id="month" type="month" value="${state.month}"></div></div><div class="budget-overview-stats"><div><span>Rencana pengeluaran</span><b>${budgetRange(scopeStats.planMin,scopeStats.planMax)}</b></div><div><span>Pengeluaran scope ini</span><b>${rupiah(scopeStats.expense)}</b></div><div><span>Sudah masuk budget</span><b>${rupiah(scopeStats.allocated)}</b></div><div><span>Belum terbudget</span><b class="${scopeStats.unallocated?'red':''}">${rupiah(scopeStats.unallocated)}</b></div></div><form id="budget-form" class="budget-income-form"><div class="field-group"><label>Perkiraan pemasukan keluarga bulan ini</label><input name="expectedIncome" type="number" min="0" step="1" value="${b.expected_income||0}"></div><button class="btn btn-primary" type="submit">Simpan pemasukan</button></form>${scopeStats.unallocatedCount?`<div class="budget-unallocated"><b>${scopeStats.unallocatedCount} transaksi ${esc(selected.label.toLowerCase())} belum masuk budget</b><span>${rupiah(scopeStats.unallocated)} belum memiliki kategori budget yang cocok pada alokasi otomatis.</span></div>`:''}</section><div class="couple-budget-grid budget-single-grid">${scopeCard}</div>${!members.length?`<section class="card">${empty('Belum ada anggota keluarga','Tambahkan akun anggota dari Pengaturan. Budget keluarga tetap dapat digunakan.')}</section>`:''}${members.length===1?`<div class="tip"><b>Budget pasangan belum lengkap.</b>Saat ini baru ada satu anggota. Budget keluarga sudah dapat digunakan, dan akun pasangan dapat ditambahkan kapan saja.</div>`:''}<section class="card budget-guidance"><div class="section-title"><div><span class="mini-label">SARAN STRUKTUR</span><h2>Susunan budget yang lebih rapi</h2></div></div><div class="budget-guidance-grid"><div><b>Keluarga</b><p>Gunakan untuk groceries, tagihan rumah, hunian, anak, kesehatan, pendidikan, dan kebutuhan bersama lain.</p></div><div><b>Pribadi</b><p>Gunakan untuk jajan, skincare, hobi, self-care, dan pengeluaran personal masing-masing anggota.</p></div><div><b>Saving</b><p>Dana darurat dan tabungan tetap dipisahkan agar target masa depan tidak bercampur dengan konsumsi.</p></div><div><b>Debt</b><p>Cicilan dan utang ditampilkan sendiri supaya kewajiban rutin mudah dipantau.</p></div></div></section>`;
}
async function saveBudget(e){
  e.preventDefault();const form=e.currentTarget,button=form.querySelector('[type=submit]'),fd=new FormData(form),values=Object.fromEntries(fd);button.disabled=true;
  try{const old=state.budget||{};const result=await request('/budget','PUT',{month:state.month,expectedIncome:Number(values.expectedIncome||0),needsLimit:Number(old.needs_limit||0),wantsLimit:Number(old.wants_limit||0),savingsTarget:Number(old.savings_target||0)});state.budget=result.budget;toast('Perkiraan pemasukan berhasil disimpan.');render();}
  catch(err){toast(err.message);}finally{button.disabled=false;}
}
function useBudgetTemplate(person){
  state.modal={type:'budget-template',person,month:state.month,sourceMonth:previousMonth(state.month)};
  render();
}

async function deleteBudgetItem(id){
  if(!confirm('Hapus item budget ini?'))return;
  try{await request('/budget-items/'+id,'DELETE');await loadBudgetItems(state.month);toast('Item budget dihapus.');render();}catch(e){toast(e.message);}
}

function calendarPage(){
  const day=state.calendarDate.startsWith(state.month)?state.calendarDate:`${state.month}-01`,items=ledger().filter(t=>t.occurred_on===day),dayExpense=items.filter(t=>t.type==='expense').reduce((s,t)=>s+t.amount,0),dayIncome=items.filter(t=>t.type==='income').reduce((s,t)=>s+t.amount,0);
  return pageHeading('Kalender pengeluaran','Lihat tanggal yang paling banyak menyerap uang dan buka detail transaksi per hari.')+`<div class="calendar-page-grid"><section class="card calendar-main-card"><div class="calendar-title-row"><div><span class="mini-label">AKTIVITAS BULANAN</span><h2>${monthName(state.month)}</h2></div><input id="month" type="month" value="${state.month}"></div>${calendarGrid(state.month,false)}</section><aside class="card day-detail"><div class="day-detail-head"><div><span class="mini-label">DETAIL HARI</span><h2>${dateLabel(day)}</h2></div><div class="day-total"><span>Keluar</span><b class="red">${rupiah(dayExpense)}</b>${dayIncome?`<small class="green">Masuk ${rupiah(dayIncome)}</small>`:''}</div></div>${items.length?items.map(activityRow).join(''):empty('Tidak ada transaksi','Pilih tanggal lain atau tambahkan transaksi baru.')}</aside></div>`;
}
function calendarGrid(month,compact=false){
  const [year,mon]=month.split('-').map(Number),days=monthDays(month),offset=(new Date(year,mon-1,1).getDay()+6)%7;
  const daily={};
  for(const t of monthTransactions(month)){
    const d=Number(t.occurred_on.slice(-2));
    daily[d]??={expense:0,income:0};
    if(t.type==='expense')daily[d].expense+=t.amount;
    if(t.type==='income')daily[d].income+=t.amount;
  }
  const cells=[];for(let i=0;i<offset;i++)cells.push('<div class="calendar-cell blank"></div>');
  for(let d=1;d<=days;d++){
    const iso=`${month}-${String(d).padStart(2,'0')}`,info=daily[d]||{expense:0,income:0},selected=!compact&&state.calendarDate===iso,todayClass=iso===today();
    const level=info.expense===0?'':info.expense<100000?'l1':info.expense<500000?'l2':info.expense<1_000_000?'l3':'l4';
    cells.push(`<button class="calendar-cell ${level} ${selected?'selected':''} ${todayClass?'today':''}" data-calendar-date="${iso}" ${compact?'data-calendar-open="1"':''}><span class="day-number">${d}</span>${info.expense?`<b>${compactRupiah(info.expense).replace('Rp','')}</b>`:'<b>&nbsp;</b>'}${info.income?'<i></i>':''}</button>`);
  }
  return `<div class="calendar-weekdays"><span>SN</span><span>SL</span><span>RB</span><span>KM</span><span>JM</span><span>SB</span><span>MG</span></div><div class="calendar-grid ${compact?'compact':''}">${cells.join('')}</div><div class="calendar-caption"><span><i class="legend-dot low"></i>Rendah</span><span><i class="legend-dot high"></i>Tinggi</span><span><i class="income-dot"></i>Ada pemasukan</span></div>`;
}

function goalsPage(){
  return pageHeading('Goals keluarga','Mimpi besar terasa lebih dekat saat progresnya terlihat.','Tambah goal','goal')+`<div class="goal-grid">${state.goals.length?state.goals.map(goalCard).join(''):`<section class="card">${empty('Belum ada goal','Tambahkan dana darurat, rumah, pendidikan anak, liburan, atau target keluarga lainnya.')}<div style="text-align:center"><button class="btn btn-soft" data-modal="goal">＋ Tambah goal pertama</button></div></section>`}</div>`;
}
function goalCard(g){
  const pct=clamp(Math.round(g.current_amount/g.target_amount*100),0,100);
  return `<article class="goal-card"><div class="goal-top"><span class="goal-icon">${esc(g.icon||'🎯')}</span><div><button class="icon-btn" data-modal="edit-goal" data-id="${esc(g.id)}" aria-label="Ubah goal">✎</button><button class="icon-btn" data-delete-goal="${esc(g.id)}" aria-label="Hapus goal">✕</button></div></div><h2>${esc(g.name)}</h2>${g.target_date?`<p class="goal-date">▢ ${dateLabel(g.target_date)}</p>`:''}<div class="goal-progress"><div class="goal-ring" style="--p:${pct}"><span>${pct}%</span></div><div><b>${rupiah(g.current_amount)}</b><small>dari ${rupiah(g.target_amount)}</small></div></div><div class="goal-bar"><span style="width:${pct}%"></span></div></article>`;
}

function categoryBars(){
  const totals={};for(const t of monthTransactions())if(t.type==='expense')totals[t.category]=(totals[t.category]||0)+t.amount;
  const sorted=Object.entries(totals).sort((a,b)=>b[1]-a[1]).slice(0,6),max=sorted[0]?.[1]||1;
  return sorted.length?sorted.map(([name,value])=>`<div class="bar-row"><span>${esc(name)}</span><div class="bar-track"><div class="bar-fill" style="width:${Math.round(value/max*100)}%"></div></div><b>${rupiah(value)}</b></div>`).join(''):empty('Belum ada pengeluaran','Grafik muncul setelah Anda mencatat pengeluaran.');
}
function reportsPage(){
  const {income,expense}=stats(),runway=runwayMonths();
  return pageHeading('Laporan keuangan','Lihat arus kas, kategori pengeluaran, dan indikator dana aman setiap bulan.')+`<div class="report-filter"><label for="month">Pilih periode</label><input id="month" type="month" value="${state.month}"></div><div class="summary-grid"><div class="card total"><div class="stat-label">Selisih pemasukan dan pengeluaran</div><div class="stat-value">${rupiah(income-expense)}</div><div class="stat-foot">Transfer antar rekening tidak memengaruhi total ini</div></div><div class="card"><div class="stat-label">Pemasukan</div><div class="stat-value green">${rupiah(income)}</div></div><div class="card"><div class="stat-label">Pengeluaran</div><div class="stat-value red">${rupiah(expense)}</div></div></div><div class="split" style="margin-top:16px"><section class="card"><div class="section-title"><h2>Pengeluaran per kategori</h2></div>${categoryBars()}</section><section class="card"><div class="section-title"><h2>Dana aman</h2></div><div class="report-runway"><strong>${runway?runway.toFixed(1).replace('.',','):'—'}</strong><span>bulan</span></div><p class="muted-line">Saldo aktif dibagi rata-rata pengeluaran hingga tiga bulan terakhir. Ini indikator sederhana, bukan rekomendasi investasi.</p><div class="runway-meter"><span style="width:${clamp(runway/6*100,0,100)}%"></span></div></section></div>`;
}

function settingsPage(){
  const d=state.data,accountOptions=active().map(a=>`<option value="${esc(a.id)}">${esc(a.name)} · ${esc(a.holder)}</option>`).join('');
  const fontOptions=[['normal','Normal','100%'],['plus5','Default','105%'],['large115','Besar','115%']].map(([value,label,scale])=>`<button type="button" class="font-size-option ${state.fontSize===value?'active':''}" data-font-size-option="${value}" aria-pressed="${state.fontSize===value}"><span class="font-size-sample ${value}">Aa</span><b>${label}</b><small>${scale}</small></button>`).join('');
  return pageHeading('Pengaturan keluarga','Kelola tampilan, akses, akun, dan integrasi pencatatan cepat.')+emailSettingsPage()+`<section class="card"><h2>Diagnostik OurWallet</h2><p class="muted-line">Periksa koneksi, sesi, dan masalah pada formulir.</p><a class="btn btn-soft" href="/diagnostik.html">Buka Diagnostik</a></section><section class="card appearance-card"><div class="section-title"><div><span class="mini-label">TAMPILAN APLIKASI</span><h2>Ukuran tulisan</h2></div></div><p class="muted-line">Ukuran default hanya 5% lebih besar dari tampilan awal. Pilihan disimpan pada browser/perangkat ini.</p><div class="font-size-options">${fontOptions}</div><div class="font-preview"><span>Contoh tampilan</span><b>Ringkasan keuangan keluarga</b><small>Rp18.750.000 · pemasukan, pengeluaran, dan budget</small></div></section><div class="split settings-main-split"><section class="card"><h2>Anggota keluarga</h2><p class="muted-line">Setiap anggota masuk dengan akun Google masing-masing.</p>${d.members.map(u=>`<div class="activity-row"><span class="avatar">${esc(u.name[0].toUpperCase())}</span><div class="grow"><b>${esc(u.name)} ${u.role==='owner'?'· Pemilik':''}</b><small>${esc(u.email)}</small></div>${d.user.role==='owner'&&u.role!=='owner'?`<button type="button" class="btn btn-plain" data-remove-member="${esc(u.id)}">Keluarkan</button>`:''}</div>`).join('')}${d.user.role==='owner'?`<button class="btn btn-soft" id="make-invite" style="margin-top:16px">＋ Buat kode undangan</button> <button class="btn btn-plain" id="revoke-invites">Batalkan semua kode</button>${state.invite?`<div class="tip"><b>Kode: <span style="user-select:all">${esc(state.invite.code)}</span></b>Berlaku 24 jam, sekali pakai. Kirim hanya ke orang yang diundang.</div>`:''}`:''}</section><section class="card"><h2>Akun Anda</h2><p class="muted-line">${esc(d.user.email)}</p><button class="btn btn-plain" id="logout">Keluar dari aplikasi</button><div class="tip"><b>Privasi data</b>Seluruh catatan keluarga tersimpan di server aplikasi dan dapat dibuka anggota yang diberi akses.</div></section></div><section class="card" style="margin-top:16px"><h2>Shortcut iPhone & scan struk</h2><p class="muted-line">Shortcut memahami nama barang, makanan, brand, merchant, dan aktivitas. Contoh: <b>COSRX serum 180rb</b>, <b>nasi goreng 25rb</b>, <b>isi Pertamax 100rb</b>, <b>top up GoPay 50rb</b>, atau <b>tarik tunai 200rb</b>. Semua transaksi keluar dicatat dari rekening bank.</p><div class="field-group" style="max-width:420px"><label>Rekening default Shortcut</label><select id="shortcut-default-account"><option value="">Tanpa default</option>${accountOptions}</select></div><button class="btn btn-soft" id="make-shortcut-token" ${active().length?'':'disabled'}>Buat token iPhone</button><div id="shortcut-token-data">${shortcutTokenData()}</div></section>`;
}

function shortcutTokenData(){
  return `${state.shortcutToken?`<div class="tip"><b>Token hanya ditampilkan sekali.</b>${state.shortcutInstallUrl?`<p><a class="btn btn-soft" id="copy-shortcut-token" href="${esc(state.shortcutInstallUrl)}" target="_blank" rel="noopener">Salin token &amp; pasang Shortcut</a></p><ol><li>Tekan <b>Add Shortcut</b> (Tambah Pintasan).</li><li>Saat diminta token, tahan kolomnya lalu <b>Paste</b>.</li></ol>`:`<p style="overflow-wrap:anywhere;user-select:all">${esc(state.shortcutToken)}</p><button class="btn btn-plain" id="copy-shortcut-token">Salin token</button>`}</div>`:''}${state.shortcutTokens.map(t=>`<div class="activity-row"><div class="grow"><b>${esc(t.name)}</b><small>${t.account_name?`Default: ${esc(t.account_name)} · `:''}${esc(t.created_at)}</small></div><button class="btn btn-plain" data-revoke-shortcut="${esc(t.id)}">Cabut</button></div>`).join('')}`;
}

const pages={Beranda:dashboard,Transaksi:transactionsPage,Rekening:accountsPage,Budget:budgetPage,Kalender:calendarPage,Goals:goalsPage,Laporan:reportsPage,Pengaturan:settingsPage};

function dialog(){
  const type=state.modal.type;
  if(type==='delete-budget-scope'){
    const modal=state.modal,label=budgetOwnerLabel(modal.person),count=budgetPersonItems(modal.person).length;
    return `<div class="overlay"><div class="dialog" role="dialog" aria-modal="true" aria-labelledby="delete-budget-title"><header><div><h2 id="delete-budget-title">Hapus budget bulan ini?</h2><p>${esc(label)} · ${monthName(modal.month)}</p></div><button class="icon-btn" id="close-modal" type="button" aria-label="Tutup">✕</button></header><form id="modal-form"><p>${count} item budget untuk ${esc(label)} pada ${monthName(modal.month)} akan dihapus. Setelah itu Anda bisa memilih template yang benar.</p><p class="muted-line">Transaksi, pemasukan keluarga, budget scope lain, dan budget bulan lainnya tetap tersimpan.</p><footer><button class="btn btn-plain" type="button" id="cancel-modal">Batal</button><button class="btn btn-primary" type="submit">Ya, hapus budget</button></footer></form></div></div>`;
  }
  if(type==='budget-template'){
    const modal=state.modal,label=budgetOwnerLabel(modal.person);
    return `<div class="overlay"><div class="dialog" role="dialog" aria-modal="true" aria-labelledby="template-title"><header><div><h2 id="template-title">Pilih template budget</h2><p>${esc(label)} · ${monthName(modal.month)}</p></div><button class="icon-btn" id="close-modal" type="button" aria-label="Tutup">✕</button></header><form id="modal-form"><label class="template-option"><input type="radio" name="templateMode" value="default" checked><span><b>Template default</b><small>Gunakan susunan dan nominal contoh bawaan.</small></span></label><label class="template-option"><input type="radio" name="templateMode" value="previous"><span><b>Template editan bulan sebelumnya</b><small>Gunakan nama item, kategori, dan nominal yang sudah Anda atur.</small></span></label><div id="template-source-field" class="field-group" hidden><label for="template-source-month">Bulan sumber</label><input id="template-source-month" name="sourceMonth" type="month" value="${esc(modal.sourceMonth)}" max="${previousMonth(modal.month)}" required disabled><small>Pengaturan bulan sumber tetap tersimpan. Pemakaian mengikuti transaksi bulan tujuan.</small></div><footer><button class="btn btn-plain" type="button" id="cancel-modal">Batal</button><button class="btn btn-primary" type="submit">Terapkan template</button></footer></form></div></div>`;
  }

  if(type==='quick-add')return `<div class="overlay action-overlay"><div class="action-sheet"><div class="action-handle"></div><div class="action-sheet-head"><div><span class="mini-label">CATAT CEPAT</span><h2>Tambah aktivitas</h2></div><button class="icon-btn" id="close-modal">✕</button></div><div class="quick-action-list"><button data-quick-type="expense"><span class="quick-action-icon expense">↗</span><div><b>Pengeluaran</b><small>Belanja, makan, tagihan, dan lainnya</small></div></button><button data-quick-type="income"><span class="quick-action-icon income">↙</span><div><b>Pemasukan</b><small>Gaji, usaha, bonus, atau pemasukan lain</small></div></button><button data-quick-type="transfer"><span class="quick-action-icon transfer">⇄</span><div><b>Pindah saldo</b><small>Transfer antar rekening bank sendiri</small></div></button></div></div></div>`;
  if(type==='budget-usage'){
    const item=state.budgetItems.find(x=>x.id===state.modal.id),txs=item?budgetItemTransactions(item):[];
    return `<div class="overlay"><div class="dialog budget-usage-dialog" role="dialog" aria-modal="true"><header><div><h2>${esc(item?.label||'Pemakaian budget')}</h2><p>${item?`${esc(budgetOwnerLabel(item))} · ${esc(budgetItemCats(item).join(', '))}`:''}</p></div><button class="icon-btn" id="close-modal" type="button">✕</button></header><div class="budget-usage-list">${txs.length?txs.map(t=>`<div class="budget-usage-row"><div><b>${esc(t.title)}</b><small>${dateLabel(t.occurred_on)} · ${esc(accountById(t.account_id)?.name||'Rekening')} · ${esc(budgetOwnerLabel(t))}</small></div><strong>${rupiah(t.amount)}</strong></div>`).join(''):empty('Belum ada transaksi','Saat ada pengeluaran yang cocok, detailnya akan muncul otomatis di sini.')}</div><footer><button class="btn btn-primary" type="button" id="cancel-modal">Tutup</button></footer></div></div>`;
  }
  if(type==='budget-item'||type==='edit-budget-item'){
    const editing=type==='edit-budget-item',item=editing?state.budgetItems.find(x=>x.id===state.modal.id):null;
    const selectedCats=new Set(budgetItemCats(item||{}));
    const person=item?ownerKey(item):(state.modal.person||state.data.user.id),group=item?.group_name||state.modal.group||'primary',cadence=item?.cadence||'monthly';
    const memberOptions=`<option value="${FAMILY_BUDGET_PERSON}" ${person===FAMILY_BUDGET_PERSON?'selected':''}>Keluarga (bersama)</option>`+(state.data.members||[]).map(m=>`<option value="${esc(m.id)}" ${m.id===person?'selected':''}>${esc(m.name)}</option>`).join('');
    const categoryChecks=EXPENSE_CATEGORIES.map(c=>`<label class="budget-category-chip"><input type="checkbox" name="categories" value="${esc(c)}" ${selectedCats.has(c)?'checked':''}><span>${categoryIcon(c)} ${esc(c)}</span></label>`).join('');
    return `<div class="overlay"><div class="dialog budget-item-dialog" role="dialog" aria-modal="true"><header><div><h2>${editing?'Ubah item budget':'Tambah item budget'}</h2><p>Hubungkan satu budget dengan kategori transaksi agar pemakaian terhitung otomatis.</p></div><button class="icon-btn" id="close-modal" type="button">✕</button></header><form id="modal-form"><div class="form-grid"><div class="field-group"><label>Scope budget</label><select name="person" required>${memberOptions}</select></div><div class="field-group"><label>Kelompok</label><select name="group"><option value="primary" ${group==='primary'?'selected':''}>Primer</option><option value="secondary" ${group==='secondary'?'selected':''}>Sekunder</option><option value="saving" ${group==='saving'?'selected':''}>Saving</option><option value="debt" ${group==='debt'?'selected':''}>Debt / Cicilan</option></select></div></div><div class="field-group"><label>Nama budget</label><input name="label" value="${esc(item?.label||'')}" placeholder="Contoh: Jajan harian" required maxlength="70"></div><div class="form-grid"><div class="field-group"><label>Target minimum (Rp)</label><input name="targetMin" type="number" min="0" step="1" value="${item?.target_min||0}" required></div><div class="field-group"><label>Target maksimum (Rp)</label><input name="targetMax" type="number" min="0" step="1" value="${item?.target_max||0}" required></div></div><div class="field-group"><label>Periode target</label><select name="cadence"><option value="monthly" ${cadence==='monthly'?'selected':''}>Per bulan</option><option value="weekly" ${cadence==='weekly'?'selected':''}>Per minggu</option></select></div><div class="field-group"><label>Kategori transaksi yang dihitung</label><p class="muted-line">Boleh pilih lebih dari satu. Contoh Transportasi dapat mencakup BBM, Grab/Gojek, parkir, dan transportasi publik.</p><div class="budget-category-picker">${categoryChecks}</div></div><footer><button class="btn btn-plain" type="button" id="cancel-modal">Batal</button><button class="btn btn-primary" type="submit">${editing?'Simpan perubahan':'Tambah budget'}</button></footer></form></div></div>`;
  }
  const editAccount=type==='edit-account',account=editAccount?state.data.accounts.find(x=>x.id===state.modal.id):null;
  const editGoal=type==='edit-goal',goal=editGoal?state.goals.find(x=>x.id===state.modal.id):null;
  const editTransaction=type==='edit-transaction',tx=editTransaction?ledger().find(x=>x.id===state.modal.id):null;
  const transaction=['transaction','income','expense','transfer','edit-transaction'].includes(type),fixed=['income','expense','transfer'].includes(type)?type:null;
  const recurring=type==='recurring';
  const title=type==='account'?'Tambah rekening bank':editAccount?'Ubah rekening bank':type==='member'?'Tambah anggota':type==='goal'?'Tambah goal':editGoal?'Ubah goal':recurring?'Tambah jadwal berulang':editTransaction?'Edit transaksi':type==='transfer'?'Pindah saldo':type==='income'?'Catat pemasukan':type==='expense'?'Catat pengeluaran':'Catat transaksi';
  const accountFields=`<input type="hidden" name="kind" value="Rekening bank"><div class="field-group"><label>Nama rekening bank</label><input name="name" value="${esc(account?.name||'')}" placeholder="Contoh: BCA, Mandiri, BRI, BNI" required maxlength="70"></div><div class="field-group"><label>Pemilik</label><input name="holder" value="${esc(account?.holder||'')}" placeholder="Suami / Istri / Bersama" required></div>${editAccount?`<div class="field-group"><label>Saldo saat ini (Rp)</label><input type="number" name="balance" value="${Number(account?.balance||0)}" min="0" max="1000000000000" step="1" required><small class="category-suggestion">Jika nominal berubah, koreksi akan masuk histori audit saldo.</small></div><div class="field-group"><label>Alasan koreksi saldo (opsional)</label><textarea name="adjustmentNote" rows="2" maxlength="240" placeholder="Contoh: Menyesuaikan dengan saldo rekening koran"></textarea></div>`:`<div class="field-group"><label>Saldo awal (Rp)</label><input type="number" name="openingBalance" value="0" min="0" max="1000000000000" step="1" required></div>`}<p class="muted-line">Hanya rekening bank yang dicatat. GoPay, OVO, DANA, ShopeePay, dan tarik tunai dicatat sebagai pengeluaran dari rekening bank.</p>`;
  const selectedAccount=tx?.account_id||active()[0]?.id||'',selectedTo=tx?.to_account_id||'';
  const options=active().map(a=>`<option value="${esc(a.id)}" ${a.id===selectedAccount?'selected':''}>${esc(a.name)} (${esc(a.holder)}) · ${rupiah(a.balance)}</option>`).join('');
  const destinationOptions=active().map(a=>`<option value="${esc(a.id)}" ${a.id===selectedTo?'selected':''}>${esc(a.name)} (${esc(a.holder)})</option>`).join('');
  const txType=tx?.type||fixed||'expense',txOwner=tx?ownerKey(tx):state.data.user.id;
  const ownerOptions=`<option value="${FAMILY_BUDGET_PERSON}" ${txOwner===FAMILY_BUDGET_PERSON?'selected':''}>Keluarga (bersama)</option>`+(state.data.members||[]).map(m=>`<option value="${esc(m.id)}" ${m.id===txOwner?'selected':''}>${esc(m.name)}</option>`).join('');
  const transactionFields=`${fixed?`<input type="hidden" name="type" value="${fixed}">`:`<div class="field-group"><label>Jenis transaksi</label><select name="type" id="transaction-type"><option value="expense" ${txType==='expense'?'selected':''}>Pengeluaran</option><option value="income" ${txType==='income'?'selected':''}>Pemasukan</option><option value="transfer" ${txType==='transfer'?'selected':''}>Pindah saldo</option></select></div>`}<div class="field-group"><label>Keterangan</label><input id="transaction-title" name="title" placeholder="Contoh: nasi goreng, COSRX serum, isi Pertamax" value="${esc(tx?.title||(fixed==='transfer'?'Pindah saldo':''))}" required></div><div class="form-grid"><div class="field-group"><label>Nominal (Rp)</label><input name="amount" type="number" min="1" max="1000000000000" step="1" required placeholder="0" value="${tx?.amount||''}"></div><div class="field-group"><label>Tanggal</label><input name="date" type="date" value="${esc(tx?.occurred_on||today())}" required></div></div><div class="field-group"><label id="source-label">Rekening asal</label><select name="accountId" required>${options}</select></div><div class="field-group" id="destination-field"><label>Rekening tujuan</label><select name="toAccountId"><option value="">Pilih rekening tujuan</option>${destinationOptions}</select></div><div class="form-grid"><div class="field-group" id="category-field"><label>Kategori</label><select name="category" id="transaction-category" data-manual="${editTransaction?'1':'0'}">${categoryOptions(txType,tx?.category||'')}</select><small id="category-suggestion" class="category-suggestion">${editTransaction?'Kategori transaksi lama dipertahankan sampai Anda mengubahnya.':'Kategori akan dikenali otomatis dari keterangan.'}</small></div><div class="field-group"><label>Untuk siapa?</label><select name="person" required>${ownerOptions}</select><small class="category-suggestion">Identitas disimpan dengan ID anggota, sehingga perubahan nama tidak memutus relasi budget.</small></div></div><div class="field-group"><label>Catatan (opsional)</label><textarea name="note" rows="2" maxlength="500" placeholder="Tambahkan keterangan">${esc(tx?.note||'')}</textarea></div>`;
  const recurringFields=`<div class="form-grid"><div class="field-group"><label>Jenis</label><select name="type" id="transaction-type"><option value="expense">Pengeluaran / tagihan</option><option value="income">Pemasukan rutin</option><option value="transfer">Transfer / tabungan rutin</option></select></div><div class="field-group"><label>Tanggal setiap bulan</label><input name="dayOfMonth" type="number" min="1" max="31" value="${new Date().getDate()}" required></div></div><div class="field-group"><label>Nama jadwal</label><input id="transaction-title" name="title" placeholder="Contoh: Internet rumah" required maxlength="90"></div><div class="field-group"><label>Nominal (Rp)</label><input name="amount" type="number" min="1" max="1000000000000" step="1" required></div><div class="form-grid"><div class="field-group"><label>Mulai</label><input name="startDate" type="date" value="${today()}" required></div><div class="field-group"><label>Selesai (opsional)</label><input name="endDate" type="date"></div></div><div class="field-group"><label id="source-label">Rekening asal</label><select name="accountId" required>${options}</select></div><div class="field-group" id="destination-field"><label>Rekening tujuan</label><select name="toAccountId"><option value="">Pilih rekening tujuan</option>${destinationOptions}</select></div><div class="form-grid"><div class="field-group" id="category-field"><label>Kategori</label><select name="category" id="transaction-category">${categoryOptions('expense')}</select><small id="category-suggestion" class="category-suggestion">Kategori dapat dikenali otomatis dari nama jadwal.</small></div><div class="field-group"><label>Untuk siapa?</label><select name="person" required>${ownerOptions}</select></div></div><div class="field-group"><label>Catatan (opsional)</label><textarea name="note" rows="2" maxlength="500" placeholder="Contoh: Bayar sebelum tanggal 10"></textarea></div>`;
  const memberFields=`<div class="field-group"><label>Nama anggota</label><input name="name" required placeholder="Nama suami atau istri"></div><div class="field-group"><label>Email untuk masuk</label><input name="email" type="email" required placeholder="nama@email.com"></div><div class="field-group"><label>Kata sandi awal</label><input name="password" type="password" minlength="12" required autocomplete="new-password" placeholder="Minimal 12 karakter"></div><p class="muted-line">Sampaikan kata sandi awal secara pribadi kepada anggota tersebut.</p>`;
  const goalFields=`<div class="form-grid"><div class="field-group"><label>Ikon</label><select name="icon">${['🎯','🚨','🏠','🎓','✈️','🚗','💍','💻'].map(i=>`<option ${goal?.icon===i?'selected':''}>${i}</option>`).join('')}</select></div><div class="field-group"><label>Tanggal target</label><input name="targetDate" type="date" value="${esc(goal?.target_date||'')}"></div></div><div class="field-group"><label>Nama goal</label><input name="name" value="${esc(goal?.name||'')}" placeholder="Contoh: Dana Darurat" required maxlength="80"></div><div class="form-grid"><div class="field-group"><label>Target (Rp)</label><input name="targetAmount" type="number" min="1" step="1" value="${goal?.target_amount||''}" required></div><div class="field-group"><label>Sudah terkumpul (Rp)</label><input name="currentAmount" type="number" min="0" step="1" value="${goal?.current_amount||0}" required></div></div>`;
  const fields=transaction?transactionFields:recurring?recurringFields:type==='member'?memberFields:(type==='goal'||editGoal)?goalFields:accountFields;
  return `<div class="overlay"><div class="dialog" role="dialog" aria-modal="true" aria-label="${title}"><header><div><h2>${title}</h2><p>${transaction?'Perubahan akan menghitung ulang saldo rekening tanpa membuat transaksi duplikat.':recurring?'Jadwal bulanan akan membuat status Belum dibayar, Sudah dibayar, atau Terlambat secara otomatis.':editAccount||editGoal?'Perbarui informasi yang sudah tersimpan.':'Lengkapi informasi di bawah.'}</p></div><button class="icon-btn" id="close-modal" type="button" aria-label="Tutup">✕</button></header><form id="modal-form">${fields}<footer><button class="btn btn-plain" type="button" id="cancel-modal">Batal</button><button class="btn btn-primary" type="submit">Simpan</button></footer></form></div></div>`;
}

function updateTransactionFields(){
  const form=$('#modal-form');if(!form||!form.elements.type)return;
  const transfer=form.elements.type.value==='transfer';
  const destination=$('#destination-field'),category=$('#category-field'),source=$('#source-label');
  if(destination)destination.style.display=transfer?'block':'none';
  if(category)category.style.display=transfer?'none':'block';
  const categorySelect=$('#transaction-category');
  if(categorySelect&&!transfer){const previous=categorySelect.value;categorySelect.innerHTML=categoryOptions(form.elements.type.value,previous);}
  if(source)source.textContent=form.elements.type.value==='income'?'Rekening penerima':'Rekening asal';
  if(form.elements.toAccountId)form.elements.toAccountId.required=transfer;
}
async function submitModal(e){
  e.preventDefault();const form=e.currentTarget,button=form.querySelector('[type=submit]'),fd=new FormData(form),values=Object.fromEntries(fd);button.disabled=true;
  try{
    const type=state.modal.type;
    if(type==='delete-budget-scope'){
      const modal=state.modal;
      await request(`/budget-items?month=${encodeURIComponent(modal.month)}&person=${encodeURIComponent(modal.person)}`,'DELETE');
    }else if(type==='budget-template'){
      const modal=state.modal;
      if(values.templateMode==='previous'){
        if(!values.sourceMonth||values.sourceMonth>=modal.month)throw Error('Pilih bulan sumber sebelum bulan tujuan.');
        await request('/budget-copy','POST',{month:modal.month,sourceMonth:values.sourceMonth,person:modal.person});
      }else await request('/budget-template','POST',{month:modal.month,person:modal.person});
    }else if(type==='budget-item'||type==='edit-budget-item'){
      const payload={person:values.person,group:values.group,label:values.label,cadence:values.cadence,targetMin:Number(values.targetMin||0),targetMax:Number(values.targetMax||0),categories:fd.getAll('categories')};
      if(type==='budget-item')await request('/budget-items','POST',{month:state.month,...payload});else await request('/budget-items/'+state.modal.id,'PATCH',payload);
    }else if(type==='recurring'){
      values.amount=Number(values.amount);values.dayOfMonth=Number(values.dayOfMonth);
      if(values.type==='transfer'&&values.accountId===values.toAccountId)throw Error('Rekening asal dan tujuan harus berbeda.');
      const categorySelect=$('#transaction-category');
      if(values.type!=='transfer'&&categorySelect?.dataset.manual!=='1'&&values.title){
        const detected=await request('/categorize','POST',{text:values.title,type:values.type});values.category=detected.category;
      }
      await request('/recurring','POST',values);
    }else if(['transaction','income','expense','transfer','edit-transaction'].includes(type)){
      values.amount=Number(values.amount);
      if(values.type==='transfer'&&values.accountId===values.toAccountId)throw Error('Rekening asal dan tujuan harus berbeda.');
      const categorySelect=$('#transaction-category');
      if(values.type!=='transfer'&&categorySelect?.dataset.manual!=='1'&&values.title){
        const detected=await request('/categorize','POST',{text:values.title,type:values.type});
        values.category=detected.category;
      }
      if(type==='edit-transaction')await request('/transactions/'+state.modal.id,'PATCH',values);else await request('/transactions','POST',values);
    }else if(type==='member')await request('/members','POST',values);
    else if(type==='edit-account'){values.balance=Number(values.balance);await request('/accounts/'+state.modal.id,'PATCH',values);}
    else if(type==='goal'||type==='edit-goal'){
      const payload={name:values.name,icon:values.icon,targetDate:values.targetDate||'',targetAmount:Number(values.targetAmount),currentAmount:Number(values.currentAmount||0)};
      if(type==='goal')await request('/goals','POST',payload);else await request('/goals/'+state.modal.id,'PATCH',payload);
    }else{values.openingBalance=Number(values.openingBalance);await request('/accounts','POST',values);}
    state.modal=null;if(state.view==='Pengaturan')render();toast(type==='delete-budget-scope'?'Budget bulan pilihan berhasil dihapus.':'Perubahan berhasil disimpan.');await refresh();
  }catch(err){toast(err.message);}finally{button.disabled=false;}
}
async function deleteTransaction(id){if(!confirm('Hapus transaksi ini dari catatan?'))return;try{await request('/transactions/'+id,'DELETE');toast('Transaksi dihapus.');await refresh();}catch(e){toast(e.message);}}
async function payRecurring(id){const item=(state.recurringInstances||[]).find(x=>x.id===id),action=item?.type==='income'?'catat pemasukan ini':item?.type==='transfer'?'jalankan transfer ini':'tandai tagihan ini sudah dibayar';if(!confirm(`Lanjutkan untuk ${action} dan buat transaksi aktual?`))return;try{await request('/recurring/instances/'+id+'/pay','POST',{});toast(item?.type==='income'?'Pemasukan rutin berhasil dicatat.':item?.type==='transfer'?'Transfer rutin berhasil dicatat.':'Tagihan dibayar dan transaksi berhasil dibuat.');await refresh();}catch(e){toast(e.message);}}
async function skipRecurring(id){if(!confirm('Lewati tagihan periode ini tanpa membuat transaksi?'))return;try{await request('/recurring/instances/'+id+'/skip','POST',{});toast('Tagihan periode ini dilewati.');await loadRecurring();render();}catch(e){toast(e.message);}}
async function deleteRecurring(id){if(!confirm('Nonaktifkan jadwal berulang ini? Riwayat pembayaran tetap disimpan.'))return;try{await request('/recurring/'+id,'DELETE');toast('Jadwal berulang dinonaktifkan.');await loadRecurring();render();}catch(e){toast(e.message);}}
async function deleteGoal(id){if(!confirm('Hapus goal ini?'))return;try{await request('/goals/'+id,'DELETE');toast('Goal dihapus.');await refresh();}catch(e){toast(e.message);}}
async function archiveAccount(id){if(!confirm('Arsipkan rekening ini? Rekening dengan saldo tidak nol tidak dapat diarsipkan.'))return;try{await request('/accounts/'+id,'DELETE');toast('Rekening diarsipkan.');await refresh();}catch(e){toast(e.message);}}
async function deleteAccount(id){
  const account=state.data.accounts.find(a=>a.id===id);if(!account)return;
  const linked=ledger().filter(t=>t.account_id===id||t.to_account_id===id).length;
  const message=linked?`Hapus permanen ${account.name}? ${linked} transaksi yang memakai rekening ini juga akan dihapus. Tindakan ini tidak dapat dibatalkan.`:`Hapus permanen ${account.name}? Tindakan ini tidak dapat dibatalkan.`;
  if(!confirm(message))return;
  try{await request('/accounts/'+id+'?permanent=1','DELETE');toast('Rekening dihapus permanen.');await refresh();}catch(e){toast(e.message);}
}
async function copyAccount(id){try{await navigator.clipboard.writeText(id);toast('ID rekening disalin.');}catch{toast('Gagal menyalin ID rekening.');}}
function bindShortcutTokenEvents(){
  const copyShortcut=$('#copy-shortcut-token');if(copyShortcut)copyShortcut.onclick=copyShortcutToken;
  $$('[data-revoke-shortcut]').forEach(el=>el.onclick=()=>revokeShortcut(el.dataset.revokeShortcut));
}
async function loadShortcutTokens(){const result=await request('/shortcut/tokens');state.shortcutInstallUrl=result.installUrl||'';return result.tokens;}
async function createShortcutToken(){try{const accountId=$('#shortcut-default-account')?.value||'';const result=await request('/shortcut/tokens','POST',{name:'iPhone',accountId});state.shortcutToken=result.token;state.shortcutTokens=await loadShortcutTokens();const data=$('#shortcut-token-data');if(data){data.innerHTML=shortcutTokenData();bindShortcutTokenEvents();}}catch(e){toast(e.message);}}
async function copyShortcutToken(){try{await navigator.clipboard.writeText(state.shortcutToken);toast('Token disalin. Simpan hanya di iPhone Anda.');}catch{toast('Salin token secara manual.');}}
async function revokeShortcut(id){if(!confirm('Cabut akses Shortcut ini?'))return;try{await request('/shortcut/tokens/'+id,'DELETE');state.shortcutToken=null;state.shortcutTokens=await loadShortcutTokens();const data=$('#shortcut-token-data');if(data){data.innerHTML=shortcutTokenData();bindShortcutTokenEvents();}}catch(e){toast(e.message);}}

document.addEventListener('keydown',e=>{if(e.key==='Escape'){activeNativePicker=null;if(state.modal){state.modal=null;render();}}});
function refreshVisiblePage(){
 if(state.data&&!state.modal&&!state.monthLoading&&state.view!=='Pengaturan'&&document.visibilityState==='visible'&&!hasActiveControl()){
  refresh({notifyFeatureErrors:false}).catch(()=>{});
 }
}
window.addEventListener('focus',refreshVisiblePage);
setInterval(refreshVisiblePage,30000);


async function populateSettings(){
 const userId=state.data.user.id;
 const results=await Promise.allSettled([
  loadEmailSettings(),
  request('/shortcut/tokens'),
 ]);
 if(state.data?.user.id!==userId)return;
 const [email,shortcut]=results;
 if(shortcut.status==='fulfilled'){state.shortcutTokens=shortcut.value.tokens;state.shortcutInstallUrl=shortcut.value.installUrl||'';}
 if(state.view!=='Pengaturan')return;
 const emailData=$('#email-settings-data'),shortcutData=$('#shortcut-token-data');
 if(emailData?.isConnected&&email.status==='fulfilled'&&email.value
    &&!emailData.contains(document.activeElement)&&!emailData.contains(activeNativePicker))renderEmailSettingsData();
 if(shortcutData?.isConnected&&shortcut.status==='fulfilled'){
  shortcutData.innerHTML=shortcutTokenData();
  bindShortcutTokenEvents();
 }
 for(const result of results)if(result.status==='rejected')toast(result.reason.message);
}

let emailLoadGeneration=0,emailImportGeneration=0;
async function loadEmailSettings(){
 const generation=++emailLoadGeneration,userId=state.data?.user.id;
 const [integrations,rules]=await Promise.all([request('/email/integrations'),request('/email/rules')]);
 if(generation!==emailLoadGeneration||state.data?.user.id!==userId)return false;
 state.emailIntegrations=integrations.integrations;
 state.emailReviewIntegrationIds=(integrations.integrations||[]).filter(i=>!i.revoked&&i.active&&i.mode!=='auto').map(i=>i.id);
 state.emailRules=rules.rules||[];
 return true;
}
async function refreshEmailImports({append=false,filter=state.emailStatusFilter}={}){
 const generation=++emailImportGeneration,userId=state.data?.user.id;
 const params=new URLSearchParams();
 if(append&&state.emailBefore)params.set('before',state.emailBefore);
 if(filter)params.set('status',filter);
 try{
  const query=params.toString();
  const data=await request('/email/imports'+(query?'?'+query:''));
  if(generation!==emailImportGeneration||state.data?.user.id!==userId)return;
  state.emailStatusFilter=filter;
  state.emailImports=append?[...state.emailImports,...data.imports]:data.imports;
  state.emailCounts=data.counts||{};
  if(Array.isArray(data.reviewIntegrationIds))state.emailReviewIntegrationIds=data.reviewIntegrationIds;
  state.emailBefore=data.nextCursor;
  state.emailHasMore=data.hasMore;
  state.emailLoaded=true;
  state.emailImportError='';
 }catch(error){
  if(generation!==emailImportGeneration||state.data?.user.id!==userId)return;
  state.emailImportError=error.message;
 }
 renderEmailImportData();
}
function emailSettingsPage(){
 const options=emailAccountOptions();
 return `<section class="card email-settings"><h2>Otomasi Gmail · Bank</h2><p class="muted-line">Notifikasi myBCA, Debit Online BCA, dan Livin’ yang lolos pemeriksaan langsung dicatat otomatis ke Riwayat Transaksi.</p>
 <button type="button" class="btn btn-soft" data-view="Transaksi" data-transaction-section="email">Lihat antrean peninjauan</button>
 <form id="email-integration-form" class="email-form"><div class="field-group"><label for="email-provider">Bank pengirim</label><select id="email-provider" name="provider"><option value="bca">BCA (myBCA)</option><option value="mandiri">Mandiri (Livin’)</option></select></div><div class="field-group"><label for="email-account">Rekening di OurWallet</label><select id="email-account" name="accountId" required>${options}</select></div><div class="field-group"><label for="email-mask">Nomor rekening tersamar</label><input id="email-mask" name="accountMask" placeholder="Contoh: 1234****56" required autocomplete="off"><small>BCA: 1234****56 atau 1234xxxx56. Livin’: ****1234.</small></div><div class="field-group"><label for="email-mode">Mode pencatatan</label><select id="email-mode" name="mode"><option value="auto" selected>Otomatis langsung masuk transaksi</option><option value="review">Tinjau semua dahulu</option></select></div><button class="btn btn-soft" ${options?'':'disabled'}>Buat integrasi Gmail</button></form>
 <div id="email-settings-data">${emailSettingsData()}</div></section>`;
}
function emailAccountOptions(){
 return active().filter(a=>a.kind==='Rekening bank').map(a=>`<option value="${esc(a.id)}">${esc(a.name)} · ${esc(a.holder)}</option>`).join('');
}
// Disiapkan saat token dibuat agar tombol salin bisa langsung menulis ke clipboard.
async function gmailSetupFiles(){
 return Promise.all(['/gmail/Code.gs.txt','/gmail/appsscript.json'].map(async path=>{const response=await fetch(path,{cache:'no-store'});if(!response.ok)throw Error('Script belum bisa dimuat. Coba lagi.');return response.text();}));
}
function gmailSetupFor([code,manifest],token,provider){
 const config={OURWALLET_URL:location.origin,OURWALLET_TOKEN:token,OURWALLET_BANK:provider==='mandiri'?'mandiri':'bca'};
 return {script:`// Berisi token rahasia Anda. Jangan dibagikan.\nvar OW_CONFIG=${JSON.stringify(config)};\n\n${code}`,manifest};
}
function gmailSetupSteps(){
 if(!state.gmailSetup)return '';
 return `<p>Lebih mudah di laptop, pakai akun Gmail penerima email bank.</p><ol><li><a class="btn btn-soft" id="gmail-copy-script" href="https://script.new" target="_blank" rel="noopener">Salin script &amp; buka Apps Script</a><br>Hapus isi Code.gs, tempel, lalu simpan.</li><li><button type="button" class="btn btn-soft" id="gmail-copy-manifest">Salin appsscript.json</button><br>Di Project Settings, centang "Show appsscript.json", lalu ganti isinya dan simpan.</li><li>Di Editor, pilih fungsi <b>installBcaSync</b>, tekan <b>Run</b>, lalu izinkan.</li></ol>`;
}
function emailSettingsData(){
 return `${state.emailToken?`<div class="tip"><b>Integrasi dibuat. Pasang sekarang, tombol ini hanya tersedia sekali.</b>${gmailSetupSteps()}<button type="button" class="btn btn-plain" id="email-hide-token">Selesai, sembunyikan</button></div>`:''}
 ${state.emailIntegrations.map(i=>`<div class="activity-row"><div class="grow"><b>${esc(i.account_name||'Rekening tidak tersedia')} · ${i.provider==='mandiri'?'Livin’':'BCA'} · ${esc(i.account_mask)}</b><small>${i.revoked?'Token dicabut':i.active?'Aktif':'Dijeda'} · ${i.mode==='auto'?'Otomatis':'Tinjau dahulu'}</small>${emailSyncHealth(i)}</div>${!i.revoked?`<button type="button" class="btn btn-plain" data-email-toggle="${esc(i.id)}">${i.active?'Jeda':'Aktifkan'}</button><button type="button" class="btn btn-plain" data-email-mode="${esc(i.id)}">${i.mode==='auto'?'Ubah ke tinjau':'Ubah ke otomatis'}</button><button type="button" class="btn btn-plain" data-email-recipient="${esc(i.id)}" aria-pressed="${!!i.show_recipient}">${i.show_recipient?'Sembunyikan penerima di judul':'Tampilkan penerima di judul'}</button><button type="button" class="btn btn-plain" data-email-revoke="${esc(i.id)}">Cabut token</button>`:''}</div>`).join('')}
 <section class="email-rules"><h3>Aturan Otomasi</h3>
 ${state.emailRules.length?state.emailRules.map(rule=>`<div class="activity-row"><div class="grow"><b>${esc(rule.title)} · ${esc(rule.category)}</b><small>${esc(rule.match_label)} · ${esc(rule.account_name||'Rekening tidak tersedia')} · ${rule.max_amount?'Batas '+rupiah(rule.max_amount)+' · ':''}${rule.active&&rule.mode==='auto'?'Otomatis':'Menunggu mode otomatis'}</small></div><button type="button" class="btn btn-plain" data-email-delete-rule="${esc(rule.id)}">Hapus aturan</button></div>`).join(''):'<p class="muted-line">Saat meninjau email QRIS, Virtual Account, atau transfer BCA yang cocok, simpan keterangan dan kategori untuk transaksi berikutnya.</p>'}
 </section>`;
}
function emailTransferDetails(parsed){
 const details=parsed.transferDetails||parsed.paymentDetails;
 if(!details)return '';
 const fields={recipient:'Penerima',recipientBank:'Bank tujuan',remarks:'Berita',purpose:'Tujuan transaksi',service:'Layanan transfer',merchant:'Merchant',location:'Lokasi',product:'Produk',principal:'Nominal pembayaran',fee:'Biaya admin',total:'Total pembayaran'};
 return `<dl class="email-transfer-details">${Object.entries(fields).filter(([key])=>details[key]!=null).map(([key,label])=>`<div><dt>${label}</dt><dd>${typeof details[key]==='number'?rupiah(details[key]):esc(details[key])}</dd></div>`).join('')}</dl>`;
}
function postedEmailActions(event){
 if(event.status!=='posted'||!event.transaction_title)return '';
 const id=esc(event.id),parsed=event.parsed;
 const canRemember=parsed.ruleMatch&&event.transaction_type==='expense'&&Boolean(event.transaction_category);
 const cap=parsed.ruleMatch?.kind==='bank-transfer';
 return `<button type="button" class="btn btn-plain" data-email-description="${id}">Perbarui dari email</button>
 ${canRemember?`<form class="email-form" data-email-posted-rule="${id}">
  ${cap?`<div class="field-group"><label>Batas otomatis penerima (rupiah)<input name="maxAmount" type="number" min="${esc(Math.max(event.transaction_amount,parsed.amount))}" max="1000000000000" step="1" required></label></div>`:''}
  <button class="btn btn-soft">Simpan aturan dari pengeluaran ini</button>
 </form>`:''}`;
}
function pendingReviewIntegrationIds(){
 return Array.isArray(state.emailReviewIntegrationIds)?state.emailReviewIntegrationIds:(state.emailIntegrations||[]).filter(i=>!i.revoked&&i.active&&i.mode!=='auto').map(i=>i.id);
}
function emailImportData(options=emailAccountOptions()){
 const statusNames={review:'Perlu ditinjau',posted:'Tercatat',rejected:'Ditolak',ignored:'Diabaikan'};
 const reviewIntegrations=pendingReviewIntegrationIds();
 const reviewCount=state.emailCounts.review||0;
 return `<div class="section-title"><h3>Riwayat email</h3><div>${reviewCount?`<button type="button" class="btn btn-soft" id="email-approve-all">Catat semua (${reviewCount})</button> `:''}<button type="button" class="btn btn-soft" id="email-reload">Muat ulang</button></div></div>${reviewIntegrations.length?`<div class="tip"><b>${reviewIntegrations.length} integrasi email masih memakai mode tinjau.</b> <button type="button" class="btn btn-soft" id="email-enable-auto">Aktifkan otomatis semua</button></div>`:''}<div class="email-summary"><b>${reviewCount} perlu ditinjau</b><span>${state.emailCounts.posted||0} tercatat</span><span>${state.emailCounts.rejected||0} ditolak</span><span>${state.emailCounts.ignored||0} diabaikan</span></div><div class="field-group"><label for="email-status-filter">Tampilkan email</label><select id="email-status-filter">${[['','Semua status'],['review','Perlu ditinjau'],['posted','Tercatat'],['rejected','Ditolak'],['ignored','Diabaikan']].map(([value,label])=>`<option value="${value}" ${state.emailStatusFilter===value?'selected':''}>${label}</option>`).join('')}</select></div><p class="muted-line">Email yang lolos pemeriksaan dicatat otomatis ke Riwayat Transaksi saat mode otomatis aktif. Antrean tinjauan hanya muncul jika ada data belum lengkap atau potensi catatan ganda. Riwayat menampilkan 50 email per halaman.</p>
 ${state.emailImportError?`<p role="alert">Gagal memuat email. ${esc(state.emailImportError)}</p>`:''}
 ${!state.emailLoaded?(state.emailImportError?'':'<p role="status">Memuat impor email…</p>'):!state.emailImports.length?'<p>Belum ada email pada filter ini.</p>':''}
 ${state.emailImports.map(e=>{const p=e.parsed,canRemember=Boolean(p.ruleMatch),transferRule=p.ruleMatch?.kind==='bank-transfer';return `<details class="email-import"><summary><b>${esc(e.transaction_title||p.title)}</b> · ${(e.transaction_amount??p.amount)?rupiah(e.transaction_amount??p.amount):'Nominal belum terbaca'} · ${esc(statusNames[e.status]||e.status)}</summary><p>${esc(e.account_name||'Rekening tidak tersedia')} · ${esc(p.date||'Tanggal belum terbaca')} · ${esc(p.kind||'Jenis belum terbaca')}${e.transaction_category?' · '+esc(e.transaction_category):''}</p><p class="muted-line">Referensi: ${esc(p.reference||'—')} · Sumber: ${esc(p.mask||'—')}</p>${emailTransferDetails(p)}${!p.date&&p.receivedDate?`<p class="muted-line">Tanggal diterima Gmail (WIB) ${esc(p.receivedDate)}. Cocokkan tanggal transaksi di email sebelum mengisi.</p>`:''}${p.transferPrincipal?`<p class="muted-line">Nominal transfer ${rupiah(p.transferPrincipal)} · ${Number.isSafeInteger(p.transferFee)?'Biaya admin '+rupiah(p.transferFee):'Biaya admin belum terkonfirmasi'}</p>`:''}${e.reason?`<p role="status">${esc(e.reason)}</p>`:''}${e.status==='review'?`<form class="email-review email-form" data-email-approve="${esc(e.id)}" data-transfer-principal="${esc(p.transferPrincipal||'')}" data-transfer-debit="${esc(p.amount||'')}"><div class="field-group"><label>Jenis<select name="type" required><option value="">Pilih jenis</option><option value="expense" ${p.type==='expense'||canRemember?'selected':''}>Pengeluaran</option><option value="income" ${p.type==='income'?'selected':''}>Pemasukan</option><option value="transfer">Transfer antarrekening sendiri</option></select></label></div><div class="field-group"><label>Nominal (rupiah bulat)<input name="amount" type="number" min="1" max="1000000000000" step="1" required value="${esc(p.amount||'')}"></label></div><div class="field-group"><label>Tanggal<input name="date" type="date" required value="${esc(p.date)}"></label></div><div class="field-group"><label>Keterangan<input name="title" maxlength="90" required value="${esc(p.title)}"></label></div><div class="field-group"><label>Kategori (kosongkan untuk otomatis)<input name="category" maxlength="50" list="email-expense-categories"></label>${e.categorySuggestion&&e.categorySuggestion!=='Lainnya'?`<small>Saran dari keterangan email: ${esc(e.categorySuggestion)}</small>`: ''}</div><div class="field-group"><label>Tujuan untuk transfer<select name="toAccountId"><option value="">Pilih jika transfer</option>${options}</select></label></div><button class="btn btn-soft">Setujui dan catat</button>
 ${transferRule?`<div class="field-group"><label>Batas otomatis penerima (rupiah)<input name="maxAmount" type="number" min="1" max="1000000000000" step="1" placeholder="${esc(p.amount||'')}"></label><small>Isi saat menyimpan aturan. Nominal di atas batas ini masuk tinjauan.</small></div>`:''}
 ${canRemember?`<button class="btn btn-soft" type="submit" name="rememberRule" value="1">Simpan aturan dan catat</button>`:''}<button type="button" class="btn btn-plain" data-email-reject="${esc(e.id)}">Tolak</button></form>`:postedEmailActions(e)}</details>`}).join('')}
 ${state.emailHasMore?'<button type="button" class="btn btn-soft" id="email-more">Muat email sebelumnya</button>':''}`;
}
function renderEmailSettingsData(){
 const data=$('#email-settings-data');
 if(!data)return;
 data.innerHTML=emailSettingsData();
 bindEmailEvents();
}
function renderEmailImportData(){
 const count=$('#email-review-count'),data=$('#email-import-data');
 if(count){
  count.textContent=state.emailCounts.review||0;
  count.hidden=!state.emailCounts.review;
 }
 if(!data)return;
 recordDebug({kind:'ui',view:state.view,action:'riwayat email diperbarui',control:debugControls.has(document.activeElement?.id)?document.activeElement.id:undefined});
 data.innerHTML=emailImportData();
 bindEmailEvents();
}
function bindEmailEvents(){
 const action=fn=>async e=>{e?.preventDefault();const target=e?.currentTarget;const buttons=target?.tagName==='FORM'?[...target.querySelectorAll('button:not([type]), button[type=submit]')]:target?[target]:[];const enabled=buttons.filter(button=>!button.disabled);enabled.forEach(button=>button.disabled=true);try{await fn(e);}catch(err){toast(err.message);}finally{enabled.forEach(button=>button.disabled=false);}};
 const form=$('#email-integration-form');if(form)form.onsubmit=action(async()=>{const d=Object.fromEntries(new FormData(form));const files=await gmailSetupFiles();const result=await request('/email/integrations','POST',d);state.gmailSetup=gmailSetupFor(files,result.token,d.provider);state.emailToken=result.token;if(form.isConnected)form.reset();renderEmailSettingsData();if(await loadEmailSettings())renderEmailSettingsData();});
 const filter=$('#email-status-filter');if(filter)filter.onchange=action(async()=>{await refreshEmailImports({filter:filter.value});});
 const reload=$('#email-reload');if(reload)reload.onclick=action(()=>refreshEmailImports());
 const approveAll=$('#email-approve-all');if(approveAll)approveAll.onclick=action(async()=>{
  const result=await request('/email/imports/approve-all','POST',{});
  await refreshEmailImports();
  await refresh();
  toast(result.posted&&result.skipped?`${result.posted} transaksi dicatat, ${result.skipped} masih perlu ditinjau.`:result.posted?`${result.posted} transaksi dicatat ke Riwayat Transaksi.`:'Belum ada antrean yang bisa dicatat otomatis. Periksa nominal, tanggal, atau saldo rekening.');
 });
 const enableAuto=$('#email-enable-auto');if(enableAuto)enableAuto.onclick=action(async()=>{
  for(const id of pendingReviewIntegrationIds())await request('/email/integrations/'+id,'PATCH',{mode:'auto'});
  const result=state.emailCounts.review?await request('/email/imports/approve-all','POST',{}):{posted:0,skipped:0};
  await refreshEmailImports();
  await refresh();
  toast(result.posted?`Mode otomatis aktif dan ${result.posted} transaksi dicatat.`:'Mode otomatis aktif untuk semua integrasi.');
 });
 const more=$('#email-more');if(more)more.onclick=action(()=>refreshEmailImports({append:true}));
 for(const [selector,key,message] of [['#gmail-copy-script','script','Script disalin. Tempel di Code.gs.'],['#gmail-copy-manifest','manifest','Manifest disalin. Tempel di appsscript.json.']]){
  const button=$(selector);if(button)button.onclick=()=>{navigator.clipboard.writeText(state.gmailSetup[key]).then(()=>toast(message),()=>toast('Gagal menyalin. Coba tekan lagi.'));};
 }
 const hide=$('#email-hide-token');if(hide)hide.onclick=()=>{state.emailToken=null;renderEmailSettingsData();};
 $$('[data-email-toggle],[data-email-mode],[data-email-revoke],[data-email-recipient]').forEach(el=>el.onclick=action(async()=>{
  const id=el.dataset.emailToggle||el.dataset.emailMode||el.dataset.emailRevoke||el.dataset.emailRecipient,i=state.emailIntegrations.find(x=>x.id===id);if(!i)return;
  if(el.dataset.emailRevoke){if(!confirm('Cabut token Gmail ini? Script tidak akan dapat mengirim email lagi.'))return;await request('/email/integrations/'+id,'DELETE');state.emailToken=null;}
  else {
   const changes=el.dataset.emailRecipient?{showRecipient:i.show_recipient?0:1}:
    el.dataset.emailMode?{mode:i.mode==='auto'?'review':'auto'}:{active:i.active?0:1};
   await request('/email/integrations/'+id,'PATCH',changes);
  }
  if(await loadEmailSettings())renderEmailSettingsData();
 }));
 $$('[data-email-delete-rule]').forEach(el=>el.onclick=action(async()=>{
  if(!confirm('Hapus aturan untuk transaksi berikutnya?'))return;
  await request('/email/rules/'+el.dataset.emailDeleteRule,'DELETE');
  if(await loadEmailSettings())renderEmailSettingsData();
 }));
 $$('[data-email-approve]').forEach(el=>{
  if(el.dataset.transferPrincipal){
   const {type,amount}=el.elements;
   type.onchange=()=>{
    if(!amount.value||[el.dataset.transferDebit,el.dataset.transferPrincipal].includes(amount.value)){
     amount.value=type.value==='transfer'?el.dataset.transferPrincipal:el.dataset.transferDebit;
    }
   };
  }
  const remember=el.querySelector('[name="rememberRule"]');
  if(remember){
   const {type}=el.elements,previous=type.onchange;
   type.onchange=()=>{
    previous?.();
    remember.disabled=type.value!=='expense';
   };
  }
  el.onsubmit=action(async event=>{
   const d=Object.fromEntries(new FormData(el));
   d.amount=Number(d.amount);
   d.rememberRule=event.submitter?.name==='rememberRule';
   const result=await request('/email/imports/'+el.dataset.emailApprove+'/approve','POST',d);
   await refreshEmailImports();
   await refresh();
   toast(result.ruleSaved?'Transaksi dan aturan disimpan.':d.rememberRule?'Transaksi tercatat. Aturan belum tersimpan atau sudah ada.':'Hasil peninjauan disimpan.');
  });
 });
 $$('[data-email-posted-rule]').forEach(el=>el.onsubmit=action(async()=>{
  const values=Object.fromEntries(new FormData(el));
  const result=await request('/email/imports/'+el.dataset.emailPostedRule+'/approve','POST',{...values,rememberRule:true});
  toast(result.ruleSaved?'Aturan untuk transaksi berikutnya disimpan.':'Aturan belum tersimpan atau aturan lain sudah berlaku.');
 }));
 $$('[data-email-description]').forEach(el=>el.onclick=action(async()=>{
  const path='/email/imports/'+el.dataset.emailDescription+'/description';
  const {current,suggested,revision}=await request(path);
  const format=details=>[details.title,details.category,details.note].filter(Boolean).join('\n');
  const before=format(current),after=format(suggested);
  if(before===after){toast('Rincian transaksi sudah sesuai.');return;}
  if(!confirm('Rincian saat ini\n'+before+'\n\nSaran dari email\n'+after+'\n\nTerapkan perubahan?'))return;
  await request(path,'POST',{revision});
  await refreshEmailImports();
  await refresh();
  toast('Rincian transaksi diperbarui.');
 }));
 $$('[data-email-reject]').forEach(el=>el.onclick=action(async()=>{if(!confirm('Tolak email ini tanpa mencatat transaksi?'))return;await request('/email/imports/'+el.dataset.emailReject+'/reject','POST',{});await refreshEmailImports();}));
}

function emailSyncHealth(i){
 if(i.revoked)return '<small>Token telah dicabut.</small>';
 if(i.active===0)return '<small>Sinkronisasi dijeda.</small>';
 const labels={gmail_error:'Akses Gmail gagal. Periksa izin, kuota, atau koneksi.',wallet_error:'Pengiriman ke OurWallet gagal. Periksa URL, token, dan deployment.',invalid_message:'Ada email yang perlu diperiksa di label OurWallet-Error pada Gmail.',label_error:'Penandaan email gagal. Pengiriman ulang dilindungi pemeriksaan duplikat.',time_budget:'Batch dibatasi waktu; sisanya dilanjutkan pada jadwal berikutnya.',configuration_error:'Pengaturan Apps Script belum lengkap.'};
 if(!i.last_attempt)return '<small class="email-sync-warning">Belum ada laporan sinkronisasi. Pasang atau perbarui Apps Script.</small>';
 const stale=Date.now()-Date.parse(i.last_attempt)>20*60*1000;
 const stamp=v=>v?new Date(v).toLocaleString('id-ID'):'Belum ada';
 let unknown=[];
 try{unknown=Object.entries(JSON.parse(i.unknown_labels||'{}'));}catch{}
 const unknownSummary=unknown.length?`<small>Label belum dikenali: ${unknown.map(([label,count])=>esc(label)+' ('+Number(count)+')').join(', ')}.</small>`:'';
 return `<small class="${i.last_error||stale?'email-sync-warning':'email-sync-ok'}">${i.last_error?esc(labels[i.last_error]||'Sinkronisasi belum lengkap.'):stale?'Laporan sinkronisasi lebih dari 20 menit. Periksa jadwal Apps Script.':'Laporan terakhir tanpa error.'}</small><small>Laporan: ${esc(stamp(i.last_attempt))} · Berhasil: ${esc(stamp(i.last_success))}</small><small>Batch terakhir: ${Number(i.processed)||0} diterima, ${Number(i.failed)||0} kendala. Taksiran antrean: ${Number(i.backlog)||0}.</small>${unknownSummary}`;
}

boot();
