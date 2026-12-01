import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const data=await mkdtemp(join(tmpdir(),'batchweight-api-'));
const port=3027,base='http://127.0.0.1:'+port+'/api';let output='',cookie='';
const child=spawn(process.execPath,['node_modules/tsx/dist/cli.mjs','scripts/test-react-server.mjs'],{env:{...process.env,PORT:String(port),BATCHWEIGHT_TEST_DATA:data},stdio:['ignore','pipe','pipe']});child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>output+=b);
async function request(path,method='GET',body,status=200){const response=await fetch(base+path,{method,headers:{'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},...(body?{body:JSON.stringify(body)}:{})});const value=response.status===204?null:await response.json();assert.equal(response.status,status,JSON.stringify(value));const session=response.headers.get('set-cookie');if(session)cookie=session.split(';')[0];return value}
try{
 let ready=false;for(let i=0;i<60;i++){if(child.exitCode!==null)throw Error(output);try{await request('/health');ready=true;break}catch{}await new Promise(r=>setTimeout(r,150))}assert.ok(ready,'Server did not start: '+output);await request('/auth/setup','POST',{login:'keyuser',name:'Test Keyuser',password:'test-password'},201);
 let m=await request('/mixtures','POST',{name:'TEST-A'},201);const final=await request('/mixtures','POST',{name:'H-TEST'},201);
 for(let i=0;i<35;i++)await request('/records','POST',{date:'2026-11-26',sup:String(i).padStart(7,'0'),step:'M1',mixtureId:m.id,mms:'100',sheet:'108.1',comments:''},201);
 const last=await request('/records','POST',{date:'2026-11-26',sup:'9999999',step:'FMF',mixtureId:final.id,mms:'100',sheet:'95',comments:''},201);
 let catalog=await request('/mixtures');assert.equal(catalog.find(x=>x.id===m.id).recordCount,35);
 m=await request('/mixtures/'+m.id,'PUT',{name:'TEST-RENAMED',archived:false,version:m.version});assert.equal((await request('/records?step=M1')).records[0].mixtureName,'TEST-RENAMED');
 await request('/mixtures/'+m.id,'PUT',{name:'H-WRONG',archived:false,version:m.version},400);
 m=await request('/mixtures/'+m.id,'PUT',{name:m.name,archived:true,version:m.version});assert.equal(m.archived,true);
 await request('/records','POST',{date:'2026-11-26',sup:'0000000',step:'M1',mixtureId:m.id,mms:'100',sheet:'108',comments:''},400);
 const existing=(await request('/records?step=M1')).records[0];await request('/records/'+existing.id,'PUT',{...existing,comments:'Existing archived mixture stays valid'});
 await request('/mixtures/'+m.id+'?version='+m.version,'DELETE',undefined,400);
 m=await request('/mixtures/'+m.id,'PUT',{name:m.name,archived:false,version:m.version});
 const stale=await request('/records/delete/preview','POST',{});await request('/records/'+last.id,'PUT',{...last,comments:'changed'});await request('/records/delete/confirm','POST',{token:stale.token,confirmation:stale.confirmation},409);
 const preview=await request('/records/delete/preview','POST',{step:'M1'});assert.equal(preview.count,35);assert.equal(preview.all,false);await request('/records/delete/confirm','POST',{token:preview.token,confirmation:'УДАЛИТЬ ВСЁ'},400);assert.equal((await request('/records')).total,36);
 assert.equal((await request('/records/delete/confirm','POST',{token:preview.token,confirmation:preview.confirmation})).count,35);assert.equal((await request('/records')).total,1);
 await request('/mixtures/'+m.id+'?version='+m.version,'DELETE',undefined,204);
 const all=await request('/records/delete/preview','POST',{});assert.equal(all.all,true);assert.equal(all.confirmation,'УДАЛИТЬ ВСЁ');assert.equal(all.count,1);await request('/records/delete/confirm','POST',{token:all.token,confirmation:all.confirmation});assert.equal((await request('/records')).total,0);
 console.log('PASS: mixture rename/archive/restore/delete, linked-record guard, archived form rules, bulk preview/confirmation/staleness and deletion across 3 pages.');
}finally{child.kill('SIGTERM')}
