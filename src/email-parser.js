const labels = {
 status: ['Status'],
 date: ['Tanggal Transaksi', 'Transaction Date'],
 kind: ['Jenis Transaksi', 'Jenis Transfer', 'Transfer Type', 'Transaction Type'],
 merchant: ['Pembayaran Ke', 'Payment To'],
 source: ['Sumber Dana', 'Dari Rekening', 'Source of Fund'],
 product: ['Nama Perusahaan/Produk', 'Company/Product Name'],
 totalPayment: ['Total Bayar', 'Total Payment'],
 totalTransfer: ['Total Transfer'],
 payAmount: ['Nominal Bayar', 'Pay Amount'],
 amount: ['Nominal', 'Jumlah', 'Amount'],
 fee: ['Biaya Admin', 'Biaya', 'Biaya Transaksi', 'Admin Fee', 'Fee'],
 sourceCurrency: ['Mata Uang Asal', 'Source Currency'],
 destinationCurrency: ['Mata Uang Tujuan', 'Destination Currency'],
 destinationAmount: ['Nominal Tujuan', 'Destination Amount'],
 reference: ['Nomor Referensi', 'Reference No.', 'No. Ref', 'No. Ref.', 'No. Referensi'],
 recipient: ['Nama Penerima', 'Beneficiary Name', 'Nama Rekening Tujuan'],
 recipientBank: ['Bank Tujuan', 'Beneficiary Bank', 'Destination Bank', 'Nama Bank Tujuan'],
 remarks: ['Berita', 'Remarks'],
 purpose: ['Tujuan Transaksi', 'Transaction Purpose'],
 service: ['Layanan Transfer', 'Transfer Method'],
 recipientAccount: ['No. Rekening Tujuan', 'Nomor Rekening Tujuan', 'Rekening Tujuan', 'Beneficiary Account No.'],
 location: ['Lokasi Merchant','Merchant Location','Lokasi'],
 appendix: ['No. Handphone','Kode ATM','No. BCA Virtual Account','BCA Virtual Account No.','Nama','Name','Keterangan','Description','Simpan ke Daftar Transfer','Save to beneficiary list','PAN','Merchant PAN','Customer PAN','RRN','ID Terminal','Terminal ID','Pengakuisisi','Acquirer','Kurs','Exchange Rate'],

};
const fieldKeys = new Map(Object.entries(labels).flatMap(([key, names]) => names.map(name => [name.toLowerCase(), key])));
const months = {jan:'01',feb:'02',mar:'03',apr:'04',mei:'05',may:'05',jun:'06',jul:'07',agu:'08',agt:'08',aug:'08',sep:'09',okt:'10',oct:'10',nov:'11',des:'12',dec:'12'};
const rupiahPrefix = /^(?:IDR|Rp\.?)\s*(?=\d)/i;
const rupiahLimit = 1e12;

export const maskKey = value => String(value || '').replace(/\s/g, '').replace(/\d[xX]{2,12}(?=\d)/g, match => match[0] + '*'.repeat(match.length - 1)).toUpperCase();

function parseRupiah(text, allowZero = false) {
 const value = text.replace(rupiahPrefix, '').trim();
 let amount;
 if (/^\d{1,3}(?:,\d{3})+(?:\.00)?$|^\d+(?:\.00)?$/.test(value)) amount = Number(value.replace(/,/g, ''));
 else if (/^\d{1,3}(?:\.\d{3})+(?:,00)?$|^\d+,00$/.test(value)) amount = Number(value.replace(/\./g, '').replace(',00',''));
 return Number.isSafeInteger(amount) && amount >= (allowZero ? 0 : 1) && amount <= rupiahLimit ? amount : null;
}

const payAmountField=value=>rupiahPrefix.test(value||'')?parseRupiah(value):null;

