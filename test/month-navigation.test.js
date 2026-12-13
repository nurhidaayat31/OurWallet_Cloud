import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8').replace(/^boot\(\);$/m,'');
function app(){
 const context=vm.createContext({document:{addEventListener(){},querySelector(){return null;}},window:{addEventListener(){}},localStorage:{getItem(){return null}},setInterval(){},setTimeout(){},clearTimeout(){},console});
 vm.runInContext(source+'\nrender=()=>{};toast=message=>{globalThis.lastToast=message};globalThis.app={state,shiftMonth,changeMonth,monthNavigator,copyBudgetFromMonth,filteredTransactions};',context);
 return context;
}
test('month navigation wraps years, loads month history and preserves transaction filters',async()=>{
 const c=app(),a=c.app;
 assert.equal(a.shiftMonth('2026-01',-1),'2025-12');assert.equal(a.shiftMonth('2025-12',1),'2026-01');
 a.state.month='2026-01';a.state.search='lama';a.state.txType='expense';a.state.data={transactions:[],accounts:[]};
 const paths=[];
 c.request=async path=>{paths.push(path);return path.startsWith('/state')?{transactions:[{id:'old',occurred_on:'2025-12-04',type:'expense',title:'lama',person:'__family__',category:'Groceries',amount:1}],accounts:[],members:[]}:path.startsWith('/budget?')?{budget:{month:'2025-12'}}:{items:[]};};
 await a.changeMonth('2025-12');assert.equal(a.state.month,'2025-12');assert.equal(a.state.monthLoading,false);
 assert.ok(paths.includes('/state?month=2025-12'));assert.equal(a.filteredTransactions().length,1);assert.equal(a.state.search,'lama');assert.equal(a.state.txType,'expense');
 assert.match(a.monthNavigator(),/Bulan sebelumnya/);assert.match(a.monthNavigator(),/Bulan berikutnya/);assert.match(a.monthNavigator(),/Bulan ini/);
 c.request=async()=>{throw Error('Koneksi putus')};await a.changeMonth('2026-02');assert.equal(a.state.month,'2025-12');assert.equal(a.state.monthLoading,false);assert.equal(c.lastToast,'Koneksi putus');
 await a.changeMonth('');assert.equal(a.state.month,'2025-12');
});
test('copy form submits the selected source, destination and scope and refreshes copied items',async()=>{
 const c=app(),a=c.app;a.state.month='2026-01';a.state.budgetScope='__family__';
 const button={disabled:false},form={querySelector(selector){return selector==='[type=submit]'?button:{value:'2025-12'}}},calls=[];
 c.request=async(path,method,data)=>{calls.push({path,method,data});return path==='/budget-copy'?{copied:1}:{items:[{id:'copy',label:'Dapur'}]};};
 await a.copyBudgetFromMonth({preventDefault(){},currentTarget:form});
 assert.equal(calls[0].path,'/budget-copy');assert.equal(calls[0].data.sourceMonth,'2025-12');assert.equal(calls[0].data.month,'2026-01');assert.equal(calls[0].data.person,'__family__');assert.equal(a.state.budgetItems[0].label,'Dapur');assert.equal(button.disabled,false);
});
