import {validateRecordImportPlan} from "../server/import-plan.ts";
import {FileAccounts} from "../server/file-auth.ts";
import {apiPermission,assertPermission} from "../shared/permissions.ts";
import {helpSections} from "../shared/help.ts";
import {DeletionPreviews} from "../server/delete-preview.ts";
import http from 'node:http';
import {readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolve,extname,sep} from 'node:path';
import {recordSchema,mixtureSchema,mixtureKey,validateMixture,calculate} from '../shared/domain.ts';
import {filterRecords} from '../shared/journal.ts';
import {workbook} from '../server/excel.ts';
import {parseWorkbook} from '../server/imports.ts';
const root=new URL('../',import.meta.url),dist=resolve(fileURLToPath(new URL('dist/',root)));
const dir=process.env.BATCHWEIGHT_TEST_DATA||fileURLToPath(new URL('test-data/',root)),file=resolve(dir,'state.json');
await mkdir(dir,{recursive:true});let state;
try{state=JSON.parse(await readFile(file,'utf8'))}catch(e){if(e.code!=='ENOENT')throw e;state={mixtures:[],records:[]}}
state.mixtures=state.mixtures.map(m=>({...m,archived:!!m.archived,version:m.version||1}));
const catalog=()=>state.mixtures.map(m=>({...m,recordCount:state.records.filter(r=>r.mixtureId===m.id).length}));
state.records=state.records.map(r=>({...r,version:r.version||1}));
state.users??=[];state.sessions??=[];
let queue=Promise.resolve();const jobs=new Map();const deletionPreviews=new DeletionPreviews();
function mutate(work){const pending=queue.then(async()=>{const next=structuredClone(state),result=await work(next);const tmp=resolve(dir,'state.tmp');await writeFile(tmp,JSON.stringify(next,null,2));await rename(tmp,file);state=next;return result});queue=pending.catch(()=>{});return pending}
const accounts=new FileAccounts(()=>state,mutate);
function record(input,catalog,previous,actor,importing=false){const d=recordSchema.parse(input),m=validateMixture(d,catalog,previous?.mixtureId);return {...d,id:previous?.id||randomUUID(),date:previous&&!importing?previous.date:d.date,mixtureName:m.name,...calculate(d.mms,d.sheet),version:(previous?.version||0)+1,createdBy:previous?previous.createdBy:actor?.id}}
const server=http.createServer(async(req,res)=>{
const reply=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data))};
try{
const url=new URL(req.url,'http://localhost'),path=url.pathname,q=Object.fromEntries(url.searchParams);
if(!['GET','HEAD','OPTIONS'].includes(req.method)&&req.headers.origin){let host;try{host=new URL(req.headers.origin).host}catch{}if(host!==req.headers.host)return reply(403,{message:'Недопустимый источник'})}
const publicPaths=['/api/health','/api/auth/status','/api/auth/setup','/api/auth/login','/api/auth/logout'];
let actor;const permission=apiPermission(req.method,path.slice(4));
if(path.startsWith('/api/')&&!publicPaths.includes(path)){actor=accounts.current(req);if(permission)assertPermission(actor,permission);accounts.refreshCookie(req,res)}

if(req.method==='GET'){
if(path==='/api/health')return reply(200,{application:'BatchWeight',mode:'test-react',storage:'file',authentication:true,importsById:true});
if(path==='/api/auth/me')return reply(200,actor);
if(path==='/api/auth/status')return reply(200,accounts.status());
if(path==='/api/users')return reply(200,accounts.list(req));
if(path==='/api/help')return reply(200,helpSections(actor));
if(path==='/api/mixtures/options')return reply(200,state.mixtures.map(({id,name,archived})=>({id,name,archived})));
if(path==='/api/mixtures')return reply(200,catalog());
if(path==='/api/records'){const rows=filterRecords(state.records,q),page=Math.max(1,Number(q.page)||1);return reply(200,{records:rows.slice((page-1)*15,page*15),total:rows.length,ok:rows.filter(r=>r.status==='Одобрено').length,nok:rows.filter(r=>r.status==='Заблокировать').length})}
if(/^\/api\/(records|mixtures)\/(template|export)$/.test(path)){
const [, ,kind,action]=path.split('/');const rows=action==='template'?[]:kind==='records'?filterRecords(state.records,q):state.mixtures;
const buffer=await workbook(kind,rows).xlsx.writeBuffer();res.writeHead(200,{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':'attachment; filename="BatchWeight-'+kind+'.xlsx"'});return res.end(Buffer.from(buffer));
}
if(path.startsWith('/api/'))return reply(404,{message:'Не найдено'});
const asset=path==='/'?resolve(dist,'index.html'):resolve(dist,'.'+decodeURIComponent(path));if(asset!==dist&&!asset.startsWith(dist+sep))return reply(403,{message:'Недопустимый путь'});
let data,fallback=false;try{data=await readFile(asset)}catch{data=await readFile(resolve(dist,'index.html'));fallback=true}
const types={'.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.html':'text/html; charset=utf-8','.png':'image/png'};
res.writeHead(200,{'Content-Type':fallback?'text/html; charset=utf-8':types[extname(asset)]||'application/octet-stream','Cache-Control':'no-store'});return res.end(data);
}

const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>5*1024*1024)throw Error('Максимальный размер файла 5 МБ');chunks.push(chunk)}const buffer=Buffer.concat(chunks);
if(/^\/api\/(records|mixtures)\/import\/preview$/.test(path)){
const kind=path.split('/')[2],parsed=await parseWorkbook(buffer,kind,state.mixtures,state.records),id=parsed.errors.length?null:randomUUID();if(id)jobs.set(id,{kind,data:parsed.data,created:Date.now(),actorId:actor.id});return reply(200,{id,count:parsed.data.length,blocked:parsed.blocked,errors:parsed.errors,...(kind==='records'?{items:parsed.items,created:parsed.created,updated:parsed.updated,unchanged:parsed.unchanged,missingIds:parsed.missingIds}:{})});
}
const input=buffer.length?JSON.parse(buffer.toString()):{};
if(path==='/api/records/delete/preview')return reply(200,deletionPreviews.preview(state.records,input,actor.id));
if(path==='/api/auth/setup'&&req.method==='POST')return reply(201,await accounts.setup(req,res,input));
if(path==='/api/auth/login'&&req.method==='POST')return reply(200,await accounts.login(req,res,input));
if(path==='/api/auth/logout'&&req.method==='POST'){await accounts.logout(req,res);res.writeHead(204);return res.end()}
if(path==='/api/auth/profile'&&req.method==='PUT')return reply(200,await accounts.profile(req,res,input));
if(path==='/api/users'&&req.method==='POST')return reply(201,await accounts.create(req,input));
if(/^\/api\/users\/[^/]+(?:\/role)?$/.test(path)){
 const id=path.split('/')[3];if(req.method==='DELETE'){await accounts.delete(req,id,Number(q.version));res.writeHead(204);return res.end()}
 if(req.method==='PUT')return reply(200,await accounts.update(req,id,input,path.endsWith('/role')));
}

const job=queue.then(async()=>{const next=structuredClone(state);const actor=accounts.current(req,next);if(permission)assertPermission(actor,permission);let result,code=200,consume,deleteToken;
if(path==='/api/records/delete/confirm'){
 const records=deletionPreviews.validate(next.records,input,actor.id),ids=new Set(records.map(r=>r.id));next.records=next.records.filter(r=>!ids.has(r.id));result={count:records.length};deleteToken=input.token;
}else if(/^\/api\/mixtures\/[^/]+$/.test(path)){
 const id=path.split('/')[3],index=next.mixtures.findIndex(m=>m.id===id);if(index<0)throw Error('Смесь не найдена');const old=next.mixtures[index];
 const version=req.method==='DELETE'?Number(q.version):input.version;if(version!==old.version)throw Object.assign(Error('Смесь изменена. Обновите список.'),{status:409});
 if(req.method==='DELETE'){if(next.records.some(r=>r.mixtureId===id))throw Error('У смеси есть записи измерений. Отправьте смесь в архив или сначала удалите связанные записи.');next.mixtures.splice(index,1);result=null;code=204}
 else if(req.method==='PUT'){
  const d=mixtureSchema.parse(input);if(typeof input.archived!=='boolean')throw Error('Укажите статус смеси');
  if(next.mixtures.some(m=>m.id!==id&&mixtureKey(m.name)===mixtureKey(d.name)))throw Error('Такая смесь уже существует');
  const updated={...old,name:d.name,archived:input.archived,version:old.version+1};
  for(const r of next.records.filter(r=>r.mixtureId===id))validateMixture(r,[{...updated,archived:false}]);
  next.mixtures[index]=updated;if(old.name!==updated.name)for(const r of next.records.filter(r=>r.mixtureId===id)){r.mixtureName=updated.name;r.version++}result=updated;
 }else throw Error('Метод не поддерживается');
}else if(path==='/api/mixtures'&&req.method==='POST'){
const d=mixtureSchema.parse(input);if(next.mixtures.some(m=>mixtureKey(m.name)===mixtureKey(d.name)))throw Error('Такая смесь уже существует');result={id:randomUUID(),...d,archived:false,version:1};next.mixtures.push(result);code=201;
}else if(/^\/api\/(records|mixtures)\/import\/confirm$/.test(path)){
const kind=path.split('/')[2],pending=jobs.get(input.id);if(!pending||pending.kind!==kind||pending.actorId!==actor.id||Date.now()-pending.created>1800000)throw Object.assign(Error('Загрузите файл повторно'),{status:409});
const blocked=[];let created=0,updated=0,unchanged=0;
if(kind==='records')validateRecordImportPlan(pending.data,next.records,next.mixtures);
for(const raw of pending.data){
 if(kind==='mixtures'){const d=mixtureSchema.parse(raw);if(next.mixtures.some(m=>mixtureKey(m.name)===mixtureKey(d.name)))throw Error('Такая смесь уже существует: '+d.name);next.mixtures.push({id:randomUUID(),...d,archived:false,version:1});created++}
 else{
  if(raw.action==='unchanged'){unchanged++;continue}
  const previous=raw.action==='update'?next.records.find(r=>r.id===raw.id):undefined;
  const r=record(raw,next.mixtures,previous,actor,true);
  if(previous){next.records[next.records.findIndex(r=>r.id===raw.id)]=r;updated++}else{r.id=raw.id;next.records.unshift(r);created++}
  if(r.status==='Заблокировать')blocked.push(r);
 }
}
result={count:created+updated,created,updated,unchanged,blocked};consume=input.id;
}else if(path==='/api/records'&&req.method==='POST'){result=record(input,next.mixtures,undefined,actor);next.records.unshift(result);code=201;
}else if(/^\/api\/records\/[^/]+$/.test(path)){
const id=path.split('/')[3],index=next.records.findIndex(r=>r.id===id);if(index<0)throw Error('Запись не найдена');const previous=next.records[index];const version=req.method==='DELETE'?Number(q.version):input.version;if(version!==previous.version)throw Error('Запись изменена. Обновите журнал.');
if(req.method==='DELETE'){next.records.splice(index,1);result=null;code=204}else if(req.method==='PUT'){result=record(input,next.mixtures,previous,actor);next.records[index]=result}else throw Error('Метод не поддерживается');
}else throw Object.assign(Error('Метод API не найден'),{status:404});
const tmp=resolve(dir,'state.tmp');await writeFile(tmp,JSON.stringify(next,null,2));await rename(tmp,file);state=next;if(consume)jobs.delete(consume);if(deleteToken)deletionPreviews.consume(deleteToken);return {code,result};});queue=job.catch(()=>{});const {code,result}=await job;if(code===204){res.writeHead(204);return res.end()}reply(code,result);
}catch(e){reply(e.status||400,{message:e.issues?e.issues.map(i=>i.message).join('; '):e.message})}
});
await writeFile(resolve(dir,'react-server.pid'),String(process.pid));
server.on('error',e=>{console.error(e);process.exit(1)});server.listen(Number(process.env.PORT||3010),'127.0.0.1',()=>console.log('BatchWeight React TEST http://127.0.0.1:'+(process.env.PORT||3010)));