function parseDate(value, allowDateOnly=false) {
 const source=(value||'').trim();
 const time=source.match(/\s+(\d{2}):(\d{2})(?::(\d{2}))?(?:\s+(?:WIB|WITA|WIT))?$/i);
 if(time&&(Number(time[1])>23||Number(time[2])>59||Number(time[3]||0)>59))return '';
 if(!time&&!allowDateOnly)return '';
 const dayText=time?source.slice(0,time.index):source;
 const named=dayText.match(/^(\d{1,2})\s+([a-z]{3})\s+(\d{4})$/i);
 const numeric=dayText.match(/^(\d{1,2})([./-])(\d{1,2})\2(\d{4})$/);
 const iso=dayText.match(/^(\d{4})-(\d{2})-(\d{2})$/);
 const month=named?months[named[2].toLowerCase()]:numeric?.[3];
 const date=iso?dayText:month?`${named?.[3]||numeric[4]}-${month.padStart(2,'0')}-${(named?.[1]||numeric[1]).padStart(2,'0')}`:'';
 const timestamp=Date.parse(date+'T00:00:00Z');
 return Number.isFinite(timestamp)&&new Date(timestamp).toISOString().slice(0,10)===date?date:'';
}
export const successfulBca = status => /^(?:Berhasil|Success|Successful)$/i.test(status);
const securityPattern=/\b(?:OTP|one[ -]time password|kode (?:verifikasi|otorisasi|akses))\b/i;
const fieldName=line=>line.split(/[:：]/,1)[0].trim().replace(/\s+/g,' ').toLowerCase();
const isFooter=line=>/^(?:mohon simpan|apabila anda|hormat kami|email ini|dana akan efektif|the funds will|please (?:save|keep)|if you do not|best regards|note\(s\)|biaya termasuk|fees (?:include|are))/i.test(line);
const hasLabel=line=>/^[\p{L}][\p{L} .()/\-]{1,43}\s*[:：]/u.test(line);
const labelWithColon=line=>/[:：]/.test(line)&&hasLabel(line);

