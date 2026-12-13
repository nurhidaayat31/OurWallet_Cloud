const rx=(source)=>new RegExp(source,'i');

// Ordered from the most specific intent/product to broader household spending.
// Product keywords deliberately precede merchant keywords so text such as
// "micellar water di Alfamart" is classified as skincare, not groceries.
const EXPENSE_RULES=[
  ['Top Up E-Wallet',rx(String.raw`\b(?:top\s?up|isi saldo|tambah saldo|isi ulang saldo)\b[^\n]{0,50}\b(?:gopay|go pay|ovo|dana|shopee\s?pay|shopeepay|linkaja|link aja|sakuku|e-money|isaku|i saku|flip|blu bca digital)\b|\b(?:gopay|go pay|ovo|dana|shopee\s?pay|shopeepay|linkaja|link aja|sakuku|e-money|isaku|i saku)\b[^\n]{0,50}\b(?:top\s?up|isi saldo|tambah saldo|isi ulang saldo)\b`)],
  ['Tarik Tunai',rx(String.raw`\b(?:tarik tunai|ambil tunai|ambil cash|cash withdrawal|withdraw(?:al)?(?: cash)?)\b`)],

  ['Skincare',rx(String.raw`\b(?:skincare|skin care|micellar(?: water)?|cleansing water|cleansing balm|cleansing oil|facial wash|face wash|sabun (?:muka|wajah)|cleanser|toner|essence|serum|ampoule|moisturi[sz]er|pelembap|sunscreen|sunblock|spf\s?\d*|retinol|retinoid|niacinamide|salicylic|aha\b|bha\b|acne|jerawat|sheet mask|face mask|masker wajah|eye cream|cos\s*rx|skintific|azarine|avoskin|the originote|originote|glad\s?2\s?glow|glad2glow|bioderma|cetaphil|cerave|cera ve|hada labo|hadalabo|sk\s?-?ii|laneige|innisfree|beauty of joseon|axis\s?-?y|anua|round lab|torriden|pyunkang yul|whitelab|erha)\b`)],
  ['Makeup & Kosmetik',rx(String.raw`\b(?:make\s?up|makeup|kosmetik|lip tint|lip cream|lipstick|lipstik|foundation|cushion|concealer|powder|bedak|mascara|eyeliner|eyebrow|blush|brow pencil|eyeshadow|setting spray|primer wajah|maybelline|make over|luxcrime|barenbliss|pinkflash|focallure|implora)\b`)],
  ['Perawatan Tubuh & Parfum',rx(String.raw`\b(?:body lotion|body serum|body scrub|body care|bodycare|deodorant|parfum|perfume|eau de parfum|body mist|hand cream|vaseline|the body shop|bath ?& ?body works|sensatia)\b`)],
  ['Skincare & Kosmetik',rx(String.raw`\b(?:somethinc|wardah|emina|hanasui|dear me beauty|scarlett|ms glow|kahf|l['’]?oreal|pond['’]?s|sociolla)\b`)],
  ['Barber & Salon',rx(String.raw`\b(?:salon|barbershop|barber|potong rambut|pangkas rambut|haircut|creambath|hair spa|hair treatment|cat rambut|hair color|manicure|pedicure|nail art|nail salon|lash lift|eyelash|sulam alis)\b`)],

  ['Makanan & Minuman',rx(String.raw`\b(?:nasi goreng|nasi uduk|nasi kuning|nasi padang|nasi campur|nasi ayam|mie ayam|mi ayam|mie goreng|mi goreng|mie rebus|bakmi|bakso|soto|sop|rawon|rendang|ayam geprek|ayam penyet|ayam bakar|ayam goreng|sate|pecel|gado[ -]?gado|ketoprak|lontong|bubur|seblak|pempek|siomay|batagor|martabak|gorengan|pizza|burger|kebab|steak|sushi|ramen|udon|dimsum|donat|roti|cake|kue|snack|cemilan|jajan|kopi|coffee|latte|americano|cappuccino|espresso|boba|es teh|teh tarik|jus|juice|smoothie|susu|air mineral|makan|makanan|minuman|sarapan|breakfast|lunch|dinner|resto|restaurant|restoran|warung|rumah makan|cafe|kafe|kantin|gofood|go food|grabfood|grab food|shopeefood|shopee food|kfc|mcd|mcdonald['’]?s|hokben|solaria|richeese|yoshinoya|starbucks|kopi kenangan|janji jiwa|mixue|chatime|fore coffee|point coffee|burger king|pizza hut|domino['’]?s|jco|j\.co|breadtalk|bakmi gm|marugame|gokana|es teler 77)\b`)],
  ['Groceries',rx(String.raw`\b(?:grocer(?:y|ies)|belanja bulanan|sembako|beras|telur|sayur|buah|daging|ayam mentah|ikan|seafood|minyak goreng|gula|garam|tepung|santan|bumbu|kecap|saus|mie instan|mi instan|sarden|frozen food|air galon|galon|detergen|deterjen|sabun cuci|sabun piring|pembersih lantai|pewangi pakaian|tisu|tissue|indomaret|alfamart|alfamidi|supermarket|minimarket|hypermart|transmart|superindo|lotte mart|ranch market|farmers market|grand lucky|pasar)\b`)],

  ['BBM',rx(String.raw`\b(?:bensin|bbm|isi bensin|isi bbm|pertalite|pertamax(?: turbo)?|biosolar|bio solar|solar|dexlite|pertamina dex|shell super|shell v-?power|shell diesel|bp 92|bp ultimate|revvo 90|revvo 92|revvo 95|spbu|pom bensin)\b`)],
  ['Transportasi Online',rx(String.raw`\b(?:gojek|goride|gocar|grab bike|grabbike|grab car|grabcar|maxim|inDrive|indrive|ojol|ojek online|taksi online|taxi online)\b`)],
  ['Parkir & Tol',rx(String.raw`\b(?:parkir|parking|tol|e-?toll|etoll|jalan tol)\b`)],
  ['Servis Kendaraan',rx(String.raw`\b(?:ganti oli|oli mesin|oli motor|oli mobil|bengkel|service motor|servis motor|service mobil|servis mobil|tune up|tuneup|sparepart|spare part|ban motor|ban mobil|tambal ban|aki motor|aki mobil|cuci motor|cuci mobil|car wash|steam motor|steam mobil)\b`)],
  ['Transportasi Publik',rx(String.raw`\b(?:taksi|taxi|bus|bis|kereta|krl|mrt|lrt|transjakarta|angkot|ojek|damri|pelni|ferry|feri)\b`)],

  ['Internet & Pulsa',rx(String.raw`\b(?:pulsa|paket data|kuota|internet|wifi|wi-?fi|indihome|biznet|myrepublic|first media|iconnet|telkomsel|by\.u|byu|xl|axis|indosat|im3|tri|three|smartfren)\b`)],
  ['Tagihan Rumah',rx(String.raw`\b(?:listrik|pln|token listrik|air pdam|pdam|tagihan air|gas pgn|ipl|iuran komplek|iuran perumahan|iuran apartemen|service charge apartemen)\b`)],
  ['Kesehatan',rx(String.raw`\b(?:obat|apotek|farmasi|dokter|klinik|rumah sakit|rs\b|vitamin|suplemen|kesehatan|medical|laboratorium|lab\b|cek darah|medical check|bpjs|kacamata|optik|dokter gigi|dental|vaksin|fisioterapi|therapy|terapi|halodoc|alodokter|kimia farma|k24|guardian health)\b`)],
  ['Anak & Bayi',rx(String.raw`\b(?:popok|diapers|pampers|merries|mamy poko|mamypoko|sweety|susu bayi|susu anak|formula bayi|mainan anak|baby|bayi|daycare|pengasuh|baby sitter|stroller|car seat|botol susu|dot bayi|mpasi)\b`)],
  ['Pendidikan',rx(String.raw`\b(?:sekolah|kuliah|spp|ukt|uang sekolah|uang kuliah|kursus|les|bimbel|buku pelajaran|pendidikan|seminar|workshop|sertifikasi|training|pelatihan|udemy|coursera|ruangguru|zenius|quipper)\b`)],

  ['Perlengkapan Rumah',rx(String.raw`\b(?:perabot|furniture|meja|kursi|lemari|kasur|bantal|sprei|bed cover|gorden|tirai|alat dapur|panci|wajan|rice cooker|dispenser|kipas angin|vacuum|rak|tempat sampah|perlengkapan rumah)\b`)],
  ['Perbaikan Rumah',rx(String.raw`\b(?:renovasi|service ac|servis ac|cuci ac|tukang listrik|tukang ledeng|plumber|cat rumah|semen|pasir bangunan|batu bata|genteng|perbaikan rumah|material bangunan)\b`)],
  ['Sewa & Hunian',rx(String.raw`\b(?:sewa rumah|kontrakan|kost|kos\b|sewa apartemen|sewa kamar|cicilan rumah|kpr\b)\b`)],

  ['Fashion',rx(String.raw`\b(?:baju|kaos|t-?shirt|kemeja|celana|jeans|jaket|hoodie|sepatu|sandal|tas|dompet|fashion|pakaian|hijab|jilbab|dress|rok|blouse|bra\b|underwear|pakaian dalam|uniqlo|zara|h&m|h and m|beyond the vines|pull and bear|adidas|nike|puma|new balance|skechers|converse|vans)\b`)],
  ['Elektronik',rx(String.raw`\b(?:hp\b|handphone|smartphone|iphone|ipad|macbook|laptop|komputer|pc\b|keyboard|mouse|charger|kabel data|earphone|earbuds|headset|powerbank|elektronik|gadget|printer|monitor|ssd\b|harddisk|hard disk|flashdisk|flash drive|kamera|camera|tripod|microphone|mic\b|speaker|smartwatch|apple watch|samsung|xiaomi|oppo|vivo|realme|asus|acer|lenovo|logitech)\b`)],
  ['Langganan Digital',rx(String.raw`\b(?:netflix|spotify|youtube premium|icloud|google one|canva|chatgpt|openai|adobe|disney\+?|disney hotstar|viu|prime video|amazon prime|hbo|max\b|wetv|vidio|zoom|microsoft 365|office 365|langganan|subscription)\b`)],
  ['Hiburan',rx(String.raw`\b(?:nonton|bioskop|cinema|xxi\b|cgv\b|cinepolis|game|gaming|steam|playstation|ps\s?plus|xbox|nintendo|karaoke|konser|hiburan|rekreasi|tiket wisata|taman bermain|timezone)\b`)],
  ['Travel',rx(String.raw`\b(?:hotel|penginapan|villa|airbnb|pesawat|flight|tiket pesawat|liburan|wisata|bagasi|traveloka|tiket\.com|agoda|booking\.com|garuda|citilink|lion air|batik air|airasia|super air jet)\b`)],
  ['Donasi & Sosial',rx(String.raw`\b(?:arisan|donasi|sedekah|infaq|infak|zakat|sumbangan|amal|kado|hadiah nikah|amplop|kondangan|traktir teman|traktir keluarga)\b`)],
  ['Pajak & Administrasi',rx(String.raw`\b(?:pajak|pnbp|cukai|pbb|stnk|sim\b|paspor|passport|visa|materai|administrasi|denda|tilang|biaya notaris|notaris)\b`)],
  ['Biaya Bank',rx(String.raw`\b(?:admin bank|biaya admin|biaya transfer|fee transfer|biaya layanan bank|biaya kartu|provisi|biaya atm|biaya rekening)\b`)],
  ['ATK',rx(String.raw`\b(?:atk|alat tulis|kertas|tinta printer|pulpen|bolpoin|pensil|stationery|fotokopi|fotocopy|print dokumen|binder|map dokumen|stapler)\b`)],
  ['Upah & Jasa',rx(String.raw`\b(?:upah|gaji (?:tukang|art|asisten rumah tangga)|honor|ongkos kerja|jasa tukang|jasa servis|service fee|jasa bersih|cleaning service)\b`)],
  ['Dana Darurat',rx(String.raw`\b(?:dana darurat|emergency fund|emergency savings|tabungan darurat)\b`)],
  ['Tabungan & Investasi',rx(String.raw`\b(?:tabungan|menabung|deposito|reksadana|reksa dana|saham|investasi|emas investasi|obligasi|sbn\b|sukuk|bibit|bareksa|ajaib|stockbit)\b`)],
  ['Hewan Peliharaan',rx(String.raw`\b(?:pet\b|kucing|anjing|makanan kucing|makanan anjing|cat food|dog food|vet\b|dokter hewan|grooming hewan|pasir kucing|petshop|pet shop)\b`)],
  ['Hobi & Olahraga',rx(String.raw`\b(?:hobi|hobby|gym|fitness|membership gym|badminton|bulu tangkis|futsal|sepak bola|basket|basketball|tenis|tennis|padel|lari|running|sepeda|cycling|golf|renang|swimming|yoga|pilates|raket|shuttlecock|bola olahraga|jersey olahraga|sepatu lari|sepatu futsal)\b`)],
  ['Cicilan & Utang',rx(String.raw`\b(?:cicilan|angsuran|utang|hutang|paylater|pay later|kartu kredit|credit card|kredivo|akulaku|spaylater|shopee paylater|gopaylater|gopay later|home credit|angsuran kendaraan|cicilan kendaraan)\b`)],
  ['Belanja Lainnya',rx(String.raw`\b(?:belanja|shopping|toko|marketplace|tokopedia|shopee|lazada|blibli|bukalapak)\b`)]
];

