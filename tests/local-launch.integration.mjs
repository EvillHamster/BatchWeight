import {spawn} from 'node:child_process';
import {mkdtemp,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const data=await mkdtemp(join(tmpdir(),'batchweight-launch-')),base='http://127.0.0.1:3057';
const processes=[];
function launch(){const item={log:'',child:spawn(process.execPath,['scripts/start-local.mjs','--no-browser'],{env:{...process.env,PORT:'3057',BATCHWEIGHT_TEST_DATA:data},stdio:['ignore','pipe','pipe']})};item.child.stdout.on('data',b=>item.log+=b);item.child.stderr.on('data',b=>item.log+=b);processes.push(item);return item}
async function until(item,test){for(let i=0;i<200;i++){if(test(item.log))return;if(item.child.exitCode!==null||item.child.signalCode!==null)throw Error(item.log);await new Promise(r=>setTimeout(r,200))}throw Error('Timeout: '+item.log)}
async function stop(item){if(!item||item.child.exitCode!==null||item.child.signalCode!==null)return;await new Promise(resolve=>{item.child.once('exit',resolve);item.child.kill('SIGTERM')})}
try{const first=launch();await until(first,s=>s.includes('ГОТОВО'));const oldPid=await readFile(join(data,'react-server.pid'),'utf8');const second=launch();await until(second,s=>s.includes('ГОТОВО'));assert.equal(second.child.exitCode,null);await stop(first);await until(second,s=>s.includes('Запускаю BatchWeight')&&(s.match(/ГОТОВО/g)||[]).length===2);const newPid=await readFile(join(data,'react-server.pid'),'utf8');assert.notEqual(newPid,oldPid);assert.equal((await fetch(base+'/api/health')).status,200);assert.equal((await fetch(base+'/api/records')).status,401);console.log('PASS: launcher stays active with an existing server and starts its own server when the previous session stops.')}finally{for(const p of processes)await stop(p)}
