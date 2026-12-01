import {spawn} from 'node:child_process';
import {readFile,writeFile,mkdir,appendFile,access} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolve,dirname} from 'node:path';
const project=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const workspace=resolve(project,'..'),logs=resolve(project,'logs');
const config=JSON.parse((await readFile(resolve(project,'.remote-access.json'),'utf8')).replace(/^\uFEFF/,''));
if(!Array.isArray(config.emails)||!config.emails.length||config.emails.some(e=>typeof e!=='string'||!/^\S+@\S+\.\S+$/.test(e)))throw Error('Укажите почту для доступа в .remote-access.json');
await mkdir(logs,{recursive:true});
const exe=resolve(project,'tools/cloudflared.exe');
await access(exe);
const digest=createHash('sha256').update(await readFile(exe)).digest('hex');
if(digest!=='555b46c85582461d189cac30d14ad05480d612613801be9f110b8ce08c5b2113')throw Error('Проверка целостности cloudflared не пройдена. Нужна проверенная версия 2026.11.2.');
const origin='http://127.0.0.1:3010',urlFile=resolve(logs,'remote-url.txt');
const owned=[];let stopping=false;
function launch(command,args,cwd){const p=spawn(command,args,{cwd,windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,PORT:'3010',BATCHWEIGHT_TEST_DATA:resolve(project,'test-data')}});owned.push(p);return p}
function stop(code=0){if(stopping)return;stopping=true;for(const p of owned)if(p.exitCode===null)p.kill('SIGTERM');process.exitCode=code;setTimeout(()=>process.exit(code),1000).unref()}
process.on('SIGINT',()=>stop());process.on('SIGTERM',()=>stop());
process.on('uncaughtException',e=>{console.error(e.message);stop(1)});process.on('unhandledRejection',e=>{console.error(e.message||e);stop(1)});
async function healthy(){try{const r=await fetch(origin+'/api/health',{signal:AbortSignal.timeout(1500)});if(!r.ok)return false;const h=await r.json();return h.application==='BatchWeight'&&h.mode==='test-react'&&h.authentication===true}catch{return false}}
console.log('BatchWeight: запуск внешнего доступа.');
if(!await healthy()){
 const runtime=resolve(workspace,'BatchWeight-build'),script=resolve(runtime,'scripts/test-react-bundled.mjs');await access(script);
 console.log('Запускаю приложение…');
 const server=launch(process.execPath,[script],runtime);
 const record=chunk=>{const text=chunk.toString();process.stdout.write(text);void appendFile(resolve(logs,'remote-server.log'),text).catch(()=>{})};
 server.stdout.on('data',record);server.stderr.on('data',record);server.on('error',e=>{console.error(e.message);stop(1)});
 server.on('exit',code=>{if(!stopping){console.error('Приложение остановилось. Код: '+code);stop(1)}});
 let ready=false;for(let i=0;i<120&&!stopping;i++){if(await healthy()){ready=true;break}await new Promise(r=>setTimeout(r,250))}
 if(!ready)throw Error('Приложение не ответило. Проверьте logs/remote-server.log.');
}
console.log('Приложение готово. Подключаю защищённый туннель…');
let pending='',opened=false,lineBuffer='';
const tunnel=launch(exe,['tunnel','--url',origin,...config.emails.flatMap(email=>['--allowed-mail',email]),'--no-autoupdate','--protocol','http2'],project);
async function online(){if(opened||!pending)return;opened=true;await writeFile(urlFile,pending+'\n');console.log('\nГОТОВО. Адрес для другого компьютера:\n'+pending+'\nВход по одноразовому коду на разрешённую почту.\nНе закрывайте это окно, пока нужен доступ.\n');
 const browser=spawn('cmd.exe',['/c','start','',pending],{windowsHide:true,stdio:'ignore'});browser.on('error',()=>console.log('Откройте ссылку вручную.'))}
function consume(chunk){const text=chunk.toString();process.stdout.write(text);void appendFile(resolve(logs,'remote-tunnel.log'),text).catch(()=>{});lineBuffer+=text;const match=lineBuffer.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/i);if(match)pending=match[0];if(lineBuffer.includes('Registered tunnel connection'))void online();if(lineBuffer.length>64000)lineBuffer=lineBuffer.slice(-16000)}
tunnel.stdout.on('data',consume);tunnel.stderr.on('data',consume);
tunnel.on('error',e=>{console.error('Туннель не запустился: '+e.message);stop(1)});
tunnel.on('exit',code=>{if(!stopping){console.error('Туннель остановился. Код: '+code+'\nЛог: '+resolve(logs,'remote-tunnel.log'));stop(code||1)}});
