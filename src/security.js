export const securityHeaders={
 'X-Content-Type-Options':'nosniff',
 'X-Frame-Options':'DENY',
 'Referrer-Policy':'no-referrer',
 'Permissions-Policy':'camera=(), microphone=(), geolocation=()',
 'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
};
export function secure(response){const result=new Response(response.body,response);for(const [key,value] of Object.entries(securityHeaders))result.headers.set(key,value);return result;}
export async function loginLimit(request,env){
 if(!['/api/login','/api/register'].includes(new URL(request.url).pathname)||request.method!=='POST')return null;
 if(!env.AUTH_RATE_LIMITER&&!env.AUTH_IP_RATE_LIMITER)return null;
 const {readJson}=await import('./request.js');let data;
 try{data=await readJson(request.clone());}catch{return secure(Response.json({error:'Format permintaan tidak valid.'},{status:400,headers:{'Cache-Control':'no-store'}}));}
 const ip=request.headers.get('CF-Connecting-IP')||'local';
 const digest=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
 try{
  const pair=await digest(ip+'|'+String(data.email||'').trim().toLowerCase());
  const pairAllowed=!env.AUTH_RATE_LIMITER||(await env.AUTH_RATE_LIMITER.limit({key:pair})).success;
  const ipAllowed=!env.AUTH_IP_RATE_LIMITER||(await env.AUTH_IP_RATE_LIMITER.limit({key:await digest(ip)})).success;
  if(!pairAllowed||!ipAllowed)return secure(Response.json({error:'Terlalu banyak percobaan. Tunggu satu menit.'},{status:429,headers:{'Retry-After':'60','Cache-Control':'no-store'}}));
 }catch{return secure(Response.json({error:'Pemeriksaan akses sementara tidak tersedia.'},{status:503,headers:{'Retry-After':'60','Cache-Control':'no-store'}}));}
 return null;
}
