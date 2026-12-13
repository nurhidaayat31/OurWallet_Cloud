import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8').replace(/^boot\(\);$/m,'');
const json=(body,status=200)=>new Response(JSON.stringify(body),{status});
const dashboardData={
 user:{id:'u',name:'Owner',role:'owner'},
 household:{name:'Keluarga'},
 members:[],accounts:[],transactions:[],
};
const featureData={budget:null,items:[],goals:[],rules:[],instances:[]};

function startup(fetch,options={}){
 const elements={'#app':{innerHTML:'Memuat ourWallet…'},'#retry-startup':{},'#login-form':{},'#login-error':{}};
 const document={
  activeElement:options.activeElement,
  documentElement:{setAttribute(){}},
  querySelector:selector=>elements[selector]||null,
  querySelectorAll:()=>[],
  addEventListener(){},
 };
 let reloads=0;
 const context=vm.createContext({
  document,window:{addEventListener(){}},localStorage:{getItem(){return null;},setItem(){}},
  location:{reload(){reloads++;}},setInterval(){},fetch,
  AbortSignal:options.AbortSignal||AbortSignal,
  FormData:class extends Map{constructor(form){super(Object.entries(form.values));}},
 });
 vm.runInContext(source+'\nglobalThis.start=boot;',context);
 return {start:context.start,elements,get reloads(){return reloads;}};
}

test('startup opens login for a 401 even if the error text does not say masuk',async()=>{
 const paths=[];
 const app=startup(async path=>{
  paths.push(path.split('?')[0]);
  return path.startsWith('/api/state')?json({error:'Sesi tidak berlaku.'},401):json({setup:false});
 });
 await app.start();
 assert.deepEqual(paths,['/api/state','/api/status']);
 assert.match(app.elements['#app'].innerHTML,/Masuk ke ourWallet/);
});

test('a failed account status request shows a retry action instead of leaving startup on loading',async()=>{
 const app=startup(async path=>path.startsWith('/api/state')?json({error:'Silakan masuk.'},401):json({error:'Database <terputus>'},503));
 await app.start();
 assert.match(app.elements['#app'].innerHTML,/Database &lt;terputus&gt;/);
 assert.match(app.elements['#app'].innerHTML,/id="retry-startup"/);
 app.elements['#retry-startup'].onclick();
 assert.equal(app.reloads,1);
});

test('a stalled startup request leaves the loading screen after the read timeout',async()=>{
 const controller=new AbortController();
 const app=startup((_path,{signal})=>new Promise((_resolve,reject)=>{
  signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
 }),{AbortSignal:{timeout(ms){assert.equal(ms,20000);return controller.signal;}}});
 const pending=app.start();
 controller.abort();
 await pending;
 assert.match(app.elements['#app'].innerHTML,/belum merespons dalam 20 detik/);
});

test('successful startup and login render the dashboard even when an input owns focus',async()=>{
 const activeElement={tagName:'INPUT'};
 const loggedIn=startup(async path=>json(path.startsWith('/api/state')?dashboardData:featureData),{activeElement});
 await loggedIn.start();
 assert.match(loggedIn.elements['#app'].innerHTML,/class="app-shell"/);

 let signedIn=false;
 const app=startup(async path=>{
  if(path.startsWith('/api/state'))return signedIn?json(dashboardData):json({error:'Sesi berakhir.'},401);
  if(path==='/api/status')return json({setup:false});
  if(path==='/api/login'){signedIn=true;return json({ok:true});}
  return json(featureData);
 },{activeElement});
 await app.start();
 const button={disabled:false};
 const form={values:{email:'test@example.test',password:'test-passphrase'},querySelector:()=>button};
 await app.elements['#login-form'].onsubmit({currentTarget:form,preventDefault(){}});
 assert.match(app.elements['#app'].innerHTML,/class="app-shell"/);
 assert.equal(button.disabled,false);
});
