import 'dotenv/config';
import assert from 'node:assert/strict';
import {spawn,type ChildProcess} from 'node:child_process';
import {createRequire} from 'node:module';
import {randomBytes} from 'node:crypto';
import sql from 'mssql';
import {sqlConfig} from '../server/db.js';
// Shared Node scenarios exercise the same API contract in file and SQL modes.
// @ts-expect-error Runtime JavaScript scenario runner.
import {roleScenarios} from './role-scenarios.mjs';
const require=createRequire(import.meta.url),name='BatchWeightTest_'+randomBytes(6).toString('hex');
const port=Number(process.env.TEST_PORT??3199),base='http://127.0.0.1:'+port+'/api';
const admin=new sql.ConnectionPool(sqlConfig('master'));let child:ChildProcess|undefined,created=false,output='';
async function start(){output='';child=spawn(process.execPath,[require.resolve('tsx/cli'),'server/index.ts'],{env:{...process.env,SQLSERVER_DATABASE:name,HOST:'127.0.0.1',PORT:String(port),COOKIE_SECURE:'false'},stdio:['ignore','pipe','pipe']});child.stdout?.on('data',b=>output+=b);child.stderr?.on('data',b=>output+=b);for(let i=0;i<120;i++){if(child.exitCode!==null)throw Error(output);try{if((await fetch(base+'/health',{signal:AbortSignal.timeout(1000)})).ok)return}catch{}await new Promise(r=>setTimeout(r,200))}throw Error('SQL API did not start: '+output)}
async function stop(){const p=child;child=undefined;if(!p||p.exitCode!==null||p.signalCode!==null)return;await new Promise<void>(resolve=>{const timer=setTimeout(()=>{p.kill('SIGKILL');resolve()},7000);p.once('exit',()=>{clearTimeout(timer);resolve()});p.kill('SIGTERM')})}
try{await admin.connect();assert.equal((await admin.request().input('name',sql.NVarChar,name).query('SELECT name FROM sys.databases WHERE name=@name')).recordset.length,0);await admin.request().query('CREATE DATABASE ['+name+']');created=true;await start();await roleScenarios(base,{restart:async()=>{await stop();await start()}});console.log('PASS SQL Server authentication and complete role matrix')}finally{await stop();if(created)await admin.request().query('ALTER DATABASE ['+name+'] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE ['+name+']');await admin.close()}
