import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../public/diagnostik.js',import.meta.url),'utf8').replace(/^runChecks\(\);$/m,'');
const appSource=readFileSync(new URL('../public/app.js',import.meta.url),'utf8').replace(/^boot\(\);$/m,'');
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json','cf-ray':'abc123-SIN'}});

function diagnostics(fetch,events=[],options={}){
 const elements=new Map();
 function create(){
  return {dataset:{},listeners:{},children:[],addEventListener(name,handler){this.listeners[name]=handler;},
   append(...children){this.children.push(...children);},replaceChildren(){this.children=[];}};
 }
 const document={createElement:create,getElementById(id){if(!elements.has(id))elements.set(id,create());return elements.get(id);}};
 const context=vm.createContext({document,fetch,AbortSignal:options.AbortSignal||AbortSignal,performance,sessionStorage:{getItem(){return JSON.stringify(events);}}});
 vm.runInContext(source+'\nglobalThis.check=runChecks;',context);
 return {check:context.check,elements};
}

test('diagnostics reports deployed assets, healthy database, and a login-required session',async()=>{
 const paths=[];
 const app=diagnostics(async path=>{
  paths.push(path);
  if(path==='/')return new Response('<script src="/app.js?v=2.20.6"></script>',{headers:{'content-type':'text/html'}});
  if(path.startsWith('/app.js'))return new Response('',{headers:{'content-type':'text/javascript'}});
  if(path==='/api/health')return json({ok:true,database:'connected'});
  if(path==='/api/status')return json({setup:false});
  return json({error:'Silakan masuk.'},401);
 });
 await app.check();
 const report=app.elements.get('report').textContent;
 assert.match(report,/Versi 2\.20\.6/);
 assert.match(report,/JavaScript tersedia/);
 assert.match(report,/Perlu login · HTTP 401/);
 assert.match(report,/Terhubung · HTTP 200/);
 assert.ok(!paths.includes('/api/email/integrations'));
 assert.equal(app.elements.get('copy').disabled,false);
});

test('diagnostics reports the server code while excluding private API and trace content',async()=>{
 const app=diagnostics(async path=>{
  if(path==='/api/health')return json({error:'Internal token-private Kode: ab12cd34'},500);
  if(path.startsWith('/api/state'))return json({user:{email:'private@example.test'},accounts:[{name:'private account'}]});
  if(path==='/api/email/integrations')return json({integrations:[{active:1,last_attempt:new Date().toISOString(),account_mask:'1234****99'}]});
  return json({setup:false});
 },[
  {kind:'ui',at:Date.now(),action:'ketik',view:'Pengaturan',control:'email-mask',value:'private mask'},
  {kind:'api',at:Date.now(),path:'/api/state?private',status:200,ms:10},
 ]);
 await app.check();
 const report=app.elements.get('report').textContent;
 assert.match(report,/kode ab12cd34/);
 assert.match(report,/Ray ID abc123-SIN/);
 assert.match(report,/Integrasi aktif/);
 assert.match(report,/ketik · email-mask/);
 assert.doesNotMatch(report,/private|1234/);
});

test('diagnostics reports a timed-out check and restores the retry button',async()=>{
 const controller=new AbortController();
 const app=diagnostics(async (path,{signal})=>{
  if(path!=='/api/health')return json({setup:false});
  return new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
 },[],{AbortSignal:{timeout(){return controller.signal;}}});
 const pending=app.check();
 controller.abort();
 await pending;
 assert.match(app.elements.get('report').textContent,/Worker dan database .*Melebihi 20 detik/);
 assert.equal(app.elements.get('run').disabled,false);
});

test('opt-in recorder captures selected routes and input events without values',async()=>{
 const entries=new Map(),listeners={};
 const context=vm.createContext({
  document:{addEventListener(type,handler){(listeners[type]??=[]).push(handler);}},
  window:{addEventListener(){}},location:{search:'?debug=1'},URLSearchParams,
  sessionStorage:{getItem:key=>entries.get(key),setItem:(key,value)=>entries.set(key,value)},
  localStorage:{getItem(){return null;}},setInterval(){},AbortSignal,
  fetch:async()=>json({error:'private response Kode: ab12cd34'},500),
 });
 vm.runInContext(appSource+'\nglobalThis.send=request;',context);
 listeners.input[0]({target:{id:'email-mask',value:'private mask'}});
 await assert.rejects(context.send('/state?month=private'),/Kode/);
 const record=entries.get('ourwallet-debug-events');
 assert.match(record,/"control":"email-mask"/);
 assert.match(record,/"path":"\/api\/state"/);
 assert.match(record,/"code":"ab12cd34"/);
 assert.doesNotMatch(record,/private/);
});