function readBcaFields(text){
 const fields={},unknownLabels=new Set(),remarkIndexes=new Set();
 const lines=String(text||'').replace(/\r/g,'').replace(/[\u00a0\u202f]/g,' ').split('\n').map(line=>line.trim());
 let inBlock=false,conflict=false;
 for(let i=0;i<lines.length;i++){
  const line=lines[i],label=fieldName(line),next=lines[i+1]||'';
  if(isFooter(line))break;
  const separator=line.search(/[:：]/);
  const key=label==='catatan'&&inBlock?'remarks':fieldKeys.get(label);
  if(label==='catatan'&&!inBlock)break;
  if(key==='status'||key==='date'||key==='kind')inBlock=true;
  if(!key){
   if(inBlock&&labelWithColon(line)&&unknownLabels.size<16)unknownLabels.add(label);
   continue;
  }
  let value=separator>=0?line.slice(separator+1).trim():'';
  if(key==='remarks'&&inBlock)remarkIndexes.add(i);
  const splitColon=separator<0&&/^[：:]/.test(next);
  if(splitColon){
   i++;
   value=next.slice(1).trim();
   if(key==='remarks'&&inBlock)remarkIndexes.add(i);
  }
  if(!value&&(separator>=0||splitColon)){
   let j=i+1;
   while(j<lines.length&&!lines[j])j++;
   if(lines[j]&&!isFooter(lines[j])&&!labelWithColon(lines[j])&&!fieldKeys.has(fieldName(lines[j]))){
    value=lines[j];
    i=j;
    if(key==='remarks'&&inBlock)remarkIndexes.add(i);
   }
  }
  if(key==='remarks'){
   while(lines[i+1]&&!isFooter(lines[i+1])&&!labelWithColon(lines[i+1])&&!fieldKeys.has(fieldName(lines[i+1]))){
    value+=' '+lines[++i];
    if(inBlock)remarkIndexes.add(i);
   }
   value=value.trim();
  }
  if(key==='reference')inBlock=false;
  if(!value||key==='appendix')continue;
  if(fields[key]&&fields[key]!==value)conflict=true;
  fields[key]=value;
 }
 return {fields,unknownLabels:[...unknownLabels],conflict,securityMessage:lines.some((line,i)=>!remarkIndexes.has(i)&&securityPattern.test(line))};
}
export function parseBcaEmail(text) {
 const {fields,unknownLabels,conflict,securityMessage}=readBcaFields(text);
 const reasons=conflict?['Ada detail transaksi yang bertentangan.']:[];

 const status = fields.status || '';
 const kind = fields.kind || '';
 const product = fields.product || '';
 const isCashWithdrawal = /^Cardless\s*-\s*Tarik Tunai$/i.test(kind);
 const isQris = /^(?:Pembayaran QRIS|QRIS Payment)$/i.test(kind);
 const isVirtualAccount = /^Transfer (?:ke|to) BCA Virtual Account$/i.test(kind);
 const wallet = /(?:^|\s*\/\s*)SHOPEEPAY(?:\s+TOP\s*UP)?$/i.test(product) ? 'ShopeePay'
  : /(?:^|\s*\/\s*)GO\s*PAY\s+TOP\s*UP$/i.test(product) ? 'GoPay'
  : /^PT\.?\s+VISIONET\s+INTERNASIONAL\s*\/\s*OVO$/i.test(product) ? 'OVO' : '';
 const isTopUp = isVirtualAccount && Boolean(wallet);
 const ruleLabel = (isVirtualAccount ? product : isQris ? fields.merchant : '')?.trim() || '';
 const ruleMatch = ruleLabel.length>=3 && ruleLabel.length<=160
  ? {kind:isVirtualAccount?'va':'qris',label:ruleLabel}
  : null;
 const hasCurrencyDetails = Boolean(fields.sourceCurrency || fields.destinationCurrency || fields.destinationAmount);
 const isBankTransfer = !isVirtualAccount && /^Transfer (?:ke|to)\s+(?:rekening\s+)?[\p{L}\p{N}][\p{L}\p{N} .&()-]*$/iu.test(kind);
 const isIdrToMyr = isBankTransfer && /^Transfer (?:ke rekening BCA|to BCA(?: account)?)$/i.test(kind)
  && /^IDR\b/i.test(fields.sourceCurrency || '') && /^MYR\b/i.test(fields.destinationCurrency || '');
 const sameRupiah = /^IDR\b/i.test(fields.sourceCurrency || '') && /^IDR\b/i.test(fields.destinationCurrency || '');
 const incoming=/^(?:transfer masuk|dana masuk|incoming transfer|transfer received|penerimaan transfer)\b/i.test(kind);
 const isDomestic = isBankTransfer && !/\b(?:masuk|incoming|received|diterima|terjadwal|scheduled|pending)\b/i.test(kind) && (!hasCurrencyDetails || sameRupiah);
 const isGeneralPayment = !isQris && !isVirtualAccount && !incoming && /^(?:Pembayaran|Pembelian|Payment|Purchase)\b/i.test(kind) && !hasCurrencyDetails;
 const amountText = isIdrToMyr || isDomestic ? fields.amount || (sameRupiah ? fields.destinationAmount : '') || '' : isVirtualAccount ? fields.totalPayment || ''
  : fields.totalPayment || fields.totalTransfer || fields.amount || fields.payAmount || '';
 const principal = parseRupiah(amountText);
 const fee = fields.fee && rupiahPrefix.test(fields.fee) ? parseRupiah(fields.fee, true) : null;
 const domesticDebit = isDomestic && principal && fee !== null && principal + fee <= rupiahLimit ? principal + fee : null;
 const amount = isDomestic ? domesticDebit ?? principal : principal;
 const date = parseDate(fields.date);
 const destinationAccount=(fields.recipientAccount||'').replace(/[ -]/g,'');
 const source = (fields.source || '').match(/(?:^|[-\s])(\d{2,8}(?:\*{2,12}|x{2,12})\d{2,6})\s*$/i)?.[1];
 const mask = maskKey(source);
 const reference = /^[a-z0-9-]{6,100}$/i.test(fields.reference || '') ? fields.reference : '';
 const transferDetails = {};
 if(isDomestic){
  for(const [key,limit] of Object.entries({recipient:80,recipientBank:55,remarks:100,purpose:70,service:30})){
   const value=(fields[key]||'').replace(/\s+/g,' ').trim();
   if(value&&!/^(?:[-–—]+|n\/a)$/i.test(value))transferDetails[key]=value.slice(0,limit);
  }
 }
 if(isDomestic&&!transferDetails.recipientBank&&/^Transfer (?:ke rekening BCA|to BCA(?: account)?)$/i.test(kind)){
  transferDetails.recipientBank='BCA';
 }
 const shortTitle=(value,limit)=>value.length<=limit?value:value.slice(0,limit-1).trimEnd()+'…';
 const remark=transferDetails.remarks;
 const titleRemark=remark?remark[0].toUpperCase()+remark.slice(1):'';
 const transferTitle=isDomestic&&((titleRemark&&shortTitle(titleRemark,transferDetails.recipient?55:90))||
  (transferDetails.recipient?'Transfer':''));
 const title = (isTopUp ? `Top up ${wallet}` : isIdrToMyr ? 'Konversi IDR ke MYR' :
  (isVirtualAccount && ruleMatch ? product : fields.merchant) || transferTitle || kind || 'Transaksi BCA').slice(0,90);
 const paymentDetails={};
 if(isQris||isVirtualAccount){
  const merchant=(fields.merchant||'').slice(0,90),location=(fields.location||'').slice(0,80);
  if(isQris&&merchant)paymentDetails.merchant=merchant;
  if(isQris&&location)paymentDetails.location=location;
  if(isVirtualAccount&&product)paymentDetails.product=product.slice(0,120);
  if(isVirtualAccount&&payAmountField(fields.payAmount)!==null)paymentDetails.principal=payAmountField(fields.payAmount);
  if(fee!==null)paymentDetails.fee=fee;
  if(amount)paymentDetails.total=amount;
 }

 if (!successfulBca(status)) reasons.push('Status berhasil belum dapat dipastikan.');
 if (!rupiahPrefix.test(amountText)) reasons.push('Mata uang rupiah belum terkonfirmasi.');
 if (!amount) reasons.push('Nominal belum terbaca dengan pasti.');
 const payAmount = payAmountField(fields.payAmount);
 if ((isVirtualAccount || isGeneralPayment) && (
  (fields.fee && fee===null) ||
  (fields.payAmount && (payAmount===null || (fee===null ? payAmount>amount : payAmount+fee!==amount)))
 )) {
  reasons.push('Rincian biaya admin tidak sesuai dengan total pembayaran.');
 }
 if (sameRupiah && fields.amount && fields.destinationAmount &&
     (!rupiahPrefix.test(fields.destinationAmount) || parseRupiah(fields.destinationAmount) !== principal)) {
  reasons.push('Nominal sumber dan tujuan berbeda. Periksa detail transfer.');
 }
 if (isDomestic && ((fields.fee && domesticDebit === null) || (!fields.fee && !(sameRupiah && /^Transfer (?:ke rekening BCA|to BCA(?: account)?)$/i.test(kind))))) reasons.push('Periksa biaya transfer sebelum menyetujui.');
 if(isDomestic && fields.totalTransfer && (!rupiahPrefix.test(fields.totalTransfer) || parseRupiah(fields.totalTransfer)!==amount)){
  reasons.push('Total transfer berbeda dari nominal dan biaya yang terbaca.');
 }
 if (!date) reasons.push('Tanggal transaksi belum terbaca dengan pasti.');
 if (!mask) reasons.push('Rekening sumber belum terbaca.');
 if (!reference) reasons.push('Nomor referensi tidak terbaca.');
 const ruleEligible = Boolean(ruleMatch) && reasons.length===0 && rupiahPrefix.test(fields.totalPayment||'') && parseRupiah(fields.totalPayment)===amount;
 if (!incoming && !isDomestic && !isQris && !isVirtualAccount && !isGeneralPayment && !isIdrToMyr && !isCashWithdrawal){
  reasons.push('Format transaksi belum didukung untuk pencatatan otomatis. Pilih jenis transaksi saat meninjau.');
 }
 return {
  type: incoming?'income':isQris || isVirtualAccount || isGeneralPayment || isIdrToMyr || isDomestic || isCashWithdrawal ? 'expense' : '',
  amount, date, title, mask, reference, kind, status,
  reasons: [...new Set(reasons)],
  ...(ruleEligible ? {ruleMatch} : {}),
  ...(unknownLabels.length?{unknownLabels}:{}),
  ...(securityMessage?{securityMessage}:{}),
  ...(Object.keys(paymentDetails).length?{paymentDetails}:{}),
  ...(isDomestic&&reasons.length===0&&transferDetails.recipient&&transferDetails.recipientBank&&/^\d{6,24}$/.test(destinationAccount)?{destinationAccount}:{}),
  ...(Object.keys(transferDetails).length ? {transferDetails} : {}),
  autoEligible: reasons.length === 0,
  failed: /^(?:Gagal|Failed|Tidak Berhasil|Ditolak|Unsuccessful|Rejected)$/i.test(status),
  ...(isDomestic && principal && rupiahPrefix.test(amountText) ? {transferPrincipal:principal, transferFee:fee} : {}),
 };
}

