import test from 'node:test';
import assert from 'node:assert/strict';
import {tursoAdapter} from '../src/db.js';
test('Turso adapter sends bound parameters server-side and decodes rows',async()=>{
 const original=globalThis.fetch;
 try{globalThis.fetch=async(url,options)=>{
  assert.equal(url,'https://example.turso.io/v2/pipeline');assert.equal(options.headers.Authorization,'Bearer token');
  const data=JSON.parse(options.body);assert.equal(data.requests[0].stmt.args[0].value,'42');
  return new Response(JSON.stringify({results:[{type:'ok',response:{type:'execute',result:{cols:[{name:'value'}],rows:[[{type:'integer',value:'42'}]],affected_row_count:0}}},{type:'ok',response:{type:'close'}}]}),{status:200});
 };
 const result=await tursoAdapter({TURSO_DATABASE_URL:'libsql://example.turso.io',TURSO_AUTH_TOKEN:'token'}).exec('SELECT ? AS value',[42]);assert.deepEqual(result.rows,[{value:42}]);
 }finally{globalThis.fetch=original}
});
