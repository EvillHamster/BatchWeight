import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {roleScenarios} from './role-scenarios.mjs';
const dir=await mkdtemp(join(tmpdir(),'batchweight-auth-')),file=join(dir,'state.json'),port=3037,base='http://127.0.0.1:'+port+'/api';
const legacy={id:randomUUID(),date:'2026-11-25',sup:'0000000',step:'M1',mixtureId:randomUUID(),mixtureName:'LEGACY',mms:'100',sheet:'100',delta:'0',status:'Одобрено',comments:'Preserve existing data',version:1,createdBy:'legacy-user'};
await writeFile(file,JSON.stringify({mixtures:[{id:legacy.mixtureId,name:'LEGACY',version:1,archived:false}],records:[legacy]}));
let child,output='';
async function start(){output='';child=spawn(process.execPath,['node_modules/tsx/dist/cli.mjs','scripts/test-react-server.mjs'],{env:{...process.env,PORT:String(port),BATCHWEIGHT_TEST_DATA:dir},stdio:['ignore','pipe','pipe']});child.stdout.on('data',b=>output+=b);child.stderr.on('data',b=>output+=b);for(let i=0;i<120;i++){if(child.exitCode!==null)throw Error(output);try{const r=await fetch(base+'/health',{signal:AbortSignal.timeout(1000)});if(r.ok)return}catch{}await new Promise(r=>setTimeout(r,150))}throw Error('Startup failed '+output)}
async function stop(){const p=child;child=undefined;if(!p||p.exitCode!==null||p.signalCode!==null)return;await new Promise(resolve=>{p.once('exit',resolve);p.kill('SIGTERM')})}
try{await start();const result=await roleScenarios(base,{restart:async()=>{await stop();await start()}});await stop();const saved=JSON.parse(await readFile(file,'utf8'));assert.deepEqual(saved.records.find(r=>r.id===legacy.id),legacy);assert.equal(saved.users.find(u=>u.id===result.keyuserId).role,'KEYUSER');assert.ok(saved.users.every(u=>!u.password_hash||u.password_hash.startsWith('scrypt$')));assert.ok(saved.sessions.every(s=>/^[a-f0-9]{64}$/.test(s.tokenHash)));assert.ok(!JSON.stringify(saved).includes(result.password));console.log('PASS persistent users/sessions, password hashes, no plaintext password, legacy records and authors preserved')}finally{await stop()}