export const isBcaDebitSubject = subject =>
 /^(?:Informasi Transaksi Online - Debit BCA \[BERHASIL\]|Informasi Transaksi - Debit BCA)$/i.test(subject);

export function parseBcaDebitEmail(text) {
 const fields = new Map();
 const label = /^(Nomor\s+Kartu|Merchant|Transaksi|Waktu|Nilai\s+Transaksi)\s*(?:[:：]+\s*(.*))?$/i;
 const separator = /^[:：]+\s*/;
 const lines = String(text || '').replace(/[\u00a0\u202f]/g, ' ').split(/\r?\n/).map(line => line.trim());
 const end = lines.findIndex(line => /^(?:Pastikan nomor handphone|Jika tidak melakukan transaksi|AWAS MODUS)\b/i.test(line));
 const details = end < 0 ? lines : lines.slice(0, end);
 const rows = details.filter(Boolean);
 for (let i = 0; i < rows.length; i++) {
  const row = rows[i].match(label);
  if (!row) continue;
  const key = row[1].toLowerCase().replace(/\s+/g, ' ');
  let value = row[2]?.replace(separator, '').trim();
  if (row[2] === undefined && separator.test(rows[i + 1] || '')) {
   value = rows[++i].replace(separator, '').trim();
  }
  if (value === '' && rows[i + 1] && !label.test(rows[i + 1])) value = rows[++i];
  if (value === undefined) continue;
  if (fields.has(key) && fields.get(key) !== value) return null;
  fields.set(key, value);
 }
 const card = (fields.get('nomor kartu') || '').replace(/\s+/g, '').match(/^[X*]{12}(\d{4})$/i);
 const merchant = fields.get('merchant');
 const kind = fields.get('transaksi');
 const date = parseDate(fields.get('waktu'));
 const value = fields.get('nilai transaksi') || '';
 const foreign = value.match(/^([A-Z]{3})\s+(\d{1,12}(?:[.,]\d{1,4})?)$/);
 const amount = readMoney(value);
 if (!card || !merchant || !/^DEBIT ONLINE$/i.test(kind || '') || !date ||
     (!amount && (!foreign || foreign[1] === 'IDR'))) return null;
 const reasons = [];
 if (!amount) reasons.push('Nominal email ' + foreign[0] + '. Isi debit rupiah aktual dari mutasi rekening.');
 return {
  type: 'expense', title: merchant.slice(0, 90), kind: 'DEBIT ONLINE', date, amount,
  mask: '', reference: '', status: '', reasons, autoEligible: Boolean(amount),
  securityMessage: details.some(line => securityPattern.test(line)),
 };
}

