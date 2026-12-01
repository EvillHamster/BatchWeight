import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import ExcelJS from 'exceljs';
export async function roleScenarios(base,{restart}={}){
 const pass='Test-'+randomBytes(12).toString('hex');let cookie='';const accounts={};
 async function request(path,method='GET',body,status=200,session=cookie){
  const binary=Buffer.isBuffer(body),r=await fetch(base+path,{method,headers:{...(session?{Cookie:session}:{}),...(body===undefined?{}:{'Content-Type':binary?'application/octet-stream':'application/json'})},...(body===undefined?{}:{body:binary?body:JSON.stringify(body)})});
  const type=r.headers.get('content-type')||'';const value=r.status===204?null:type.includes('json')?await r.json():Buffer.from(await r.arrayBuffer());
  assert.equal(r.status,status,method+' '+path+' '+(Buffer.isBuffer(value)?type:JSON.stringify(value)));return {value,cookie:r.headers.get('set-cookie')?.split(';')[0]??session,headers:r.headers};
 }
 const setup=(await request('/auth/setup','POST',{login:'keyuser',name:'Primary Key',password:pass,confirmPassword:pass},201,''));cookie=setup.cookie;accounts.KEYUSER={...setup.value,cookie,password:pass};
 assert.ok(cookie.startsWith('batchweight_session='));assert.match(setup.headers.get('set-cookie'),/HttpOnly/);assert.match(setup.headers.get('set-cookie'),/SameSite=Strict/);assert.ok(!('password_hash' in setup.value));
 await request('/auth/setup','POST',{login:'secondkey',name:'Bad',password:pass},409,'');
 for(const path of ['/records','/mixtures','/mixtures/options','/users','/auth/me','/help'])await request(path,'GET',undefined,401,'');
 await request('/auth/login','POST',{login:'keyuser',password:'wrong-pass'},401,'');
 for(const role of ['ADMIN','QUALITY','OPERATOR']){const user=(await request('/users','POST',{login:role.toLowerCase(),name:role,password:pass,confirmPassword:pass,role},201)).value;const login=await request('/auth/login','POST',{login:user.login,password:pass},200,'');accounts[role]={...user,cookie:login.cookie,password:pass}}
 const mix=(await request('/mixtures','POST',{name:'TEST-AUTH-MIX'},201)).value;
 let record=(await request('/records','POST',{date:'2026-12-01',sup:'0011223',step:'M1',mixtureId:mix.id,mms:'100',sheet:'108.1',comments:'shared'},201)).value;
 if(restart){await restart();assert.equal((await request('/auth/me')).value.id,accounts.KEYUSER.id);assert.ok((await request('/records')).value.total>=1)}
 for(const [role,actor] of Object.entries(accounts)){
  const session=actor.cookie,manager=['KEYUSER','ADMIN'].includes(role),write=role!=='QUALITY',exportAllowed=role!=='OPERATOR';
  assert.equal((await request('/auth/me','GET',undefined,200,session)).value.role,role);
  await request('/records?sup=0011223&step=M1&sort=sup&direction=asc&page=1','GET',undefined,200,session);
  const options=(await request('/mixtures/options','GET',undefined,200,session)).value;assert.ok(options.some(m=>m.id===mix.id));assert.ok(options.every(m=>!('version' in m)&&!('recordCount' in m)));
  await request('/users','GET',undefined,manager?200:403,session);await request('/mixtures','GET',undefined,manager?200:403,session);
  for(const path of ['/mixtures/template','/mixtures/export'])await request(path,'GET',undefined,manager?200:403,session);
  const help=(await request('/help','GET',undefined,200,session)).value,titles=help.map(s=>s.title);assert.ok(titles.includes('Журнал записей'));assert.equal(titles.includes('Пользователи'),manager);assert.equal(titles.includes('База смесей'),manager);assert.equal(titles.includes('Экспорт журнала'),exportAllowed);assert.equal(titles.includes('Настройки профиля'),role!=='OPERATOR');assert.equal(titles.includes('Создать и отредактировать запись'),write);
  if(role==='ADMIN')assert.match(JSON.stringify(help),/Администратор.*keyuser/);
  await request('/records/export','GET',undefined,exportAllowed?200:403,session);
  await request('/records/template','GET',undefined,manager?200:403,session);
  const draft={date:'2026-12-01',sup:'1111111',step:'M1',mixtureId:mix.id,mms:'100',sheet:'108',comments:role};
  const made=await request('/records','POST',draft,write?201:403,session);
  if(write){const updated=(await request('/records/'+record.id,'PUT',{...record,comments:'edited by '+role},200,session)).value;assert.equal(updated.comments,'edited by '+role);record=updated}
  else await request('/records/'+record.id,'PUT',{...record,comments:'denied'},403,session);
  if(write)await request('/records/'+made.value.id+'?version='+made.value.version,'DELETE',undefined,manager?204:403,session);
  else await request('/records/'+record.id+'?version='+record.version,'DELETE',undefined,403,session);
  await request('/records/delete/preview','POST',{sup:'9999998'},manager?200:403,session);
  if(manager){const p=(await request('/records/delete/preview','POST',{sup:'9999998'},200,session)).value;assert.equal(p.count,0);await request('/records/delete/confirm','POST',{token:p.token,confirmation:p.confirmation},200,session)}else await request('/records/delete/confirm','POST',{token:randomUUID(),confirmation:'УДАЛИТЬ ВСЁ'},403,session);
  if(manager){const book=new ExcelJS.Workbook(),sheet=book.addWorksheet('Mixtures');sheet.addRow(['Обозначение']);sheet.addRow(['IMPORT-'+role]);const preview=(await request('/mixtures/import/preview','POST',Buffer.from(await book.xlsx.writeBuffer()),200,session)).value;assert.ok(preview.id);await request('/mixtures/import/confirm','POST',{id:preview.id},200,session);
   const journal=new ExcelJS.Workbook(),js=journal.addWorksheet('Records');js.addRow(['Дата','SUP','Шаг','Смесь','Вес согласно MMS','Вес согласно сопроводительному листу','Дельта веса','Результат','Комментарии']);js.addRow(['2026-12-01','0011223','M1',mix.name,'100','109','-999','Одобрено','import']);const p=(await request('/records/import/preview','POST',Buffer.from(await journal.xlsx.writeBuffer()),200,session)).value;assert.ok(p.id);const imported=(await request('/records/import/confirm','POST',{id:p.id},200,session)).value;assert.equal(imported.blocked.length,1);
   const extra=(await request('/mixtures','POST',{name:'EXTRA-'+role},201,session)).value;const changed=(await request('/mixtures/'+extra.id,'PUT',{name:extra.name,archived:true,version:extra.version},200,session)).value;await request('/mixtures/'+extra.id+'?version='+changed.version,'DELETE',undefined,204,session);
  }else{
   for(const kind of ['records','mixtures']){await request('/'+kind+'/import/preview','POST',Buffer.from('invalid'),403,session);await request('/'+kind+'/import/confirm','POST',{id:randomUUID()},403,session)}
   await request('/mixtures','POST',{name:'DENIED'},403,session);await request('/mixtures/'+mix.id,'PUT',{name:'DENIED',archived:true,version:mix.version},403,session);await request('/mixtures/'+mix.id+'?version='+mix.version,'DELETE',undefined,403,session);
   await request('/users','POST',{login:'denied',name:'Denied',role:'ADMIN',password:pass},403,session);await request('/users/'+accounts.KEYUSER.id,'PUT',{},403,session);await request('/users/'+accounts.KEYUSER.id+'/role','PUT',{role:'OPERATOR',version:1},403,session);await request('/users/'+accounts.KEYUSER.id+'?version=1','DELETE',undefined,403,session);
  }
  console.log('PASS API matrix: '+role);
 }
 // Admin may manage ordinary users, but no aspect of a keyuser account.
 const admin=accounts.ADMIN.cookie,key=accounts.KEYUSER;
 for(const patch of [{name:'Forbidden'},{login:'forbidden'},{password:pass+'x',confirmPassword:pass+'x'},{active:false},{role:'OPERATOR'}])await request('/users/'+key.id,'PUT',{login:key.login,name:key.name,role:'KEYUSER',active:true,version:key.version,...patch},403,admin);
 await request('/users/'+key.id+'/role','PUT',{role:'ADMIN',version:key.version},403,admin);await request('/users/'+key.id+'?version='+key.version,'DELETE',undefined,403,admin);
 await request('/users','POST',{login:'forbiddenkey',name:'Forbidden',role:'KEYUSER',password:pass},403,admin);
 const ordinary=(await request('/users','POST',{login:'ordinary',name:'Ordinary',role:'OPERATOR',password:pass},201,admin)).value;
 await request('/users/'+ordinary.id+'/role','PUT',{role:'KEYUSER',version:ordinary.version},403,admin);
 const ordinaryChanged=(await request('/users/'+ordinary.id,'PUT',{login:'ordinary-new',name:'Ordinary new',role:'QUALITY',active:true,version:ordinary.version,password:pass+'new',confirmPassword:pass+'new'},200,admin)).value;
 await request('/auth/login','POST',{login:'ordinary-new',password:pass+'new'},200,'');await request('/users/'+ordinary.id+'?version='+ordinaryChanged.version,'DELETE',undefined,204,admin);
 // Keyuser can create/manage another keyuser, but cannot eliminate the last active keyuser.
 const other=(await request('/users','POST',{login:'otherkey',name:'Other key',role:'KEYUSER',password:pass},201)).value;
 const demoted=(await request('/users/'+other.id,'PUT',{login:'otherkey-new',name:'Other renamed',role:'OPERATOR',active:true,password:pass+'new',confirmPassword:pass+'new',version:other.version})).value;
 await request('/users/'+other.id+'?version='+demoted.version,'DELETE',undefined,204);
 await request('/users/'+key.id+'/role','PUT',{role:'ADMIN',version:key.version},409);
 console.log('PASS keyuser protection and administrator account management');
 for(const role of ['KEYUSER','ADMIN','QUALITY','OPERATOR']){
  const actor=accounts[role],session=actor.cookie;
  const profile={login:actor.login,name:'Updated '+role,currentPassword:actor.password,password:'',confirmPassword:''};
  if(role==='OPERATOR'){await request('/auth/profile','PUT',profile,403,session);continue}
  await request('/auth/profile','PUT',{...profile,role:'KEYUSER'},400,session);
  await request('/auth/profile','PUT',{...profile,currentPassword:'wrong-pass'},403,session);
  await request('/auth/profile','PUT',{...profile,login:role==='KEYUSER'?accounts.ADMIN.login:accounts.KEYUSER.login},409,session);
  await request('/auth/profile','PUT',{...profile,password:'New-123',confirmPassword:'Different'},400,session);
  const nameOnly=(await request('/auth/profile','PUT',profile,200,session)).value;assert.equal(nameOnly.reauthenticate,false);assert.equal((await request('/auth/me','GET',undefined,200,session)).value.name,'Updated '+role);
  const newLogin=actor.login+'-new';const loginOnly=(await request('/auth/profile','PUT',{...profile,login:newLogin},200,session)).value;assert.equal(loginOnly.reauthenticate,true);await request('/auth/me','GET',undefined,401,session);
  await request('/auth/login','POST',{login:actor.login,password:actor.password},401,'');let login=await request('/auth/login','POST',{login:newLogin,password:actor.password},200,'');actor.login=newLogin;actor.cookie=login.cookie;
  const next=actor.password+'changed';await request('/auth/profile','PUT',{...profile,login:newLogin,password:next,confirmPassword:next},200,actor.cookie);await request('/auth/me','GET',undefined,401,actor.cookie);await request('/auth/login','POST',{login:newLogin,password:actor.password},401,'');login=await request('/auth/login','POST',{login:newLogin,password:next},200,'');actor.cookie=login.cookie;actor.password=next;
  const old=actor.cookie;await request('/auth/logout','POST',undefined,204,old);await request('/records','GET',undefined,401,old);await request('/auth/me','GET',undefined,401,old);actor.cookie=(await request('/auth/login','POST',{login:newLogin,password:next},200,'')).cookie;
  console.log('PASS self profile, retained password, login uniqueness, password confirmation and logout: '+role);
 }
 cookie=accounts.KEYUSER.cookie;
 const users=(await request('/users')).value;const quality=users.find(u=>u.id===accounts.QUALITY.id);
 await request('/users/'+quality.id,'PUT',{login:quality.login,name:quality.name,role:quality.role,active:false,version:quality.version});await request('/records','GET',undefined,401,accounts.QUALITY.cookie);
 await request('/auth/login','POST',{login:accounts.QUALITY.login,password:accounts.QUALITY.password},401,'');
 return {keyuserId:accounts.KEYUSER.id,password:pass,accounts};
}
