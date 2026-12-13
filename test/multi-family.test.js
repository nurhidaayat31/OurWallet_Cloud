import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {localAdapter} from './local-adapter.js';
import {makeApi} from '../src/api.js';

const env={SESSION_SECRET:'a-long-test-session-secret-for-signatures',GOOGLE_CLIENT_ID:'client-id',GOOGLE_CLIENT_SECRET:'client-secret',SIGNUP_CODE:'kode-daftar-rahasia'};
const jwt=claims=>'x.'+Buffer.from(JSON.stringify(claims)).toString('base64url')+'.x';
const cookies=response=>Object.fromEntries(response.headers.getSetCookie().map(c=>c.split(';')[0].split(/=(.*)/s).slice(0,2)));

function setup(){
 const api=makeApi(localAdapter(new DatabaseSync(':memory:')),env);
 const call=async(path,{method='GET',data,cookie}={})=>api(new Request('https://app.test/api'+path,{method,headers:cookie?{Cookie:cookie}:{},body:data?JSON.stringify(data):undefined}));
 async function google(who,override={}){
  const start=await call('/auth/google/start');
  const url=new URL(start.headers.get('location'));
  const real=globalThis.fetch;
  globalThis.fetch=async()=>Response.json({id_token:jwt({iss:'https://accounts.google.com',aud:env.GOOGLE_CLIENT_ID,exp:Date.now()/1000+60,nonce:url.searchParams.get('nonce'),email_verified:true,sub:'sub-'+who,email:who+'@gmail.com',name:who,...override})});
  try{return await call(`/auth/google/callback?code=abc&state=${url.searchParams.get('state')}`,{cookie:`ow_oauth=${cookies(start).ow_oauth}`});}
  finally{globalThis.fetch=real;}
 }
 async function join(who,data){
  const pending=`ow_pending=${cookies(await google(who)).ow_pending}`;
  const response=await call('/register',{method:'POST',data,cookie:pending});
  return {status:response.status,cookie:`ourwallet_session=${cookies(response).ourwallet_session}`};
 }
 return {call,google,join};
}
const family=name=>({householdName:name,signupCode:env.SIGNUP_CODE});

test('two families cannot see or change each other data',async()=>{
 const {call,join}=setup();
 const a=await join('ani',family('A')),b=await join('budi',family('B'));
 assert.equal(a.status,201);assert.equal(b.status,201);
 assert.equal((await call('/accounts',{method:'POST',cookie:a.cookie,data:{name:'BCA A',holder:'Ani',kind:'Rekening bank',openingBalance:1000}})).status,201);
 const accountA=(await (await call('/state',{cookie:a.cookie})).json()).accounts[0].id;
 const stateB=await (await call('/state',{cookie:b.cookie})).json();
 assert.equal(stateB.accounts.length,0);assert.equal(stateB.members.length,1);assert.equal(stateB.household.name,'B');
 assert.notEqual((await call('/accounts/'+accountA,{method:'DELETE',cookie:b.cookie})).status,200);
 assert.notEqual((await call('/transactions',{method:'POST',cookie:b.cookie,data:{type:'expense',amount:10,title:'x',date:'2026-12-13',accountId:accountA,person:'Keluarga'}})).status,201);
});

test('invite works once, owner can remove a member, and members cannot manage',async()=>{
 const {call,join,google}=setup();
 const owner=await join('ani',family('A'));
 const {code}=await (await call('/invites',{method:'POST',cookie:owner.cookie})).json();
 const member=await join('cici',{inviteCode:code.toLowerCase()});
 assert.equal(member.status,201);
 assert.equal((await join('dodi',{inviteCode:code})).status,403);
 assert.equal((await call('/invites',{method:'POST',cookie:member.cookie})).status,403);
 assert.ok(cookies(await google('cici')).ourwallet_session,'returning user signs in directly');
 const {members}=await (await call('/state',{cookie:owner.cookie})).json();
 const cici=members.find(m=>m.email==='cici@gmail.com'),other=await join('budi',family('B'));
 assert.equal((await call('/members/'+cici.id,{method:'DELETE',cookie:other.cookie})).status,404);
 assert.equal((await call('/members/'+cici.id,{method:'DELETE',cookie:owner.cookie})).status,200);
 assert.equal((await call('/state',{cookie:member.cookie})).status,401);
});

test('unsafe sign-ups and forged Google responses are refused',async()=>{
 const {call,join,google}=setup();
 assert.equal((await join('ani',{householdName:'A',signupCode:'salah'})).status,403);
 for(const bad of [{aud:'lain'},{email_verified:false},{nonce:'lain'},{exp:1}]){
  const c=cookies(await google('eve',bad));assert.ok(!c.ourwallet_session&&!c.ow_pending);
 }
 for(const path of ['/setup','/login','/members'])assert.equal((await call(path,{method:'POST',data:{}})).status,404);
 assert.equal((await call('/register',{method:'POST',data:family('A'),cookie:'ow_pending=palsu.palsu'})).status,401);
});

test('existing legacy password user automatically links to verified Google login with same email',async()=>{
 const db=localAdapter(new DatabaseSync(':memory:'));
 const passwordApi=makeApi(db,{...env,ALLOW_PASSWORD_AUTH:'1',SETUP_SECRET:'a-long-test-bootstrap-secret'});
 const boot=await passwordApi(new Request('https://app.test/api/setup',{method:'POST',body:JSON.stringify({secret:'a-long-test-bootstrap-secret',householdName:'Keluarga Lama',name:'Pemilik Lama',email:'lama@gmail.com',password:'password-yang-kuat-123'})}));
 assert.equal(boot.status,201);
 const bootCookie=boot.headers.get('set-cookie').split(';')[0];
 assert.equal((await passwordApi(new Request('https://app.test/api/accounts',{method:'POST',headers:{Cookie:bootCookie},body:JSON.stringify({name:'BCA Utama',holder:'Pemilik Lama',kind:'Rekening bank',openingBalance:2500000})}))).status,201);

 const googleApi=makeApi(db,env);
 const start=await googleApi(new Request('https://app.test/api/auth/google/start'));
 const url=new URL(start.headers.get('location'));
 const real=globalThis.fetch;
 globalThis.fetch=async()=>Response.json({id_token:jwt({iss:'https://accounts.google.com',aud:env.GOOGLE_CLIENT_ID,exp:Date.now()/1000+60,nonce:url.searchParams.get('nonce'),email_verified:true,sub:'sub-lama',email:'lama@gmail.com',name:'Pemilik Lama'})});
 let callback;
 try{callback=await googleApi(new Request(`https://app.test/api/auth/google/callback?code=abc&state=${url.searchParams.get('state')}`,{headers:{Cookie:`ow_oauth=${cookies(start).ow_oauth}`}}));}
 finally{globalThis.fetch=real;}
 const c=cookies(callback);
 assert.ok(c.ourwallet_session,'legacy account signs straight in without registration deadlock');
 assert.ok(!c.ow_pending);
 const state=await (await googleApi(new Request('https://app.test/api/state',{headers:{Cookie:`ourwallet_session=${c.ourwallet_session}`}}))).json();
 assert.equal(state.household.name,'Keluarga Lama');
 assert.equal(state.accounts.length,1);
 assert.equal(state.accounts[0].name,'BCA Utama');
});