const INCOME_RULES=[
  ['Gaji',rx(String.raw`\b(?:gaji|salary|payroll)\b`)],
  ['Bonus & Tunjangan',rx(String.raw`\b(?:bonus|thr|insentif|tunjangan|lembur|overtime)\b`)],
  ['Usaha & Freelance',rx(String.raw`\b(?:usaha|jualan|penjualan|bisnis|omzet|revenue|fee proyek|freelance|project fee|honor proyek)\b`)],
  ['Refund & Cashback',rx(String.raw`\b(?:refund|pengembalian dana|cashback|reimburse|reimbursement)\b`)],
  ['Hadiah & Pemberian',rx(String.raw`\b(?:hadiah|gift|pemberian|uang hadiah)\b`)],
  ['Bunga & Imbal Hasil',rx(String.raw`\b(?:bunga|interest|dividen|dividend|imbal hasil|yield|kupon obligasi|kupon sbn)\b`)]
];

export function normalizeCategoryText(value){
  return String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[’‘`]/g,"'").replace(/[_/\\]+/g,' ').replace(/\s+/g,' ').trim();
}

function classify(rules,text,fallback){
  const normalized=normalizeCategoryText(text);
  for(const [category,pattern] of rules){
    if(pattern.test(normalized)) return {category,confidence:'high'};
  }
  return {category:fallback,confidence:'low'};
}

export function classifyExpense(text){return classify(EXPENSE_RULES,text,'Lainnya');}
export function classifyIncome(text){return classify(INCOME_RULES,text,'Pemasukan Lainnya');}
export function expenseCategoryFromText(text){return classifyExpense(text).category;}
export function incomeCategoryFromText(text){return classifyIncome(text).category;}
export const EXPENSE_CATEGORIES=[
  'Top Up E-Wallet','Tarik Tunai','Skincare','Makeup & Kosmetik','Skincare & Kosmetik','Perawatan Tubuh & Parfum','Barber & Salon','Makanan & Minuman','Groceries','BBM','Transportasi Online','Parkir & Tol','Servis Kendaraan','Transportasi Publik','Internet & Pulsa','Tagihan Rumah','Kesehatan','Anak & Bayi','Pendidikan','Perlengkapan Rumah','Perbaikan Rumah','Sewa & Hunian','Fashion','Elektronik','Langganan Digital','Hiburan','Travel','Hobi & Olahraga','Donasi & Sosial','Pajak & Administrasi','Biaya Bank','Cicilan & Utang','ATK','Upah & Jasa','Dana Darurat','Tabungan & Investasi','Hewan Peliharaan','Belanja Lainnya','Lainnya'
];
export const INCOME_CATEGORIES=['Gaji','Bonus & Tunjangan','Usaha & Freelance','Refund & Cashback','Hadiah & Pemberian','Bunga & Imbal Hasil','Pemasukan Lainnya'];
