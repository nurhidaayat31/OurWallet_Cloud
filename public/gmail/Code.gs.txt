/** OurWallet 2.20.19 Gmail bridge. Store credentials only in Script Properties. */
var syncDeadline_=0;
function bridgeError_(code,message){var e=new Error(message||code);e.code=code;return e;}
function fetchWithRetry_(url,options,source){
 for(var attempt=0;attempt<3;attempt++){
  if(syncDeadline_&&Date.now()>syncDeadline_-1000)throw bridgeError_('time_budget','Batas waktu sinkronisasi; dilanjutkan pada jadwal berikutnya.');
  var response;
  try{response=UrlFetchApp.fetch(url,Object.assign({muteHttpExceptions:true,followRedirects:false},options||{}));}
  catch(e){if(attempt===2)throw bridgeError_(source+'_error','Koneksi sementara gagal.');Utilities.sleep(Math.pow(2,attempt)*1000+Math.floor(Math.random()*250));continue;}
  var status=response.getResponseCode(),retry=[429,500,502,503,504].indexOf(status)>=0;
  if(status===403&&source==='gmail'){
   try{retry=(JSON.parse(response.getContentText()).error.errors||[]).some(function(e){return ['rateLimitExceeded','userRateLimitExceeded'].indexOf(e.reason)>=0;});}catch(e){}
  }
  if(!retry||attempt===2)return response;
  var headers=typeof response.getAllHeaders==='function'?response.getAllHeaders():{},retryAfter=Number(headers['Retry-After']||headers['retry-after']||0);
  if(retryAfter>8)return response; // Defer long quota windows to the next scheduled execution.
  Utilities.sleep(Math.max(Math.pow(2,attempt)*1000+Math.floor(Math.random()*250),retryAfter*1000));
 }
}
function gmailApi_(path,options){
 var opts=Object.assign({},options||{});opts.headers=Object.assign({},opts.headers||{},{Authorization:'Bearer '+ScriptApp.getOAuthToken()});
 var response=fetchWithRetry_('https://gmail.googleapis.com/gmail/v1/users/me/'+path,opts,'gmail'),status=response.getResponseCode();
 if(status<200||status>=300){var error=bridgeError_('gmail_error','Gmail API gagal: HTTP '+status);error.httpStatus=status;throw error;}
 if(status===204||!response.getContentText().trim())return {};
 try{return JSON.parse(response.getContentText());}catch(e){throw bridgeError_('gmail_error','Respons Gmail tidak valid.');}
}
function decodeBody_(data){return Utilities.newBlob(Utilities.base64DecodeWebSafe(data||'')).getDataAsString('UTF-8');}
function bankTextScore_(text){
 var patterns=[
  /^\s*nomor kartu\s*[:：]/im,
  /^\s*merchant\s*[:：]/im,
  /^\s*transaksi\s*[:：]/im,
  /^\s*waktu\s*[:：]/im,
  /^\s*nilai transaksi\s*[:：]/im,
  /(?:^|[\r\n])\s*status\s*[:：]/i,
  /(?:^|[\r\n])\s*(?:tanggal transaksi|transaction date|tanggal(?=\s*(?:[:：]|\d|$)))\s*[:：]?/i,
  /(?:^|[\r\n])\s*(?:dari rekening|rekening sumber|sumber dana|source of fund)\s*(?:[:：]|$)/im,
  /(?:^|[\r\n])\s*(?:nominal(?: tujuan| transaksi| bayar| transfer| top[ -]?up)?|jumlah transfer|amount|total bayar|total transaksi|total payment|destination amount)\s*(?:[:：]|(?=IDR|Rp))/i,
  /(?:^|[\r\n])\s*(?:nomor referensi|no\. referensi|no\. ref\.?|reference no\.)\s*(?:[:：]|(?=\d))/i,
 ];
 var core=patterns.filter(function(pattern){return pattern.test(text);}).length;
 var details=text.match(/(?:^|\n)\s*(?:nama penerima|nama rekening tujuan|beneficiary name|bank tujuan|nama bank tujuan|beneficiary bank|destination bank|berita|catatan|remarks|tujuan transaksi|transaction purpose|layanan transfer|transfer method)\s*[:：]\s*[^\s]/gi)||[];
 var livinDetails=[/^\s*(?:top[ -]?up(?: e[ -]?money)?|pembayaran|transfer) berhasil!?\s*$/im,
  /^\s*penyedia jasa\b/im,/^\s*rekening sumber\b/im].filter(function(pattern){return pattern.test(text);});
 return core*10+Math.min(details.length+livinDetails.length,9);
}
function bankHtmlText_(html){
 return html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,'')
  .replace(/<tr\b[^>]*>((?:(?!<tr\b)[\s\S])*?)<\/tr>/gi,function(_,row){
   var cells=[],cardCells=[];
   row.replace(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi,function(_,cell){
    cells.push(cell.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim());
    cardCells.push(cell.replace(/<\/(?:p|div|span)>|<br\s*\/?\s*>/gi,'\n').replace(/<[^>]+>/g,' ')
     .split('\n').map(function(line){return line.trim();}).filter(Boolean).join('\n'));
    return _;
   });
   if(cells.length<2)return row+'\n';
   if(/^(?:rekening sumber|sumber dana|penyedia jasa|penerima)$/i.test(cells[0])){
    var card=cardCells.slice(1).filter(function(cell){return cell&&cell!==':';});
    return '\n'+cells[0]+' : '+card.join('\n').replace(/^[:：]\s*/,'')+'\n';
   }
   if(/^(?:nomor kartu|merchant|transaksi|waktu|nilai transaksi)\s*[:：]?$/i.test(cells[0])){
    var debitLabel=cells[0].replace(/\s*[:：]$/,'');
    var debitValue=cells.slice(1).join(' ').trim().replace(/^(?:(?:[:：]|&#58;|&#x3a;|&colon;)\s*)+/i,'');
    return '\n'+debitLabel+' : '+debitValue+'\n';
   }
   var bankLabel=/^(?:status|tanggal|jam|keterangan|jumlah transfer|nominal transfer|no\. ref\. qris|referensi qris|total transaksi|tanggal transaksi|transaction date|jenis transaksi|jenis transfer|transfer type|transaction type|dari rekening|sumber dana|source of fund|pembayaran ke|payment to|nama perusahaan\/produk|company\/product name|nominal(?: tujuan| bayar| transaksi| top[ -]?up)?|amount|destination amount|pay amount|biaya(?: admin| transaksi)?|admin fee|fee|total bayar|total payment|total transfer|mata uang asal|mata uang tujuan|source currency|destination currency|nomor referensi|no\. referensi|no\. ref\.?|reference no\.|nama penerima|nama rekening tujuan|beneficiary name|bank tujuan|nama bank tujuan|beneficiary bank|destination bank|berita|catatan|remarks|tujuan transaksi|transaction purpose|layanan transfer|transfer method|no\. rekening tujuan|nomor rekening tujuan|rekening tujuan|beneficiary account no\.|lokasi merchant|merchant location|lokasi|rrn|id terminal|terminal id|merchant pan|customer pan|pengakuisisi|acquirer|bca virtual account no\.|no\. bca virtual account|nama|name|keterangan|description|save to beneficiary list)$/i;
   var hasColon=/^(?:[:：]|&#58;|&#x3a;|&colon;)/i.test(cells[1]);
   if(!hasColon&&(bankLabel.test(cells[0])||
    (cells.length===2&&/^[\p{L}][\p{L} .()/\-]{1,43}$/u.test(cells[0]))))cells[0]+=' :';
   return '\n'+cells.join(' ')+'\n';
  })
  .replace(/<\/(?:tr|p|div|h[1-6]|li|span)>|<br\s*\/?\s*>/gi,'\n').replace(/<\/t[dh]>/gi,' ').replace(/<[^>]+>/g,'')
  .replace(/&nbsp;|&#160;|&#xA0;/gi,' ').replace(/&#58;|&#x3a;|&colon;/gi,':')
  .replace(/&amp;/gi,'&').replace(/&lt;/gi,'<').replace(/&gt;/gi,'>');
}
function messageText_(payload){
 var plain=[],html=[];
 function walk(p){
  // Attached .txt/.html files are documents, not the notification body.
  if(p.filename)return;
  if(p.mimeType==='text/plain'&&p.body&&p.body.data)plain.push(decodeBody_(p.body.data));
  else if(p.mimeType==='text/html'&&p.body&&p.body.data)html.push(decodeBody_(p.body.data));
  (p.parts||[]).forEach(walk);
 }
 walk(payload||{});
 var plainText=plain.join('\n'),htmlText=bankHtmlText_(html.join('\n'));
 if(!plainText.trim())return htmlText;
 if(!htmlText.trim())return plainText;
 return bankTextScore_(htmlText)>bankTextScore_(plainText)?htmlText:plainText;
}
function authenticatedSender_(headers,domain){
 // Use the first Google receiver result and require DMARC alignment.
 var auth=headers.filter(function(h){return h.name.toLowerCase()==='authentication-results'&&/^\s*mx\.google\.com\s*;/i.test(h.value);})[0];
 var alignment=auth&&auth.value.match(/\bdmarc=pass\b[^;]*\bheader\.from=([a-z0-9.-]+)(?=[;\s]|$)/i);
 return !!alignment&&alignment[1].toLowerCase()===domain;
}
function authenticatedBca_(headers){return authenticatedSender_(headers,'bca.co.id');}
function config_(props){
 var url=props.getProperty('OURWALLET_URL'),token=props.getProperty('OURWALLET_TOKEN'),since=props.getProperty('IMPORT_AFTER');
 if(!/^https:\/\/(?:[a-z0-9-]+\.)+[a-z0-9-]+(?::443)?\/?$/i.test(url||'')||!/^owe_[a-f0-9]{64}$/.test(token||'')||!/^\d{1,12}$/.test(since||''))throw bridgeError_('configuration_error','Lengkapi URL HTTPS root, token, dan IMPORT_AFTER. Jalankan installBcaSync.');
 var provider=props.getProperty('OURWALLET_BANK')||'bca';
 if(['bca','mandiri'].indexOf(provider)<0)throw bridgeError_('configuration_error','OURWALLET_BANK harus bca atau mandiri.');
 return {url:url.replace(/\/$/,''),token:token,since:since,provider:provider};
}
function labelIds_(props){
 var done=props.getProperty('PROCESSED_LABEL_ID'),failed=props.getProperty('ERROR_LABEL_ID');
 if(done&&failed)return {done:done,failed:failed};
 var labels=gmailApi_('labels').labels||[];
 function get(name){var label=labels.filter(function(l){return l.name===name;})[0];if(!label)label=gmailApi_('labels',{method:'post',contentType:'application/json',payload:JSON.stringify({name:name,labelListVisibility:'labelShow',messageListVisibility:'show'})});return label.id;}
 done=done||get('OurWallet-Processed');failed=failed||get('OurWallet-Error');
 props.setProperty('PROCESSED_LABEL_ID',done);props.setProperty('ERROR_LABEL_ID',failed);return {done:done,failed:failed};
}
function sendWallet_(config,path,data){
 return fetchWithRetry_(config.url+'/api/email/'+path,{method:'post',contentType:'application/json',headers:{Authorization:'Bearer '+config.token},payload:JSON.stringify(data)},'wallet');
}
function livinSubject_(subject){
 return /^(?=[\p{L} .-]{3,65} berhasil!?$)(?:pembayaran|transfer|top[ -]?up|pembelian)\b(?!.*\b(?:masuk|diterima|verifikasi|refund|pengembalian|terjadwal)\b).* berhasil!?$/iu.test(subject);
}
function syncBcaEmails(){
 var lock=LockService.getScriptLock();if(!lock.tryLock(1000))return;
 syncDeadline_=Date.now()+240000;var props=PropertiesService.getScriptProperties(),config,labels,accepted=[],quarantined=[],summary={ok:true,error:'',processed:0,failed:0,backlog:0},fatal=null;
 try{
  config=config_(props);labels=labelIds_(props);
  var mandiri=config.provider==='mandiri';
  var bankQuery=mandiri?'from:bankmandiri.co.id subject:berhasil {subject:pembayaran subject:transfer subject:top subject:topup subject:pembelian}':'{(from:bca@bca.co.id subject:"Internet Transaction Journal") (from:bca@bca.co.id subject:"Tarik Tunai Berhasil") (from:pasporbca@klikbca.com subject:"Debit BCA")}';
  var query='in:anywhere -in:spam -in:trash '+bankQuery+' after:'+config.since+' -label:OurWallet-Processed -label:OurWallet-Error';
  var page=gmailApi_('messages?maxResults=40&q='+encodeURIComponent(query)),messages=page.messages||[];
  summary.backlog=Math.min(1000000,Math.max(messages.length,Number(page.resultSizeEstimate)||0));
  var walletFailures=0,unknownLabels=Object.create(null);
  for(var j=0;j<messages.length;j++){
   if(Date.now()>syncDeadline_-12000){summary.error='time_budget';break;}
   try{
    var message=gmailApi_('messages/'+messages[j].id+'?format=full');
    if(!message.payload)throw bridgeError_('invalid_message','Isi email tidak tersedia.');
    var headers=message.payload.headers||[];
    function header(name){var values=headers.filter(function(h){return h.name.toLowerCase()===name;});if(values.length!==1)throw bridgeError_('invalid_message','Header email tidak tunggal.');return values[0].value||'';}
    var from=header('from'),sender=(from.match(/<([^<>]+)>/)||[])[1]||from,subject=header('subject');
    sender=sender.trim().toLowerCase();subject=subject.trim();
    if(!mandiri&&sender==='pasporbca@klikbca.com'&&!/^(?:Informasi Transaksi Online - Debit BCA \[BERHASIL\]|Informasi Transaksi - Debit BCA)$/i.test(subject))continue;
    if(mandiri&&(!/^[a-z0-9._+-]+@bankmandiri\.co\.id$/.test(sender)||!livinSubject_(subject)))continue;
    var text=messageText_(message.payload);
    if(text.length>30000||!text.trim())throw bridgeError_('invalid_message','Isi email kosong atau terlalu panjang; periksa label OurWallet-Error.');
    var response=sendWallet_(config,'ingest',{messageId:message.id,internalDate:typeof message.internalDate==='string'?message.internalDate:undefined,sender:sender.trim(),subject:subject.trim(),text:text,authenticated:mandiri?authenticatedSender_(headers,'bankmandiri.co.id'):sender==='pasporbca@klikbca.com'?authenticatedSender_(headers,'klikbca.com'):authenticatedBca_(headers)}),code=response.getResponseCode();
    if(code<200||code>=300){var error=bridgeError_('wallet_error','OurWallet menolak impor: HTTP '+code);error.httpStatus=code;throw error;}
    var result;try{result=JSON.parse(response.getContentText());}catch(e){throw bridgeError_('wallet_error','Respons OurWallet tidak valid.');}
    if(['posted','review','ignored','rejected'].indexOf(result.status)<0)throw bridgeError_('wallet_error','Status impor tidak dikenali.');
    if(!mandiri&&sender==='pasporbca@klikbca.com'&&result.status==='ignored'){
     var hint=result.reason==='Pengirim atau subjek di luar format integrasi.'
      ?'Alamat Worker menolak pengirim atau subjek PasporBCA. Periksa OURWALLET_URL dan file src/email.js pada deployment.'
      :result.reason==='Format notifikasi Debit Online BCA tidak cocok.'
       ?'Worker menerima notifikasi PasporBCA, tetapi rincian Debit Online tidak terbaca. Periksa format email dan deployment src/email-parser.js.'
       :result.reason==='Email keamanan tidak diimpor.'
        ?'Worker mengabaikan pesan PasporBCA karena terdeteksi sebagai email keamanan.'
        :'Worker mengabaikan notifikasi PasporBCA. Periksa deployment dan status integrasi.';
     console.warn(hint);
     throw bridgeError_('invalid_message',hint);
    }
    if(Array.isArray(result.unknownLabels))result.unknownLabels.forEach(function(label){
     if(typeof label==='string'&&/^[\p{L}][\p{L} .()/\-]{1,43}$/u.test(label)&&
       (Object.hasOwn(unknownLabels,label)||Object.keys(unknownLabels).length<16))unknownLabels[label]=(unknownLabels[label]||0)+1;
    });
    accepted.push(message.id);summary.processed++;walletFailures=0;
   }catch(error){
    summary.failed++;summary.error=error.code||'gmail_error';
    if(error.code==='invalid_message'||(error.code==='wallet_error'&&[400,413,422].indexOf(error.httpStatus)>=0))quarantined.push(messages[j].id);
    if(error.code==='wallet_error')walletFailures++;
    if([401,403].indexOf(error.httpStatus)>=0||walletFailures>=3||error.code==='time_budget'){fatal=error;break;}
    // A single malformed/transiently failing email must not block the rest of this batch.
   }
  }
  if(summary.processed)summary.unknownLabels=unknownLabels;
 }catch(error){fatal=error;summary.error=error.code||'gmail_error';summary.failed++;}
 // Leave a small separate budget for acknowledgement and health reporting.
 syncDeadline_=Date.now()+20000;
 try{
  if(labels&&accepted.length)gmailApi_('messages/batchModify',{method:'post',contentType:'application/json',payload:JSON.stringify({ids:accepted,addLabelIds:[labels.done]})});
  if(labels&&quarantined.length)gmailApi_('messages/batchModify',{method:'post',contentType:'application/json',payload:JSON.stringify({ids:quarantined,addLabelIds:[labels.failed]})});
 }catch(error){summary.error='label_error';summary.failed++;props.deleteProperty('PROCESSED_LABEL_ID');props.deleteProperty('ERROR_LABEL_ID');fatal=error;}
 summary.backlog=Math.max(0,summary.backlog-accepted.length-quarantined.length);summary.ok=!summary.error&&summary.failed===0;
 try{
  if(config&&(summary.processed||summary.failed||summary.error||Date.now()-Number(props.getProperty('LAST_HEALTH_AT')||0)>=15*60*1000)){var health=sendWallet_(config,'sync-status',summary);if(health.getResponseCode()<200||health.getResponseCode()>=300)throw bridgeError_('wallet_error','Status sinkronisasi belum tersimpan.');props.setProperty('LAST_HEALTH_AT',String(Date.now()));}
 }catch(error){fatal=error;}
 finally{syncDeadline_=0;lock.releaseLock();}
 if(fatal||!summary.ok)throw bridgeError_(summary.error||fatal.code||'wallet_error','Sinkronisasi belum lengkap. Email yang sudah diterima tidak hilang; periksa Riwayat email, label OurWallet-Error, dan Executions.');
 return summary;
}
function installBcaSync(){
 var props=PropertiesService.getScriptProperties();
 // Script yang disalin dari website sudah membawa OW_CONFIG (alamat, token, bank).
 if(typeof OW_CONFIG!=='undefined')props.setProperties(OW_CONFIG);
 if(!props.getProperty('IMPORT_AFTER'))props.setProperty('IMPORT_AFTER',String(Math.floor(Date.now()/1000)));
 config_(props);gmailApi_('profile'); // Validate configuration and Gmail access before creating the trigger.
 uninstallBcaSync();ScriptApp.newTrigger('syncBcaEmails').timeBased().everyMinutes(5).create();
}
function uninstallBcaSync(){ScriptApp.getProjectTriggers().forEach(function(t){if(t.getHandlerFunction()==='syncBcaEmails')ScriptApp.deleteTrigger(t);});}

/** Preview email shapes locally in the Apps Script execution log. */
function collectTemplateSamples(){
 var props=PropertiesService.getScriptProperties();
 var sender=(props.getProperty('OURWALLET_SAMPLE_SENDER')||'').trim().toLowerCase();
 var extraLabels=new Set((props.getProperty('OURWALLET_SAMPLE_EXTRA_LABELS')||'').split(',').slice(0,16).map(function(label){
  return label.trim().toLowerCase().replace(/\s+/g,' ');
 }).filter(function(label){return /^[\p{L}][\p{L} .()/\-]{1,43}$/u.test(label);}));
 if(!/^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(sender))throw new Error('Isi OURWALLET_SAMPLE_SENDER dengan alamat pengirim notifikasi yang tepat.');
 var page=gmailApi_('messages?maxResults=10&q='+encodeURIComponent('in:anywhere -in:spam -in:trash from:'+sender)),results=[];
 (page.messages||[]).slice(0,10).some(function(item){
  var message=gmailApi_('messages/'+item.id+'?format=full'),payload=message.payload||{},headers=payload.headers||[];
  var from=headers.filter(function(h){return h.name.toLowerCase()==='from';});
  if(from.length!==1)return false;
  var actual=(from[0].value.match(/<([^<>]+)>/)||[])[1]||from[0].value;
  if(actual.trim().toLowerCase()!==sender)return false;
  var subject=headers.find(function(h){return h.name.toLowerCase()==='subject';})?.value||'';
  if(/\b(?:OTP|kode (?:verifikasi|otorisasi|akses)|one[ -]time password)\b/i.test(subject))return false;
  var fields=templateFields_(messageText_(payload),extraLabels);
  if(!fields.length)return false;
  var words=new Set('internet transaction journal transfer pembayaran payment transaksi notification notifikasi berhasil successful success gagal failed masuk incoming outgoing keluar top up debit credit qris virtual account receipt'.split(' '));
  var shape=(subject.toLowerCase().match(/[a-z]+/g)||[]).slice(0,12).map(function(word){return words.has(word)?word:'<teks>';}).join(' ');
  results.push({subjek:shape||'<teks>',fields:fields});
  return results.length===5;
 });
 var report=JSON.stringify({jumlah:results.length,contoh:results},null,2);
 console.log(report);
 return report;
}

function templateFields_(text,extraLabels){
 var fields=[];
 // Only a vocabulary of labels is emitted. Arbitrary strings may be names or other private data.
 var known=/^(?:status|tanggal(?: (?:transaksi|dan waktu|pembayaran))?|waktu(?: transaksi)?|jam|penyedia jasa|penerima|rekening sumber|transaction date|date(?: and time)?|jenis (?:transaksi|transfer|pembayaran)|(?:transaction|transfer|payment) type|dari rekening|sumber dana|source of funds?|rekening (?:asal|sumber|tujuan)|no\. rekening(?: tujuan)?|nomor rekening(?: tujuan)?|nama (?:penerima|pengirim|rekening tujuan|bank tujuan|merchant|perusahaan\/produk)|bank tujuan|beneficiary (?:name|bank|account no\.)|destination (?:bank|currency|amount)|pembayaran ke|payment to|merchant(?: name| location)?|lokasi merchant|company\/product name|nominal(?: transaksi| bayar| tujuan| transfer| top[ -]?up)?|jumlah(?: transaksi| transfer)?|amount|(?:pay|transaction) amount|biaya(?: admin| transaksi| transfer)?|(?:admin |transfer )?fee|total(?: bayar| transaksi| pembayaran| transfer| debit| debet| payment)?|mata uang (?:asal|tujuan)|source currency|no\. ref\.?|no\. referensi|nomor referensi|reference (?:no\.|number)|berita|remarks|catatan|keterangan|description|tujuan transaksi|transaction purpose|layanan transfer|transfer method)$/i;
 var lines=text.slice(0,30000).split(/\r?\n/);
 lines.some(function(line,index){
  var row=line.trim().match(/^([^:：]+?)\s*[:：]\s*(.*)$/);
  if(!row)return false;
  var label=row[1].trim().replace(/\s+/g,' ').toLowerCase();
  var value=row[2];
  if(!known.test(label)&&!extraLabels.has(label)){
   if(/^[\p{L}][\p{L} .()/\-]{1,43}$/u.test(label))fields.push({label:'<label lain>',bentuk:sampleValueShape_(value)});
   return fields.length>=24;
  }
  if(!value&&lines[index+1]&&!/^[\p{L}][\p{L} .()/\-]{1,43}\s*[:：]/u.test(lines[index+1].trim()))value=lines[index+1].trim();
  fields.push({label:label,bentuk:sampleValueShape_(value)});
  return fields.length>=24;
 });
 return fields;
}

function sampleValueShape_(value){
 if(!value)return '<kosong>';
 if(/^(?:IDR|Rp\.?)\s*\d[\d., ]*$/i.test(value))return value.replace(/\d/g,'#').replace(/#+/g,'#');
 if(/^\d{1,2}\s+[a-z]{3}\s+\d{4}(?:\s+\d{2}:\d{2}(?::\d{2})?(?:\s+(?:WIB|WITA|WIT))?)?$/i.test(value))return value.replace(/[a-z]{3}(?=\s+\d{4})/i,'Mon').replace(/\d/g,'#');
 if(/^(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{4}|\d{4}-\d{2}-\d{2})(?:\s+\d{2}:\d{2}(?::\d{2})?(?:\s+(?:WIB|WITA|WIT))?)?$/i.test(value))return value.replace(/\d/g,'#');
 if(/^\d{0,8}[*xX]{2,16}\d{2,6}$/.test(value))return '<rekening tersamar>';
 if(/^\d+$/.test(value))return '<angka>';
 if(/^(?:Berhasil|Successful|Success|Gagal|Failed|Pending)$/i.test(value))return value.toLowerCase();
 return '<teks>';
}
