import sql from 'mssql';
import {sqlConfig} from '../server/db.js';
let ready=false;
for(let i=0;i<45;i++){const db=new sql.ConnectionPool(sqlConfig('master'));try{await db.connect();ready=true;break}catch{await new Promise(r=>setTimeout(r,2000))}finally{await db.close()}}
if(!ready)throw new Error('SQL Server did not become ready');
