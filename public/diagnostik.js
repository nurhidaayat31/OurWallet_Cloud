const $ = id => document.getElementById(id);
const traceKey = 'ourwallet-debug-events';
const traceLabels = {
  '/api/state':'Data utama', '/api/status':'Status akun', '/api/health':'Worker dan database',
  '/api/login':'Login', '/api/setup':'Penyiapan', '/api/email/integrations':'Integrasi Gmail',
  '/api/email/imports':'Riwayat email', '/api/budget':'Budget', '/api/budget-items':'Item budget',
  '/api/goals':'Goals', '/api/recurring':'Jadwal berulang', '/api/shortcut/tokens':'Shortcut',
};
const traceControls = new Set(['email-mask','email-account','email-mode','email-status-filter','search','tx-type','tx-account','tx-category','month','budget-default-scope','shortcut-default-account']);
const traceActions = new Set(['fokus','keluar fokus','klik','ketik','ubah pilihan','halaman digambar ulang','riwayat email diperbarui']);
const traceViews = new Set(['Beranda','Transaksi','Rekening','Budget','Kalender','Goals','Laporan','Pengaturan']);
const results = [];
let checkedAt = '';

function safeTrace(){
  try{
    const events = JSON.parse(sessionStorage.getItem(traceKey)||'[]');
    if(!Array.isArray(events))return [];
    return events.slice(-40).flatMap(event=>{
      if(!event||!Number.isFinite(event.at)||Date.now()-event.at>30*60*1000)return [];
      const time = new Date(event.at).toLocaleTimeString('id-ID');
      if(event.kind==='api'&&Object.hasOwn(traceLabels,event.path)&&Number.isInteger(event.ms)&&event.ms>=0){
        const status = Number.isInteger(event.status)&&event.status>=100&&event.status<=599?String(event.status):'tanpa respons';
        const code = /^[a-f0-9]{8}$/i.test(event.code||'')?' · kode '+event.code:'';
        return [time+' · '+traceLabels[event.path]+' · '+status+' · '+event.ms+' ms'+code];
      }
      if(event.kind==='ui'&&traceActions.has(event.action)&&traceViews.has(event.view)){
        const control = traceControls.has(event.control)?' · '+event.control:'';
        return [time+' · '+event.view+' · '+event.action+control];
      }
      return [];
    });
  }catch{return [];}
}

function diagnose(id,response,value){
  if((id==='state'||id==='email')&&response.status===401){
    return ['warning','Perlu login','Sesi pada tab ini kosong atau sudah berakhir.'];
  }
  if(!response.ok){
    const code = typeof value?.error==='string'?value.error.match(/\bKode:\s*([a-f0-9]{8})\b/i)?.[1]:'';
    if(code)return ['error','Error di server','Cari kode '+code+' di log Cloudflare.'];
    if(response.status===503&&value?.error?.includes?.('Turso belum dikonfigurasi')){
      return ['error','Konfigurasi database belum lengkap','Periksa TURSO_DATABASE_URL dan TURSO_AUTH_TOKEN pada Worker.'];
    }
    if(response.status===503&&value?.error?.includes?.('SESSION_SECRET')){
      return ['error','Konfigurasi sesi belum lengkap','Periksa SESSION_SECRET pada Worker.'];
    }
    return ['error','Permintaan gagal','Cek status HTTP dan Ray ID di log Cloudflare.'];
  }
  if(id==='health'&&value?.database==='connected'&&value.ok===true)return ['ok','Terhubung','Worker berhasil mengakses database.'];
  if(id==='status'&&typeof value?.setup==='boolean'){
    return value.setup?['warning','Penyiapan diperlukan','Worker melaporkan bahwa ruang keluarga perlu disiapkan.']:['ok','Akun tersedia','OurWallet siap menampilkan login.'];
  }
  if(id==='state'&&value?.user&&Array.isArray(value.accounts))return ['ok','Sesi aktif','Data utama berhasil dimuat.'];
  if(id==='email'&&Array.isArray(value?.integrations)){
    const active = value.integrations.filter(item=>item?.active&&!item.revoked);
    if(!active.length)return ['warning','Belum aktif','Belum ada integrasi Gmail bank aktif pada akun ini.'];
    if(active.some(item=>item.last_error))return ['warning','Sinkronisasi melaporkan kendala','Buka Pengaturan → Otomasi Gmail · Bank untuk melihat rinciannya.'];
    if(active.some(item=>!Number.isFinite(Date.parse(item.last_attempt))||Date.now()-Date.parse(item.last_attempt)>20*60*1000)){
      return ['warning','Belum ada laporan terbaru','Cek trigger dan Executions di Google Apps Script.'];
    }
    return ['ok','Integrasi aktif','OurWallet menerima laporan sinkronisasi terbaru.'];
  }
  return ['error','Respons tidak sesuai','Worker mengembalikan format yang berbeda dari yang diharapkan OurWallet.'];
}