const livinLabels = new Map([
 ['status','status'],['tanggal','date'],['tanggal transaksi','date'],['transaction date','date'],
 ['nominal top-up','principal'],['nominal top up','principal'],['nominal topup','principal'],['nominal transaksi','principal'],['nominal','principal'],['amount','principal'],['transaction amount','principal'],
 ['biaya transaksi','fee'],['biaya admin','fee'],['biaya','fee'],['admin fee','fee'],['fee','fee'],
 ['total transaksi','total'],['total bayar','total'],['total pembayaran','total'],['total payment','total'],['total debit','total'],['total debet','total'],
 ['no. ref','reference'],['no. ref.','reference'],['no. referensi','reference'],['nomor referensi','reference'],['reference no.','reference'],['reference number','reference'],
 ['penerima','recipient'],['bank tujuan','recipientBank'],['keterangan','remarks'],['jumlah transfer','principal'],['nominal transfer','principal'],['no. ref. qris','qrisRef'],['referensi qris','qrisRef'],['merchant pan','merchantPan'],['customer pan','customerPan'],['penyedia jasa','product'],['rekening sumber','source'],['sumber dana','source'],['source of fund','source'],['jenis transaksi','kind'],['jenis transfer','kind'],['transaction type','kind'],['transfer type','kind'],
]);
const readMoney = (text,allowZero=false) => text && rupiahPrefix.test(text) ? parseRupiah(text,allowZero) : null;

const livinTopUp=/^top[ -]?up berhasil!?$/i;
const livinEMoney=/^top[ -]?up e[ -]?money berhasil!?$/i;
const livinPayment=/^pembayaran berhasil!?$/i;
const livinTransfer=/^transfer berhasil!?$/i;
const livinCandidate=/^(?=[\p{L} .-]{3,65} berhasil!?$)(?:pembayaran|transfer|top[ -]?up|pembelian)\b(?!.*\b(?:masuk|diterima|verifikasi|refund|pengembalian|terjadwal)\b).* berhasil!?$/iu;
export const isLivinSubject=subject=>livinCandidate.test(subject);
const livinWallets=new Map([['ovo','OVO'],['dana','DANA'],['gopay','GoPay'],['go pay','GoPay'],['shopeepay','ShopeePay'],['linkaja','LinkAja']]);
const livinFieldLine=new RegExp('^('+[...livinLabels.keys()].sort((a,b)=>b.length-a.length)
 .map(key=>key.replaceAll('.','[.]')).join('|')+')(?:\\s*[:：]\\s*|\\s+|$)(.*)$','i');
