import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8').replace(/^boot\(\);$/m,'');
function app(){
 const c=vm.createContext({document:{activeElement:null,listeners:{},addEventListener(type,handler){(this.listeners[type]??=[]).push(handler)}},window:{listeners:{},addEventListener(type,handler){this.listeners[type]=handler}},localStorage:{getItem(){return null}},setInterval(){},setTimeout(){},clearTimeout(){},console});
 vm.runInContext(source+"\nlet renders=0;render=()=>renders++;toast=()=>{};globalThis.app={state,refresh,changeMonth,pages,transactionsPage,budgetPage,useBudgetTemplate,dialog,bindEvents,filteredTransactions,submitModal,get renders(){return renders}}",c);
 c.app.state.data={user:{id:'u',name:'Owner'},members:[{id:'u',name:'Owner'}],accounts:[{id:'a',name:'BCA',kind:'Bank',balance:100}],transactions:[]};c.app.state.month='2026-10';return c;
}
test('month belongs to original transaction filter bar; Budget has its original period input',()=>{
 const c=app(),a=c.app;a.state.view='Transaksi';let html=a.transactionsPage();
 assert.ok(html.includes('<div class="filter-scroll"><input id="month"'));assert.ok(!html.includes('transaction-period'));assert.ok(html.includes('id="tx-type"'));assert.ok(html.includes('id="tx-account"'));assert.ok(html.includes('id="tx-category"'));
 a.state.view='Budget';html=a.budgetPage();assert.ok(html.includes('budget-month-control'));assert.ok(!html.includes('Pakai budget bulan lain'));assert.ok(!html.includes('month-navigator'));
});
test('native dropdown interaction pauses background refresh and an in-flight refresh never replaces active controls',async()=>{
 const c=app(),a=c.app;let calls=0;
 c.request=async p=>{calls++;return p.startsWith('/state')?a.state.data:p.startsWith('/budget?')?{budget:{}}:p.startsWith('/budget-items')?{items:[]}:p==='/goals'?{goals:[]}:{rules:[],instances:[]};};
 c.document.activeElement={tagName:'SELECT'};await a.refresh({notifyFeatureErrors:false});assert.equal(calls,0);assert.equal(a.renders,0);
 c.document.activeElement=null;let release;c.request=async p=>{if(p.startsWith('/state'))return new Promise(resolve=>release=resolve);return {items:[],goals:[],rules:[],instances:[],budget:{}};};
 const pending=a.refresh({notifyFeatureErrors:false});c.document.activeElement={tagName:'SELECT'};release(a.state.data);await pending;assert.equal(a.renders,0);
});
test('native select and month pickers stay mounted while browser UI owns focus',async()=>{
 for(const [type,picker] of [
  ['pointerdown',{tagName:'SELECT',isConnected:true}],
  ['touchstart',{tagName:'INPUT',type:'month',isConnected:true}]
 ]){
  const c=app(),a=c.app;let release;
  c.request=async path=>path.startsWith('/state')?new Promise(resolve=>release=resolve):
    path.startsWith('/budget?')?{budget:{}}:path.startsWith('/budget-items')?{items:[]}:
    path==='/goals'?{goals:[]}:{rules:[],instances:[]};
  const pending=a.refresh();
  c.document.listeners[type][0]({type,target:picker});
  c.document.activeElement={tagName:'BODY'};
  release(a.state.data);await pending;
  assert.equal(a.renders,0,`${type}: OS popup must keep its trigger`);
  await a.refresh({notifyFeatureErrors:false});assert.equal(a.renders,0);
  c.document.listeners.change[0]({target:picker});
  c.request=async path=>path.startsWith('/state')?a.state.data:
    path.startsWith('/budget?')?{budget:{}}:path.startsWith('/budget-items')?{items:[]}:
    path==='/goals'?{goals:[]}:{rules:[],instances:[]};
  await a.refresh({notifyFeatureErrors:false});assert.equal(a.renders,2);
 }
});
test('existing template button opens a choice between default and previous edited budget',()=>{
 const c=app(),a=c.app; a.useBudgetTemplate('u');assert.equal(a.state.modal.type,'budget-template');assert.equal(a.state.modal.sourceMonth,'2026-09');
 const html=a.dialog();assert.ok(html.includes('Template default'));assert.ok(html.includes('Template editan bulan sebelumnya'));assert.ok(html.includes('name="templateMode"'));assert.ok(html.includes('name="sourceMonth"'));
});

