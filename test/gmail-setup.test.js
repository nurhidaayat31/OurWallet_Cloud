import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('copies served to the browser match the Gmail integration sources',()=>{
 assert.equal(read('public/gmail/Code.gs.txt'),read('integrations/gmail/Code.gs'));
 assert.equal(read('public/gmail/appsscript.json'),read('integrations/gmail/appsscript.json'));
});

test('a copied script configures itself when installBcaSync runs',()=>{
 const stored={},triggers=[];
 const context=vm.createContext({
  PropertiesService:{getScriptProperties:()=>({getProperty:k=>stored[k]??null,setProperty:(k,v)=>{stored[k]=v;},setProperties:o=>Object.assign(stored,o)})},
  ScriptApp:{getOAuthToken:()=>'x',getProjectTriggers:()=>[],newTrigger:name=>({timeBased:()=>({everyMinutes:()=>({create:()=>triggers.push(name)})})})},
  UrlFetchApp:{fetch:()=>({getResponseCode:()=>200,getContentText:()=>'{}'})},
 });
 const config={OURWALLET_URL:'https://ourwallet-multi.example.workers.dev',OURWALLET_TOKEN:'owe_'+'a'.repeat(64),OURWALLET_BANK:'mandiri'};
 vm.runInContext(`var OW_CONFIG=${JSON.stringify(config)};\n`+read('public/gmail/Code.gs.txt')+'\ninstallBcaSync();',context);
 assert.equal(stored.OURWALLET_TOKEN,config.OURWALLET_TOKEN);
 assert.equal(stored.OURWALLET_BANK,'mandiri');
 assert.deepEqual(triggers,['syncBcaEmails']);
});

test('only an iCloud Shortcut link is offered for installation',async()=>{
 const {DatabaseSync}=await import('node:sqlite');
 const {localAdapter}=await import('./local-adapter.js');
 const {makeApi}=await import('../src/api.js');
 const link='https://www.icloud.com/shortcuts/'+'a'.repeat(32);
 for(const [value,expected] of [[link,link],['javascript:alert(1)',''],[undefined,'']]){
  const api=makeApi(localAdapter(new DatabaseSync(':memory:')),{ALLOW_PASSWORD_AUTH:'1',SESSION_SECRET:'a-long-test-session-secret-for-signatures',SETUP_SECRET:'a-long-test-bootstrap-secret',SHORTCUT_URL:value});
  const setup=await api(new Request('https://app.test/api/setup',{method:'POST',body:JSON.stringify({secret:'a-long-test-bootstrap-secret',name:'A',email:'a@example.com',password:'password-yang-kuat-123'})}));
  const response=await api(new Request('https://app.test/api/shortcut/tokens',{headers:{Cookie:setup.headers.get('set-cookie').split(';')[0]}}));
  assert.equal((await response.json()).installUrl,expected);
 }
});