const livinMask=/^\*{2,16}\d{4}$/;

export function parseLivinEmail(text,subject){
 const lines=String(text||'').replace(/\r/g,'').replace(/[\u00a0\u202f]/g,' ').split('\n').map(line=>line.trim()).filter(Boolean);
 const fields={};
 const conflicts=new Set();
 let destinationAccount='';
 for(let i=0;i<lines.length;i++){
  const label=lines[i].match(livinFieldLine);
  if(!label)continue;
  const key=livinLabels.get(label[1].toLowerCase());
  const inline=label[2].trim();
  const following=lines[i+1]||'';
  const nextLabel=following.match(livinFieldLine);
  const isRecipientName=key==='recipient'&&nextLabel?.[1].toLowerCase()==='penerima'&&nextLabel[2]&&!following.includes(':');
  const canReadNext=following&&(!nextLabel||isRecipientName)&&!isLivinSubject(following);
  let value=inline||(canReadNext?following:'');
  if(key==='source'&&!livinMask.test(value)){
   const maskAfterName=(inline?following:canReadNext?lines[i+2]:'')||'';
   value=(value.match(/(?:^|\s)(\*{2,16}\d{4})$/)||[])[1]||
    (value&&livinMask.test(maskAfterName)?maskAfterName:'');
  }
  if(key==='recipient'){
   const extra=(inline?following:canReadNext?lines[i+2]:'')||'';
   const split=value.match(/^(.+?)\s+(Bank [\p{L} .&-]+?)\s*[-–]\s*(\d{6,24})$/iu);
   if(split)value=split[1];
   const bankLine=extra.match(/^(Bank [\p{L} .&-]+?)\s*[-–]\s*(\d{6,24})$/iu);
   const bank=(split?.[2]||bankLine?.[1]||'').trim();
   const account=split?.[3]||bankLine?.[2]||'';
   if(account){if(destinationAccount&&destinationAccount!==account)conflicts.add('destinationAccount');destinationAccount=account;}
   if(bank){
    if(fields.recipientBank&&fields.recipientBank!==bank)conflicts.add('recipientBank');
    fields.recipientBank=bank;
   }
   if(!bank&&value&&extra&&!livinFieldLine.test(extra)&&/^[\p{L}][\p{L} .,-]{1,75} - ID$/iu.test(extra))fields.location=extra;
  }
  if(!value)continue;
  if(fields[key]&&fields[key]!==value)conflicts.add(key);
  fields[key]=value;
  if(!inline&&canReadNext)i++;
 }
 const isEMoney=livinEMoney.test(subject);
 const isTopUp=livinTopUp.test(subject)||isEMoney;
 const isTransfer=livinTransfer.test(subject);
 const isPayment=livinPayment.test(subject);
 const isQris=isPayment&&/^\d{6,25}$/.test(fields.qrisRef||'')&&
  (lines.some(line=>/^berikut adalah detail transaksi anda dengan qr[:.]?$/i.test(line))||
   (/^\d{12,24}$/.test(fields.merchantPan||'')&&/^\d{12,24}$/.test(fields.customerPan||'')));
 const product=(fields.product||'').replace(/\s+\*{2,16}\d{4}$/,'').toLowerCase();
 const wallet=isEMoney&&/^e[ -]?money$/.test(product)?'e-money':isTopUp&&!isEMoney?livinWallets.get(product):null;
 const status=fields.status||subject;
 const failed=/\b(?:gagal|failed|ditolak|rejected|dibatalkan|cancelled|unsuccessful)\b/i.test(status+' '+subject);
 const principal=readMoney(fields.principal);
 const explicitFee=readMoney(fields.fee,true);
 const total=readMoney(fields.total);
 const sameBank=/^(?:bank )?mandiri$/i.test(fields.recipientBank||'');
 const zeroFeeLayout=(isQris&&Boolean(fields.location))||(isTransfer&&sameBank)||(isEMoney&&wallet);
 const fee=fields.fee?explicitFee:zeroFeeLayout?0:null;
 let amount=total??(principal&&fee!==null?principal+fee:principal);
 const reasons=[];
 if(conflicts.size||(fields.fee&&explicitFee===null)||(fields.total&&total===null)||
   (total!==null&&principal!==null&&(total<principal||(fee!==null&&principal+fee!==total)))||amount>rupiahLimit){
  amount=null;
  reasons.push('Rincian transaksi bertentangan atau total tidak terbaca. Isi nominal setelah mencocokkan email.');
 }
 const transferWithFee=isTransfer&&Boolean(fields.recipientBank)&&explicitFee!==null;
 if(!amount||!principal||fee===null||(!total&&!zeroFeeLayout&&!transferWithFee)){
  reasons.push('Nominal, biaya, dan total belum cocok.');
 }
 const date=!conflicts.has('date')?parseDate(fields.date,true):'';
 const reference=!conflicts.has('reference')&&/^[a-z0-9-]{6,100}$/i.test(fields.reference||'')?fields.reference:'';
 const mask=livinMask.test(fields.source||'')?'****'+fields.source.slice(-4):'';
 const heading=isEMoney?livinEMoney:isTopUp?livinTopUp:isTransfer?livinTransfer:isPayment?livinPayment:null;
 const isSupportedVariant=!heading&&livinCandidate.test(subject);
 const expectedHeading=heading||(isSupportedVariant?livinCandidate:null);
 if(!expectedHeading)reasons.push('Varian email Livin’ baru. Periksa sebelum mencatat.');
 else if(failed||!lines.some(line=>expectedHeading.test(line))||!(expectedHeading.test(status)||successfulBca(status))){
  reasons.push('Status transaksi Livin’ berhasil belum terkonfirmasi.');
 }
 if(isPayment&&fields.qrisRef&&!isQris)reasons.push('Rincian QRIS belum lengkap.');
 if(isEMoney&&!wallet)reasons.push('Penyedia top-up belum dikenali.');
 if(isTransfer&&(!fields.recipient||!fields.recipientBank))reasons.push('Penerima atau bank tujuan transfer belum terbaca.');
 if(!date||!reference||!mask)reasons.push('Tanggal, referensi, atau rekening sumber belum terbaca.');
 const safeLabel=value=>(value||'').replace(/(?:^|\s+)[-–]?\s*[*\d-]{4,}.*$/,'').trim().slice(0,90);
 const recipient=safeLabel(fields.recipient);
 const productLabel=safeLabel(fields.product);
 const merchant=isPayment||isSupportedVariant?recipient:'';
 const transferDetails=isTransfer?{
  ...(recipient?{recipient}:{}),
  ...(fields.recipientBank?{recipientBank:safeLabel(fields.recipientBank)}:{}),
  ...(fields.remarks&&!/^[-–—]+$/.test(fields.remarks)?{remarks:fields.remarks.slice(0,100)}:{}),
 }:null;
 const kind=isTopUp?'Top-up Livin’':isQris?'Pembayaran QRIS':isTransfer?'Transfer Livin’':(fields.kind||subject).slice(0,90);
 const variantTitle=isSupportedVariant?subject.replace(/!$/,'').replace(/\s+berhasil$/i,'').trim():'';
 const title=(isTopUp?wallet?'Top up '+wallet:productLabel?'Top up '+productLabel:'Top up Livin’':isTransfer?'Transfer Livin’':merchant||productLabel||variantTitle||'Pembayaran Livin’').slice(0,90);
 return {
  type:'expense',amount,date,title,mask,reference,kind,status:status.slice(0,90),reasons,autoEligible:reasons.length===0,failed,
  ...(isTransfer?{transferDetails,transferPrincipal:principal,transferFee:fee}:{}),
  ...(isTransfer&&destinationAccount&&reasons.length===0?{destinationAccount}:{}),
  ...(isQris&&merchant.length>=3&&reasons.length===0?{ruleMatch:{kind:'qris',label:merchant}}:{}),
  ...(isTopUp||isPayment||isSupportedVariant?{paymentDetails:{
   ...(wallet||productLabel?{product:wallet||productLabel}:{}),...(merchant?{merchant}:{}),...(fields.location?{location:fields.location}:{}),
   principal,fee,total:total??(amount&&fee!==null?amount:null),
  }}:{}),
 };
}
