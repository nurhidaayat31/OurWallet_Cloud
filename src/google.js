// Masuk dengan Google (OpenID Connect, authorization code + PKCE) dan cookie singkatnya.
const enc=new TextEncoder();
const b64=bytes=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const unb64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
export const random=(n=32)=>b64(crypto.getRandomValues(new Uint8Array(n)));
const hmacKey=secret=>crypto.subtle.importKey('raw',enc.encode('oauth:'+secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
async function seal(value,secret,seconds){
 const data=b64(enc.encode(JSON.stringify({...value,exp:Date.now()+seconds*1000})));
 return `${data}.${b64(new Uint8Array(await crypto.subtle.sign('HMAC',await hmacKey(secret),enc.encode(data))))}`;
}
async function open(value,secret){
 try{
  const [data,sig]=value.split('.');
  if(!await crypto.subtle.verify('HMAC',await hmacKey(secret),unb64(sig),enc.encode(data)))return null;
  const payload=JSON.parse(new TextDecoder().decode(unb64(data)));
  return payload.exp>Date.now()?payload:null;
 }catch{return null;}
}
const readCookie=(request,name)=>request.headers.get('Cookie')?.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`))?.[1]||'';
export const cookie=(request,name,value,maxAge)=>`${name}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${new URL(request.url).protocol==='https:'?'; Secure':''}`;
export const googleEnabled=env=>Boolean(env.GOOGLE_CLIENT_ID&&env.GOOGLE_CLIENT_SECRET);
export const pendingProfile=(request,env)=>open(readCookie(request,'ow_pending'),env.SESSION_SECRET);
const redirectUri=request=>new URL('/api/auth/google/callback',request.url).href;
function redirect(location,cookies=[]){
 const headers=new Headers({Location:location,'Cache-Control':'no-store'});
 for(const c of cookies)headers.append('Set-Cookie',c);
 return new Response(null,{status:302,headers});
}
export async function googleStart(request,env){
 const state=random(),nonce=random(),verifier=random(48);
 const challenge=b64(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(verifier))));
 const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');
 url.search=new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,redirect_uri:redirectUri(request),response_type:'code',scope:'openid email profile',state,nonce,code_challenge:challenge,code_challenge_method:'S256',prompt:'select_account'});
 return redirect(url.href,[cookie(request,'ow_oauth',await seal({state,nonce,verifier},env.SESSION_SECRET,600),600)]);
}
// Mengembalikan {profile} bila Google membuktikan pemilik email, atau {error}.
export async function googleProfile(request,env,fetcher=fetch){
 const query=new URL(request.url).searchParams;
 const saved=await open(readCookie(request,'ow_oauth'),env.SESSION_SECRET);
 if(!saved||!query.get('code')||query.get('state')!==saved.state)return {error:'sesi'};
 const response=await fetcher('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({code:query.get('code'),client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,redirect_uri:redirectUri(request),grant_type:'authorization_code',code_verifier:saved.verifier})});
 if(!response.ok)return {error:'google'};
 // ID token diterima langsung dari Google lewat TLS, jadi cukup klaimnya yang diperiksa.
 let claims;try{claims=JSON.parse(new TextDecoder().decode(unb64((await response.json()).id_token.split('.')[1])));}catch{return {error:'google'};}
 if(!['https://accounts.google.com','accounts.google.com'].includes(claims.iss)||claims.aud!==env.GOOGLE_CLIENT_ID||claims.nonce!==saved.nonce||!(claims.exp*1000>Date.now())||claims.email_verified!==true||!claims.sub||!claims.email)return {error:'google'};
 return {profile:{sub:String(claims.sub),email:String(claims.email).toLowerCase(),name:String(claims.name||claims.email.split('@')[0]).slice(0,70)}};
}
export const pendingCookie=async(request,env,profile)=>cookie(request,'ow_pending',await seal(profile,env.SESSION_SECRET,900),900);
export {redirect};
