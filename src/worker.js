import {secure,loginLimit} from './security.js';
import {tursoAdapter} from './db.js';
import {makeApi} from './api.js';
let apiHandler;
export default {
 async fetch(request,env){
  if(new URL(request.url).pathname.startsWith('/api/')){
   const limited=await loginLimit(request,env);if(limited)return limited;
   if(!env.TURSO_DATABASE_URL||!env.TURSO_AUTH_TOKEN) return secure(new Response(JSON.stringify({error:'Koneksi database Turso belum dikonfigurasi.'}),{status:503,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}}));
   apiHandler??=makeApi(tursoAdapter(env),env);
   return secure(await apiHandler(request));
  }
  return env.ASSETS.fetch(request);
 }
};
