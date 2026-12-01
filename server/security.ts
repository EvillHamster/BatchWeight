import {createHash,randomBytes,scrypt,timingSafeEqual} from 'node:crypto';
export async function hashPassword(password:string){const salt=randomBytes(16).toString('hex'),hash=await derive(password,salt);return 'scrypt$'+salt+'$'+hash.toString('hex')}
async function derive(password:string,salt:string){return new Promise<Buffer>((resolve,reject)=>scrypt(password,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024},(e,key)=>e?reject(e):resolve(key)))}
export async function verifyPassword(password:string,stored:string){const [format,salt,hex]=stored.split('$');if(format!=='scrypt'||!salt||!hex)return false;const hash=await derive(password,salt),expected=Buffer.from(hex,'hex');return hash.length===expected.length&&timingSafeEqual(hash,expected)}
export const hashToken=(token:string)=>createHash('sha256').update(token).digest('hex');
export const dummyPassword='scrypt$00000000000000000000000000000000$'+'0'.repeat(128);
