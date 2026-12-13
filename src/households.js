// Pendaftaran keluarga, kode undangan, dan pengeluaran anggota.
import {one} from './db.js';
const ALPHABET='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const normalizeCode=v=>String(v||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,20);
const hash=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v))),b=>b.toString(16).padStart(2,'0')).join('');
export async function createInvite(db,householdId){
 const code=Array.from(crypto.getRandomValues(new Uint8Array(10)),b=>ALPHABET[b%32]).join('');
 const expiresAt=new Date(Date.now()+86400000).toISOString();
 await db.exec('INSERT INTO invites (code_hash,household_id,expires_at) VALUES (?,?,?)',[await hash(code),householdId,expiresAt]);
 return {code:code.slice(0,5)+'-'+code.slice(5),expiresAt};
}
export const revokeInvites=(db,householdId)=>db.exec('DELETE FROM invites WHERE household_id=?',[householdId]);
export async function register(db,env,profile,data){
 if(await one(db,'SELECT id FROM users WHERE google_sub=? OR email=?',[profile.sub,profile.email]))return {error:'Akun ini sudah terdaftar. Silakan masuk.',status:409};
 const name=String(data.name||'').trim().slice(0,70)||profile.name,ts=new Date().toISOString(),userId=crypto.randomUUID();
 let householdId,role;
 const invite=normalizeCode(data.inviteCode);
 if(invite){
  const codeHash=await hash(invite);
  // Satu pernyataan UPDATE supaya kode tidak bisa dipakai dua kali.
  const claimed=await db.exec('UPDATE invites SET used_by=? WHERE code_hash=? AND used_by IS NULL AND expires_at>?',[userId,codeHash,ts]);
  if(claimed.affected!==1)return {error:'Kode undangan salah, sudah dipakai, atau kedaluwarsa.',status:403};
  householdId=(await one(db,'SELECT household_id FROM invites WHERE code_hash=?',[codeHash])).household_id;role='member';
 }else{
  // Jika SIGNUP_CODE atau SIGNUP_OPEN=1 tidak diset, izinkan buat ruang keluarga baru secara default
  // (tetap validasi jika SIGNUP_CODE memang diisi oleh pengelola).
  const hasSignupCode=Boolean(String(env.SIGNUP_CODE||'').trim());
  if(env.SIGNUP_OPEN!=='1'&&hasSignupCode&&String(data.signupCode||'').trim()!==String(env.SIGNUP_CODE||'').trim())return {error:'Kode pendaftaran salah.',status:403};
  householdId=crypto.randomUUID();role='owner';
  await db.exec('INSERT INTO households (id,name,created_at) VALUES (?,?,?)',[householdId,String(data.householdName||'').trim().slice(0,80)||'Keluarga kita',ts]);
 }
 await db.exec('INSERT INTO users (id,household_id,name,email,role,salt,password_hash,created_at,google_sub) VALUES (?,?,?,?,?,?,?,?,?)',[userId,householdId,name,profile.email,role,'','',ts,profile.sub]);
 return {user:{id:userId,household_id:householdId}};
}
export async function removeMember(db,householdId,memberId){
 const member=await one(db,"SELECT id FROM users WHERE id=? AND household_id=? AND role='member'",[memberId,householdId]);
 if(!member)return false;
 await db.exec('DELETE FROM shortcut_tokens WHERE user_id=?',[memberId]);
 if(await one(db,"SELECT name FROM sqlite_master WHERE type='table' AND name='email_integrations'"))
  await db.exec('UPDATE email_integrations SET active=0,token_hash=NULL WHERE user_id=?',[memberId]);
 await db.exec('DELETE FROM users WHERE id=? AND household_id=?',[memberId,householdId]);
 return true;
}

export async function findOrLinkGoogleUser(db,profile){
 const bySub=await one(db,'SELECT id,household_id FROM users WHERE google_sub=?',[profile.sub]);
 if(bySub)return bySub;
 const legacy=await one(db,"SELECT id,household_id FROM users WHERE lower(email)=? AND (google_sub IS NULL OR google_sub='')",[profile.email]);
 if(!legacy)return null;
 const linked=await db.exec("UPDATE users SET google_sub=? WHERE id=? AND (google_sub IS NULL OR google_sub='')",[profile.sub,legacy.id]);
 return linked.affected===1?legacy:one(db,'SELECT id,household_id FROM users WHERE google_sub=?',[profile.sub]);
}
