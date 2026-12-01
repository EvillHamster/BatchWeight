import ExcelJS from 'exceljs';
import {randomUUID} from 'node:crypto';
import {pool,transaction,lock} from './db.js';
import {recordSchema,mixtureSchema,mixtureKey,validateMixture,calculate,databaseIdSchema,type User,type Mixture,type Measurement} from '../shared/domain.js';
import {listMixtures,listRecords,insertMixture,insertRecord,fail} from './repository.js';
import {recordHeaders} from './excel.js';
import {describeImport,validateRecordImportPlan} from './import-plan.js';
import type {ImportKind,ImportPreview,ImportItem,RecordImportRow} from '../shared/imports.js';
export async function parseWorkbook(buffer:Buffer,kind:ImportKind,catalog:Mixture[],records:Measurement[]=[]){
 const book=new ExcelJS.Workbook();try{await book.xlsx.load(buffer as any)}catch{fail(400,'Не удалось прочитать файл Excel (.xlsx)')}
 const sheet=book.worksheets[0];if(!sheet)fail(400,'В файле нет листов');if(sheet.rowCount>5001)fail(400,'Максимум 5000 строк за один импорт');
 const expected=kind==='records'?recordHeaders:['Обозначение'],headers=sheet.getRow(1).values as unknown[],columns=expected.map(h=>headers.findIndex(v=>v===h));
 if((kind==='records'?[0,1,2,3,4,5]:[0]).some(i=>columns[i]<1))fail(400,'Неверные заголовки. Используйте файл из экспорта соответствующего раздела.');
 if(kind==='records'&&headers.filter(v=>v==='ID').length>1)fail(400,'В файле несколько столбцов ID');
 const errors:{row:number;message:string}[]=[],data:unknown[]=[],items:ImportItem[]=[];let blocked=0,missingIds=false;
 const names=new Set(catalog.map(m=>mixtureKey(m.name))),ids=new Set<string>(),existing=new Map(records.map(r=>[r.id.toLowerCase(),r]));
 const read=(row:ExcelJS.Row,i:number)=>{if(columns[i]<1)return '';const v=row.getCell(columns[i]).value;if(v===null||v===undefined)return '';if(typeof v==='string'||typeof v==='number'||v instanceof Date)return v;throw Error('Формулы и составные значения в полях не поддерживаются')};
 for(let n=2;n<=sheet.rowCount;n++){
  const row=sheet.getRow(n);if(!row.hasValues)continue;
  try{
   if(kind==='mixtures'){const d=mixtureSchema.parse({name:read(row,0)}),key=mixtureKey(d.name);if(names.has(key))throw Error('Смесь уже существует или повторяется в файле');names.add(key);data.push(d)}
   else{
    const rawId=read(row,9);if(rawId!==''&&typeof rawId!=='string')throw Error('ID должен быть текстовым идентификатором из экспорта');
    const id=rawId===''?randomUUID():databaseIdSchema.parse(String(rawId).trim()),previous=existing.get(id);
    const rawDate=read(row,0),date=rawDate instanceof Date?rawDate.toISOString().slice(0,10):String(rawDate),name=String(read(row,3)),m=catalog.find(m=>mixtureKey(m.name)===mixtureKey(name));
    if(!m)throw Error('Смесь отсутствует в базе: '+name);
    const input=recordSchema.parse({date,sup:String(read(row,1)),step:read(row,2),mixtureId:m.id,mms:read(row,4),sheet:read(row,5),comments:columns[8]<1&&previous?previous.comments:String(read(row,8)),...(previous?{version:previous.version}:{})});
    validateMixture(input,catalog,previous?.mixtureId);
    if(ids.has(id))throw Error('ID '+id+' повторяется в файле');ids.add(id);if(rawId==='')missingIds=true;
    const planned={...input,id,row:n,mixtureName:m.name},item=describeImport(planned,previous);
    data.push({...planned,action:item.action});items.push(item);
    if(item.action!=='unchanged'&&calculate(input.mms,input.sheet).status==='Заблокировать')blocked++;
   }
  }catch(e){const err=e as any;errors.push({row:n,message:err.issues?err.issues.map((i:any)=>i.message).join('; '):err.message})}
 }
 if(!data.length&&!errors.length)errors.push({row:2,message:'В файле нет данных'});
 return {data,errors,blocked,items,missingIds,created:items.filter(i=>i.action==='create').length,updated:items.filter(i=>i.action==='update').length,unchanged:items.filter(i=>i.action==='unchanged').length};
}
export async function previewImport(buffer:Buffer,kind:ImportKind,actor:User):Promise<ImportPreview>{
 const parsed=await parseWorkbook(buffer,kind,await listMixtures(),kind==='records'?await listRecords():[]);let id:string|null=null;
 if(!parsed.errors.length){id=randomUUID();await pool.query('INSERT INTO import_jobs(id,actor_id,kind,payload) VALUES($1,$2,$3,$4)',[id,actor.id,kind,JSON.stringify(parsed.data)])}
 return {id,count:parsed.data.length,blocked:parsed.blocked,errors:parsed.errors,...(kind==='records'?{items:parsed.items,created:parsed.created,updated:parsed.updated,unchanged:parsed.unchanged,missingIds:parsed.missingIds}:{})};
}
export async function confirmImport(id:string,kind:ImportKind,actor:User){
 return transaction(async db=>{
  await lock(db,'catalog');const job=(await db.query('SELECT payload FROM import_jobs WITH (UPDLOCK,HOLDLOCK) WHERE id=$1 AND actor_id=$2 AND kind=$3 AND consumed_at IS NULL AND expires_at>SYSUTCDATETIME()',[id,actor.id,kind])).rows[0];
  if(!job)fail(409,'Предпросмотр истёк или уже импортирован. Загрузите файл повторно.');
  const data=job.payload as unknown[],blocked:Measurement[]=[];let created=0,updated=0,unchanged=0;
  if(kind==='records')validateRecordImportPlan(data as RecordImportRow[],await listRecords(db),await listMixtures(db));
  for(const body of data){if(kind==='mixtures'){await insertMixture(db,body,actor);created++}else{const row=body as RecordImportRow;if(row.action==='unchanged'){unchanged++;continue}const r=await insertRecord(db,row,actor,row.action==='update'?row.id:null,{newId:row.action==='create'?row.id:undefined,allowDateChange:true});if(row.action==='create')created++;else updated++;if(r.status==='Заблокировать')blocked.push(r)}}
  await db.query('UPDATE import_jobs SET consumed_at=SYSUTCDATETIME() WHERE id=$1',[id]);return {count:created+updated,created,updated,unchanged,blocked};
 });
}
