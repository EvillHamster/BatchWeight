import {randomBytes,randomUUID} from 'node:crypto';
import type {IncomingMessage,ServerResponse} from 'node:http';
import type {User} from '../shared/domain.js';
import {roles} from '../shared/domain.js';
import {z} from 'zod';
import {assertPermission,canManageAccount,assignableRoles} from '../shared/permissions.js';
import {newUserSchema,setupSchema,updateUserSchema,profileSchema,loginInput} from '../shared/accounts.js';
import {hashPassword,verifyPassword,hashToken,dummyPassword} from './security.js';
type StoredUser=Omit<User,'login'>&{login:string|null;password_hash:string|null;deletedAt?:string};
type Session={tokenHash:string;userId:string;expiresAt:number|null};
export type FileAccountState={users:StoredUser[];sessions:Session[]};
type Mutate=<T>(work:(state:FileAccountState)=>Promise<T>|T)=>Promise<T>;
const fail=(status:number,message:string):never=>{throw Object.assign(Error(message),{status})};
const publicUser=(u:StoredUser):User=>({id:u.id,login:u.login!,name:u.name,role:u.role,active:u.active,version:u.version});
function tokenOf(req:IncomingMessage){const token=(req.headers.cookie??'').split(';').map(s=>s.trim()).find(s=>s.startsWith('batchweight_session='))?.slice(20);return token&&/^[a-f0-9]{64}$/.test(token)?token:null}
function cookie(res:ServerResponse,token:string,clear=false){res.setHeader('Set-Cookie','batchweight_session='+token+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+(clear?'0':400*24*60*60)+(process.env.COOKIE_SECURE==='true'?'; Secure':''))}
export class FileAccounts{
 private attempts=new Map<string,{count:number;until:number}>();
 constructor(private read:()=>FileAccountState,private mutate:Mutate){}
 status(){return {needsSetup:!this.read().users.length}}
 current(req:IncomingMessage,state=this.read()){
  const token=tokenOf(req);if(!token)fail(401,'Войдите в систему');const session=state.sessions.find(s=>s.tokenHash===hashToken(token!)&&(s.expiresAt===null||s.expiresAt>Date.now()));
  const user=state.users.find(u=>u.id===session?.userId&&u.active&&!u.deletedAt);if(!session||!user)fail(401,'Сессия завершена. Войдите снова.');return publicUser(user!);
 }
 refreshCookie(req:IncomingMessage,res:ServerResponse){const token=tokenOf(req);if(token)cookie(res,token)}
 private throttle(req:IncomingMessage,scope='login',maximum=30){const key=scope+':'+(req.socket.remoteAddress??'local'),now=Date.now();for(const [k,v] of this.attempts)if(v.until<now)this.attempts.delete(k);const limit=this.attempts.get(key)??{count:0,until:now+15*60*1000};limit.count++;this.attempts.set(key,limit);if(limit.count>maximum)fail(429,'Слишком много попыток входа. Повторите позже.')}
 private session(state:FileAccountState,user:StoredUser){const token=randomBytes(32).toString('hex');state.sessions.push({tokenHash:hashToken(token),userId:user.id,expiresAt:null});return {token,user:publicUser(user)}}
 async setup(req:IncomingMessage,res:ServerResponse,body:unknown){this.throttle(req);const d=setupSchema.parse(body);const result=await this.mutate(async state=>{if(state.users.length)fail(409,'Первоначальная настройка уже выполнена');const user:StoredUser={id:randomUUID(),login:d.login,name:d.name,role:'KEYUSER',active:true,version:1,password_hash:await hashPassword(d.password)};state.users.push(user);return this.session(state,user)});cookie(res,result.token);return result.user}
 async login(req:IncomingMessage,res:ServerResponse,body:unknown){this.throttle(req);const d=loginInput.parse(body);const result=await this.mutate(async state=>{const user=state.users.find(u=>u.login===d.login&&!u.deletedAt);const valid=await verifyPassword(d.password,user?.password_hash??dummyPassword);if(!user||!user.active||!valid)fail(401,'Неверный логин или пароль');return this.session(state,user!)});cookie(res,result.token);return result.user}
 async logout(req:IncomingMessage,res:ServerResponse){const token=tokenOf(req);await this.mutate(state=>{if(token)state.sessions=state.sessions.filter(s=>s.tokenHash!==hashToken(token))});cookie(res,'',true)}
 list(req:IncomingMessage){assertPermission(this.current(req),'users.manage');return this.read().users.filter(u=>!u.deletedAt).map(publicUser)}
 private manager(req:IncomingMessage,state:FileAccountState){const actor=this.current(req,state);assertPermission(actor,'users.manage');return actor}
 private protect(state:FileAccountState,target:StoredUser,role:User['role'],active:boolean){if(target.role==='KEYUSER'&&target.active&&(role!=='KEYUSER'||!active)&&state.users.filter(u=>u.role==='KEYUSER'&&u.active&&!u.deletedAt).length<=1)fail(409,'Нельзя удалить, отключить или понизить последнего активного keyuser')}
 private unique(state:FileAccountState,login:string,id?:string){if(state.users.some(u=>!u.deletedAt&&u.id!==id&&u.login===login))fail(409,'Этот логин уже занят')}
 async create(req:IncomingMessage,body:unknown){const d=newUserSchema.parse(body);return this.mutate(async state=>{const actor=this.manager(req,state);if(!assignableRoles(actor).includes(d.role))fail(403,'Назначить роль keyuser может только keyuser');this.unique(state,d.login);const user:StoredUser={id:randomUUID(),login:d.login,name:d.name,role:d.role,active:true,version:1,password_hash:await hashPassword(d.password)};state.users.push(user);return publicUser(user)})}
 async update(req:IncomingMessage,id:string,body:unknown,roleOnly=false){
  const d=roleOnly?z.object({role:z.enum(roles),version:z.number().int().positive()}).strict().parse(body):updateUserSchema.parse(body);
  return this.mutate(async state=>{const actor=this.manager(req,state),target=state.users.find(u=>u.id===id&&!u.deletedAt);if(!target)fail(404,'Пользователь не найден');if(!canManageAccount(actor,target!))fail(403,'Администратор не может изменять учётную запись keyuser');if(!assignableRoles(actor).includes(d.role))fail(403,'Назначить роль keyuser может только keyuser');if(target!.version!==d.version)fail(409,'Пользователь изменён. Обновите список.');
  const patch=d as z.infer<typeof updateUserSchema>,active=roleOnly?target!.active:patch.active,login=roleOnly?target!.login!:(patch.login??target!.login!);
  if(id===actor.id&&(patch.password||login!==actor.login))fail(403,'Свои логин и пароль изменяйте в настройках профиля');this.protect(state,target!,d.role,active);this.unique(state,login,id);
  const revoke=!!patch.password||!active||d.role!==target!.role||login!==target!.login;
  if(patch.password)target!.password_hash=await hashPassword(patch.password);
  Object.assign(target!,{login,name:roleOnly?target!.name:patch.name,active,role:d.role,version:target!.version+1});if(revoke)state.sessions=state.sessions.filter(s=>s.userId!==id);return publicUser(target!);
  });
 }
 async delete(req:IncomingMessage,id:string,version:number){return this.mutate(state=>{const actor=this.manager(req,state),target=state.users.find(u=>u.id===id&&!u.deletedAt);if(!target)fail(404,'Пользователь не найден');if(!canManageAccount(actor,target!))fail(403,'Администратор не может изменять учётную запись keyuser');if(id===actor.id)fail(403,'Нельзя удалить собственную активную учётную запись');if(target!.version!==version)fail(409,'Пользователь изменён. Обновите список.');this.protect(state,target!,'OPERATOR',false);Object.assign(target!,{login:null,password_hash:null,active:false,deletedAt:new Date().toISOString(),version:target!.version+1});state.sessions=state.sessions.filter(s=>s.userId!==id)})}
 async profile(req:IncomingMessage,res:ServerResponse,body:unknown){const actor=this.current(req);assertPermission(actor,'profile.edit');this.throttle(req,'profile:'+actor.id,10);const d=profileSchema.parse(body);const result=await this.mutate(async state=>{const actor=this.current(req,state);assertPermission(actor,'profile.edit');const target=state.users.find(u=>u.id===actor.id)!;if(!await verifyPassword(d.currentPassword,target.password_hash!))fail(403,'Текущий пароль неверен');this.unique(state,d.login,actor.id);const reauthenticate=d.login!==target.login||!!d.password;if(d.password)target.password_hash=await hashPassword(d.password);Object.assign(target,{login:d.login,name:d.name,version:target.version+1});if(reauthenticate)state.sessions=state.sessions.filter(s=>s.userId!==actor.id);return {user:publicUser(target),reauthenticate}});if(result.reauthenticate)cookie(res,'',true);return result}
}
