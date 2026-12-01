import {spawn} from 'node:child_process';
import {appendFile,mkdir,access} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,dirname} from 'node:path';
import {existsSync} from 'node:fs';
const project=resolve(dirname(fileURLToPath(import.meta.url)),'..'),workspace=resolve(project,'..');
// Standalone checkout first; the previous workspace layout remains a fallback.
const runtime=existsSync(resolve(project,'scripts/test-react-bundled.mjs'))?project:resolve(workspace,'BatchWeight-build'),script=resolve(runtime,'scripts/test-react-bundled.mjs');
const port=process.env.PORT||'3010',dataDir=process.env.BATCHWEIGHT_TEST_DATA||resolve(project,'test-data');
const origin='http://127.0.0.1:'+port,logs=resolve(project,'logs');await mkdir(logs,{recursive:true});
let child,stopping=false,opened=false,verified=false,output='';
function stop(code=0){if(stopping)return;stopping=true;child?.kill('SIGTERM');process.exitCode=code;setTimeout(()=>process.exit(code),500).unref()}
process.on('SIGINT',()=>stop());process.on('SIGTERM',()=>stop());
async function health(){try{const r=await fetch(origin+'/api/health',{signal:AbortSignal.timeout(1500)});if(!r.ok)return false;const h=await r.json();if(h.application!=='BatchWeight')throw Error('Порт 3010 занят другим приложением');if(h.authentication!==true||h.importsById!==true)throw Error('Запущена старая версия BatchWeight. Закройте прежнее окно приложения и запустите его заново.');return true}catch(e){if(e.message.includes('занят')||e.message.includes('старая версия'))throw e;return false}}
async function launch(){
 await access(script);output='';console.log('Запускаю BatchWeight…');
 const current=spawn(process.execPath,[script],{cwd:runtime,windowsHide:true,env:{...process.env,PORT:port,BATCHWEIGHT_TEST_DATA:dataDir},stdio:['ignore','pipe','pipe']});child=current;
 const log=chunk=>{const s=chunk.toString();output=(output+s).slice(-6000);process.stdout.write(s);void appendFile(resolve(logs,'local-server.log'),s).catch(()=>{})};current.stdout.on('data',log);current.stderr.on('data',log);
 current.on('error',e=>{output+=e.message});current.on('exit',()=>{if(child===current)child=undefined;if(!stopping)console.log('Сервер остановился. Проверяю возможность повторного запуска…')});
 for(let i=0;i<120&&!stopping;i++){if(await health())return;if(current.exitCode!==null||current.signalCode!==null)break;await new Promise(r=>setTimeout(r,300))}
 if(!stopping)throw Error('Не удалось запустить BatchWeight. '+output);
}
async function verify(){const response=await fetch(origin+'/');if(!response.ok)throw Error('Ошибка загрузки страницы');const html=await response.text();if(!html.includes('id="root"'))throw Error('Сервер вернул неверную страницу');const assets=[...html.matchAll(/(?:src|href)="(\/assets\/[^\"]+)"/g)].map(m=>m[1]);if(!assets.length)throw Error('Не найдена сборка интерфейса');for(const path of assets){const r=await fetch(origin+path);if(!r.ok)throw Error('Не загрузился файл '+path);await r.arrayBuffer()}}
try{
 console.log('Это окно поддерживает работу BatchWeight. Не закрывайте его.');
 while(!stopping){
  if(!await health()){verified=false;await launch()}
  if(stopping)break;
  if(!verified){await verify();verified=true;console.log('Проверено: API, страница, JavaScript и CSS доступны.\nГОТОВО: '+origin+'/\nДля завершения нажмите Ctrl+C.');}
  if(!opened&&!process.argv.includes('--no-browser')){opened=true;const browser=spawn('cmd.exe',['/c','start','',origin+'/'],{windowsHide:true,stdio:'ignore'});browser.on('error',()=>console.log('Откройте ссылку вручную.'))}
  await new Promise(r=>setTimeout(r,2000));
 }
}catch(e){console.error(e.message);stop(1)}
