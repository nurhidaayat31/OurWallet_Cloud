import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';

test('Worker reuses its API handler so core schema initialization runs once per isolate',async()=>{
 const original=globalThis.fetch;
 const statements=[];
 globalThis.fetch=async (_url,opts)=>{
  const sql=JSON.parse(opts.body).requests[0].stmt.sql;
  statements.push(sql);
  return new Response(JSON.stringify({results:[{type:'ok',response:{result:{cols:[{name:'n'}],rows:[[{type:'integer',value:'0'}]],affected_row_count:0}}}]}),{status:200});
 };
 try{
  const env={TURSO_DATABASE_URL:'libsql://example.turso.io',TURSO_AUTH_TOKEN:'test',ALLOW_PASSWORD_AUTH:'1',SESSION_SECRET:'a-long-test-session-secret-for-signatures'};
  for(let i=0;i<2;i++){
   const response=await worker.fetch(new Request('https://example.com/api/status'),env);
   assert.equal(response.status,200);
  }
  assert.equal(statements.filter(s=>s.startsWith('CREATE ')).length,12);
  assert.equal(statements.filter(s=>s.startsWith('SELECT COUNT')).length,2);
 }finally{globalThis.fetch=original;}
});