async function probe(id,label,path,inspect){
  const start = performance.now();
  const signal = AbortSignal.timeout(20000);
  let response;
  try{
    response = await fetch(path,{credentials:'same-origin',cache:'no-store',signal});
    const contentType = response.headers.get('content-type')||'';
    const [result,headline,detail] = inspect
      ? await inspect(response,contentType)
      : diagnose(id,response,contentType.includes('json')?await response.json():null);
    const ray = response.headers.get('cf-ray')||'';
    return {id,label,path,result,headline,detail,status:response.status,ms:Math.round(performance.now()-start),ray:/^[a-z0-9-]{1,45}$/i.test(ray)?ray:''};
  }catch{
    return {id,label,path,result:'error',headline:signal.aborted?'Melebihi 20 detik':response?'Respons tidak terbaca':'Koneksi gagal',
      detail:signal.aborted?'Ulangi pemeriksaan dan bandingkan dengan log Worker.':'Periksa koneksi atau respons Worker.',
      status:response?.status||0,ms:Math.round(performance.now()-start),ray:''};
  }
}

async function checkVersion(){
  let version;
  const page = await probe('assets','Halaman utama','/',async(response,contentType)=>{
    if(!response.ok||!contentType.includes('text/html'))return ['error','Halaman utama gagal','Periksa deployment aset Cloudflare.'];
    version = (await response.text()).match(/src=["']\/app\.js\?v=(\d+\.\d+\.\d+)["']/)?.[1];
    if(!version)return ['error','Versi aset tidak terbaca','Halaman utama tidak menautkan JavaScript OurWallet yang diharapkan.'];
    return ['ok','Versi '+version,'Halaman utama dapat diakses.'];
  });
  showResult(page);
  if(page.result!=='ok')return;
  showResult(await probe('script','JavaScript','/app.js?v='+version,async(asset,mime)=>{
    if(!asset.ok||!/(?:java|ecma)script/i.test(mime))return ['error','JavaScript gagal dimuat','Periksa deployment aset Cloudflare.'];
    return ['ok','JavaScript tersedia','Aset utama dapat diakses.'];
  }));
}

function buildReport(){
  const lines = ['OurWallet · Laporan diagnostik','Waktu: '+checkedAt,''];
  for(const row of results){
    lines.push(row.label+' ['+row.path+'] · '+row.headline+(row.status?' · HTTP '+row.status:'')+' · '+row.ms+' ms');
    lines.push(row.detail+(row.ray?' · Ray ID '+row.ray:''));
  }
  const trace = safeTrace();
  if(trace.length)lines.push('','Rekaman dari halaman utama',...trace);
  return lines.join('\n');
}

function showResult(row){
  results.push(row);
  const item = document.createElement('li');
  item.dataset.result = row.result;
  const name = document.createElement('strong');
  name.textContent = row.label+' · ';
  const status = document.createElement('span');
  status.className = 'result-status';
  status.textContent = row.headline;
  const detail = document.createElement('p');
  detail.textContent = row.detail+' '+(row.status?'HTTP '+row.status+' · ':'')+row.ms+' ms.';
  item.append(name,status,detail);
  $('results').append(item);
}

async function runChecks(){
  $('run').disabled = true;
  $('copy').disabled = true;
  $('report-details').hidden = true;
  $('results').replaceChildren();
  results.length = 0;
  checkedAt = new Date().toLocaleString('id-ID');
  $('progress').textContent = 'Memeriksa halaman dan server…';
  try{
    const month = new Date().toLocaleDateString('en-CA').slice(0,7);
    await Promise.all([
      checkVersion(),
      probe('health','Worker dan database','/api/health').then(showResult),
      probe('status','Status akun','/api/status').then(showResult),
      (async()=>{
        const state = await probe('state','Sesi dan data utama','/api/state?month='+month);
        showResult(state);
        if(state.result==='ok')showResult(await probe('email','Integrasi Gmail bank','/api/email/integrations'));
      })(),
    ]);
    const errors = results.filter(row=>row.result==='error').length;
    $('progress').textContent = errors?errors+' pemeriksaan gagal. Lihat hasil di bawah.':'Pemeriksaan selesai.';
    $('report-details').hidden = false;
    $('report').textContent = buildReport();
    $('copy').disabled = false;
  }catch{
    $('progress').textContent = 'Pemeriksaan tidak selesai. Pilih Periksa ulang.';
  }finally{
    $('run').disabled = false;
  }
}

$('run').addEventListener('click',runChecks);
$('copy').addEventListener('click',async()=>{
  const report = buildReport();
  try{
    await navigator.clipboard.writeText(report);
    $('progress').textContent = 'Laporan tersalin.';
  }catch{
    $('report-details').open = true;
    $('report').textContent = report;
    $('progress').textContent = 'Pilih dan salin laporan teks di bawah.';
  }
});
$('test-input').addEventListener('input',()=>{
  $('input-status').textContent = 'Kolom menerima input. Jumlah karakter: '+$('test-input').value.length+'.';
});
$('test-select').addEventListener('change',()=>{
  $('input-status').textContent = 'Dropdown menerima perubahan pilihan.';
});
$('start-trace').addEventListener('click',()=>{
  try{sessionStorage.removeItem(traceKey);}catch{}
});
$('clear').addEventListener('click',()=>{
  try{sessionStorage.removeItem(traceKey);}catch{}
  if(checkedAt)$('report').textContent = buildReport();
  $('input-status').textContent = 'Rekaman interaksi dihapus.';
});

runChecks();