test('type, account and category controls have active handlers and actually filter transactions',()=>{
 const c=app(),a=c.app;a.state.data.transactions=[
  {id:'expense',occurred_on:'2026-10-01',type:'expense',title:'Makan',category:'Groceries',account_id:'a',person:'__family__'},
  {id:'income',occurred_on:'2026-10-01',type:'income',title:'Gaji',category:'Gaji',account_id:'b',person:'__family__'}
 ];
 const controls={'#tx-type':{},'#tx-account':{},'#tx-category':{}};
 c.document.querySelector=key=>controls[key]||null;c.document.querySelectorAll=()=>[];
 vm.runInContext('drawRows=()=>{globalThis.latestRows=filteredTransactions().map(t=>t.id)}',c);
 a.bindEvents();
 controls['#tx-type'].onchange({target:{value:'expense'}});assert.equal(c.latestRows.join(','),'expense');
 controls['#tx-type'].onchange({target:{value:''}});controls['#tx-account'].onchange({target:{value:'b'}});assert.equal(c.latestRows.join(','),'income');
 controls['#tx-account'].onchange({target:{value:''}});controls['#tx-category'].onchange({target:{value:'Groceries'}});assert.equal(c.latestRows.join(','),'expense');
});
test('template form sends the selected default or edited source to the correct endpoint',async()=>{
 const c=app(),a=c.app,calls=[];
 c.FormData=class extends Map{constructor(form){super(Object.entries(form.values))}getAll(key){return [this.get(key)].filter(Boolean)}};
 c.request=async(path,method,data)=>{calls.push({path,method,data});return {ok:true}};c.refresh=async()=>{};
 for(const templateMode of ['default','previous']){
  a.useBudgetTemplate('u');const button={disabled:false};const form={values:{templateMode,sourceMonth:'2026-09'},querySelector(){return button}};
  await a.submitModal({preventDefault(){},currentTarget:form});
  const call=calls.at(-1);assert.equal(call.path,templateMode==='default'?'/budget-template':'/budget-copy');assert.equal(call.data.month,'2026-10');assert.equal(call.data.person,'u');
  if(templateMode==='previous')assert.equal(call.data.sourceMonth,'2026-09');
  assert.equal(button.disabled,false);assert.equal(a.state.modal,null);
 }
});
test('delete budget opens an explicit scope/month confirmation and submits only that scope',async()=>{
 const c=app(),a=c.app;a.state.budgetScope='u';a.state.budgetItems=[{id:'budget',member_id:'u',owner_type:'member',person:'Owner',group_name:'primary',label:'Makan',categories:'Groceries',target_max:100,target_min:100}];
 assert.ok(a.budgetPage().includes('Hapus budget bulan ini'));
 a.state.modal={type:'delete-budget-scope',person:'u',month:'2026-10'};const html=a.dialog();assert.ok(html.includes('Owner'));assert.ok(html.includes('Oktober 2026'));assert.ok(html.includes('Ya, hapus budget'));
 c.FormData=class extends Map{constructor(){super()}};let call;c.request=async(path,method)=>{call={path,method};return {ok:true,deleted:1}};c.refresh=async()=>{};
 const button={disabled:false};await a.submitModal({preventDefault(){},currentTarget:{querySelector(){return button}}});
 assert.equal(call.path,'/budget-items?month=2026-10&person=u');assert.equal(call.method,'DELETE');assert.equal(a.state.modal,null);
});

test('a refresh started on another tab cannot redraw settings after navigation',async()=>{
 const c=app(),a=c.app;
 let release;
 c.request=async path=>path.startsWith('/state')?new Promise(resolve=>release=resolve):
   path.startsWith('/budget?')?{budget:{}}:path.startsWith('/budget-items')?{items:[]}:
   path==='/goals'?{goals:[]}:{rules:[],instances:[]};
 const pending=a.refresh();
 a.state.view='Pengaturan';
 release(a.state.data);
 await pending;
 assert.equal(a.renders,0);
});

test('a delayed settings load updates its sections without rerendering the app',async()=>{
 const c=app(),a=c.app;
 a.state.view='Pengaturan';
 const email={isConnected:true,contains:()=>false};
 const shortcut={isConnected:true};
 c.document.querySelector=selector=>({'#email-settings-data':email,'#shortcut-token-data':shortcut}[selector]||null);
 c.document.querySelectorAll=()=>[];
 c.request=async path=>path==='/shortcut/tokens'?{tokens:[]}:path==='/email/integrations'?{integrations:[]}:{imports:[]};
 await vm.runInContext('populateSettings()',c);
 assert.equal(a.renders,0);
 assert.match(email.innerHTML,/Aturan Otomasi/);
 assert.doesNotMatch(email.innerHTML,/id="email-status-filter"/);
 assert.equal(shortcut.innerHTML,'');
});

test('all eight tabs render with a bank account and a recorded transaction',()=>{
 const c=app(),a=c.app;
 a.state.data.household={name:'Test family'};
 a.state.data.accounts[0].kind='Rekening bank';
 a.state.data.transactions=[{id:'tx',title:'Kopi',type:'expense',category:'Makanan & Minuman',amount:100,account_id:'a',occurred_on:'2026-10-03'}];
 const expected={
  Beranda:'data-toggle-balance',Transaksi:'id="tx-account"',Rekening:'data-modal="edit-account"',
  Budget:'id="budget-default-scope"',Kalender:'data-calendar-date',Goals:'data-modal="goal"',
  Laporan:'id="month"',Pengaturan:'id="email-integration-form"',
 };
 assert.deepEqual(Object.keys(a.pages),Object.keys(expected));
 for(const [view,control] of Object.entries(expected)){
  a.state.view=view;
  assert.ok(a.pages[view]().includes(control),view);
 }
});

