const enc = new TextEncoder();
const bytesToHex = bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
const hexToBytes = hex=>new Uint8Array(hex.match(/.{2}/g).map(x=>parseInt(x,16)));
const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const from64url = str => Uint8Array.from(atob(str.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-str.length%4)%4)),c=>c.charCodeAt(0));
export async function hashPassword(password,salt=bytesToHex(crypto.getRandomValues(new Uint8Array(16)))) {
 const key=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveBits']);
 const result=await crypto.subtle.deriveBits({name:'PBKDF2',salt:hexToBytes(salt),iterations:100000,hash:'SHA-256'},key,256);
 return {salt,hash:bytesToHex(new Uint8Array(result))};
}
export async function checkPassword(password,salt,hash) {
 const actual=(await hashPassword(password,salt)).hash;
 let diff=0; for(let i=0;i<hash.length;i++)diff|=hash.charCodeAt(i)^actual.charCodeAt(i);
 return diff===0&&hash.length===actual.length;
}
async function signingKey(secret){return crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);}
export async function issueToken(user,secret) {
 const data=b64url(enc.encode(JSON.stringify({id:user.id,household:user.household_id,exp:Date.now()+7*86400000})));
 const sig=b64url(new Uint8Array(await crypto.subtle.sign('HMAC',await signingKey(secret),enc.encode(data))));
 return `${data}.${sig}`;
}
export async function verifyToken(value,secret){
 try {const [data,sig]=value.split('.');if(!data||!sig)return null;
 const valid=await crypto.subtle.verify('HMAC',await signingKey(secret),from64url(sig),enc.encode(data));
 if(!valid)return null;const payload=JSON.parse(new TextDecoder().decode(from64url(data)));return payload.exp>Date.now()?payload:null;
 } catch {return null;}
}
