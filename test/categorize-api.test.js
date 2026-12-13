import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {localAdapter} from './local-adapter.js';
import {makeApi} from '../src/api.js';

test('web categorization endpoint returns smart category for manual transaction form',async()=>{
  const database=new DatabaseSync(':memory:');
  const api=makeApi(localAdapter(database),{ALLOW_PASSWORD_AUTH:'1',SESSION_SECRET:'a-long-test-session-secret-for-signatures',SETUP_SECRET:'a-long-test-bootstrap-secret'});
  let cookie='';
  const call=async(path,method='GET',data)=>{
    const response=await api(new Request('https://example.com/api'+path,{method,headers:{...(cookie?{Cookie:cookie}:{}),'Content-Type':'application/json'},body:data?JSON.stringify(data):undefined}));
    return {status:response.status,data:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};
  };
  const setup=await call('/setup','POST',{secret:'a-long-test-bootstrap-secret',name:'User',email:'a@example.com',password:'password-yang-kuat-123'});cookie=setup.cookie;
  const skincare=await call('/categorize','POST',{type:'expense',text:'beli COSRX snail mucin'});
  assert.equal(skincare.status,200);assert.equal(skincare.data.category,'Skincare');
  const food=await call('/categorize','POST',{type:'expense',text:'nasi goreng dan es teh'});
  assert.equal(food.data.category,'Makanan & Minuman');
  const income=await call('/categorize','POST',{type:'income',text:'fee freelance project'});
  assert.equal(income.data.category,'Usaha & Freelance');
  database.close();
});