test('transaction refresh updates rows even when browser focus is on BODY without rebuilding the controls',async()=>{
 const c=app(),a=c.app;
 a.state.view='Transaksi';
 c.document.querySelector=()=>null;
 c.document.activeElement={tagName:'BODY'};
 c.request=async path=>path.startsWith('/state')?a.state.data:{budget:null,items:[],goals:[],rules:[],instances:[]};
 vm.runInContext('globalThis.rowUpdates=0;drawRows=()=>globalThis.rowUpdates++;',c);
 await a.refresh({notifyFeatureErrors:false});
 assert.equal(a.renders,0);
 assert.equal(c.rowUpdates,2);
});

test('changing the transaction month preserves the other filters and search controls',async()=>{
 const c=app(),a=c.app;
 a.state.view='Transaksi';
 a.state.search='kopi';
 a.state.txType='expense';
 const monthInput={value:'2026-09',disabled:false};
 c.document.querySelector=selector=>selector==='#month'?monthInput:null;
 c.request=async path=>path.startsWith('/state')?a.state.data:{budget:null,items:[]};
 vm.runInContext('globalThis.rowUpdates=0;drawRows=()=>globalThis.rowUpdates++;',c);
 await a.changeMonth('2026-09');
 assert.equal(a.renders,0);
 assert.equal(c.rowUpdates,1);
 assert.equal(monthInput.disabled,false);
 assert.equal(monthInput.value,'2026-09');
 assert.equal(a.state.search,'kopi');
 assert.equal(a.state.txType,'expense');
});

test('window focus does not reload the settings page or its controls',()=>{
 const c=app(),a=c.app;
 a.state.view='Pengaturan';
 c.document.visibilityState='visible';
 let calls=0;
 c.request=async()=>{calls++;};
 c.window.listeners.focus();
 assert.equal(calls,0);
 assert.equal(a.renders,0);
});

test('clicks from BCA fields and transaction filters never reach a font-size action on the document root',()=>{
 const c=app(),a=c.app;
 const root={dataset:{fontSize:'plus5'},setAttribute(name,value){if(name==='data-font-size')this.dataset.fontSize=value;}};
 const makeFontButton=fontSizeOption=>({
  dataset:{fontSizeOption},classList:{toggle(name,selected){this.selected=selected;}},
  setAttribute(name,value){this[name]=value;},
 });
 const normal=makeFontButton('normal'),larger=makeFontButton('large115');
 c.document.documentElement=root;
 c.document.querySelector=()=>null;
 c.document.querySelectorAll=selector=>{
  if(selector==='[data-font-size]')return [root];
  if(selector==='button[data-font-size-option]')return [normal,larger];
  return [];
 };
 for(const [view,ids] of [
  ['Pengaturan',['email-mask','email-account','email-mode']],
  ['Transaksi',['search','tx-type','tx-account','tx-category']],
 ]){
  a.state.view=view;
  a.bindEvents();
  for(const id of ids){
   const field={id,tagName:id==='email-mask'||id==='search'?'INPUT':'SELECT'};
   c.document.activeElement=field;
   root.onclick?.({target:field,currentTarget:root});
   assert.equal(a.renders,0,id);
   assert.equal(c.document.activeElement,field);
  }
 }
 assert.equal(root.onclick,undefined);
 larger.onclick();
 assert.equal(root.dataset.fontSize,'large115');
 assert.equal(a.state.fontSize,'large115');
 assert.equal(larger.classList.selected,true);
 assert.equal(larger['aria-pressed'],'true');
 assert.equal(normal['aria-pressed'],'false');
 assert.equal(a.renders,0);
});

test('settings shortcut opens pending imports and the email filter updates the panel without replacing the page',async()=>{
 const c=app(),a=c.app;
 a.state.view='Pengaturan';
 a.state.emailStatusFilter='posted';
 a.state.emailLoaded=true;
 a.state.emailImports=[{id:'previously-posted'}];
 const link={dataset:{view:'Transaksi',transactionSection:'email'}};
 const count={},panel={},filter={value:'posted'};
 c.URLSearchParams=URLSearchParams;
 c.window.scrollTo=()=>{};
 c.document.querySelector=selector=>({'#email-review-count':count,'#email-import-data':panel,'#email-status-filter':filter}[selector]||null);
 c.document.querySelectorAll=selector=>selector==='[data-view]'?[link]:[];
 const requests=[];
 c.request=async path=>{
  requests.push(path);
  return {counts:{review:3},imports:[]};
 };
 a.bindEvents();
 await link.onclick();
 assert.equal(a.state.view,'Transaksi');
 assert.equal(a.state.transactionSection,'email');
 assert.deepEqual(requests,['/email/imports?status=review']);
 assert.equal(count.textContent,3);
 assert.match(panel.innerHTML,/Riwayat email/);
 assert.equal(a.renders,1);

 await filter.onchange({currentTarget:filter,preventDefault(){}});
 assert.equal(a.state.emailStatusFilter,'posted');
 assert.deepEqual(requests,['/email/imports?status=review','/email/imports?status=posted']);
 assert.equal(a.renders,1);
});
