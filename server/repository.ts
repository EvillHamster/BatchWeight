import {z} from "zod";
import {DeletionPreviews} from "./delete-preview.js";
import { pool,transaction,lock, type DbClient } from "./db.js";
import { audit } from "./audit.js";
import {recordSchema,mixtureSchema,validateMixture,calculate,type User,type Mixture,type Measurement,type RecordInput,mixtureKey} from "../shared/domain.js";
import {filterRecords} from "../shared/journal.js";
export function fail(status:number,message:string):never{throw Object.assign(new Error(message),{status})}
const projection="id,CONVERT(varchar(10),date,23) AS date,sup,step,mixture_id AS mixtureId,mixture_name AS mixtureName,CONVERT(varchar(40),mms) AS mms,CONVERT(varchar(40),sheet) AS sheet,CONVERT(varchar(40),delta) AS delta,status,comments,version";
export async function listMixtures(db:DbClient=pool):Promise<Mixture[]>{return(await db.query<Mixture>("SELECT m.id,m.name,m.archived,m.version,(SELECT COUNT(*) FROM measurements r WHERE r.mixture_id=m.id) AS recordCount FROM mixtures m ORDER BY m.name,m.id")).rows}
export async function listRecords(db:DbClient=pool):Promise<Measurement[]>{return(await db.query<Measurement>("SELECT "+projection+" FROM measurements")).rows}
export async function insertMixture(db:DbClient,body:unknown,actor:User){
 const d=mixtureSchema.parse(body);const key=mixtureKey(d.name);
 if((await listMixtures(db)).some(m=>mixtureKey(m.name)===key))fail(409,"Такая смесь уже существует");
 const m=(await db.query<Mixture>("INSERT INTO mixtures(name,name_key) OUTPUT inserted.id,inserted.name VALUES($1,$2)",[d.name,key])).rows[0];
 await audit(db,actor,"mixture.create","mixtures",m.id,null,m);return m;
}
export async function insertRecord(db:DbClient,body:unknown,actor:User,id:string|null=null,options:{newId?:string;allowDateChange?:boolean}={}){
 const previous=id?(await db.query<Measurement>("SELECT "+projection+" FROM measurements WITH (UPDLOCK,HOLDLOCK) WHERE id=$1",[id])).rows[0]:undefined;
 const d=recordSchema.parse(body),m=validateMixture(d,await listMixtures(db),previous?.mixtureId);
 const values=[d.date,d.sup,d.step,m.id,m.name,d.mms,d.sheet,d.comments];
 if(id){
 const old=(await db.query<Measurement>("SELECT "+projection+" FROM measurements WITH (UPDLOCK,HOLDLOCK) WHERE id=$1",[id])).rows[0];
 if(!old)fail(404,"Запись не найдена");
 if(old.version!==d.version)fail(409,"Запись изменена другим пользователем. Обновите журнал.");
 // The creation date cannot be changed by editing.
 if(!options.allowDateChange)values[0]=old.date;
 const r=await db.query<{id:string}>("UPDATE measurements SET date=$1,sup=$2,step=$3,mixture_id=$4,mixture_name=$5,mms=CONVERT(decimal(28,12),$6),sheet=CONVERT(decimal(28,12),$7),comments=$8,version=version+1 OUTPUT inserted.id WHERE id=$9 AND version=$10",[...values,id,d.version]);
 if(!r.rowCount)fail(409,"Запись уже изменена");
 }else{id=(await db.query<{id:string}>(options.newId?"INSERT INTO measurements(id,date,sup,step,mixture_id,mixture_name,mms,sheet,comments,created_by) OUTPUT inserted.id VALUES($10,$1,$2,$3,$4,$5,CONVERT(decimal(28,12),$6),CONVERT(decimal(28,12),$7),$8,$9)":"INSERT INTO measurements(date,sup,step,mixture_id,mixture_name,mms,sheet,comments,created_by) OUTPUT inserted.id VALUES($1,$2,$3,$4,$5,CONVERT(decimal(28,12),$6),CONVERT(decimal(28,12),$7),$8,$9)",options.newId?[...values,actor.id,options.newId]:[...values,actor.id])).rows[0].id}
 const saved=(await db.query<Measurement>("SELECT "+projection+" FROM measurements WHERE id=$1",[id])).rows[0];
 await audit(db,actor,"record.save","measurements",id,previous??null,saved,{},d.sup);return saved;
}
export const mixtureRepository={
 list:()=>listMixtures(),
 create:(body:unknown,actor:User)=>transaction(async db=>{await lock(db,"catalog");return insertMixture(db,body,actor)}),
 update:(id:string,body:unknown,actor:User)=>transaction(async db=>{
  await lock(db,"catalog");
  const d=z.object({name:mixtureSchema.shape.name,archived:z.boolean(),version:z.number().int().positive()}).parse(body);
  const catalog=await listMixtures(db),old=catalog.find(m=>m.id===id);
  if(!old)fail(404,"Смесь не найдена");if(old.version!==d.version)fail(409,"Смесь изменена. Обновите список.");
  if(catalog.some(m=>m.id!==id&&mixtureKey(m.name)===mixtureKey(d.name)))fail(409,"Такая смесь уже существует");
  const linked=(await listRecords(db)).filter(r=>r.mixtureId===id);
  for(const r of linked)validateMixture({...r,mixtureId:id},[{...old,name:d.name,archived:false}]);
  await db.query("UPDATE mixtures SET name=$1,name_key=$2,archived=$3,version=version+1 WHERE id=$4",[d.name,mixtureKey(d.name),d.archived,id]);
  if(old.name!==d.name)await db.query("UPDATE measurements SET mixture_name=$1,version=version+1 WHERE mixture_id=$2",[d.name,id]);
  const saved=(await listMixtures(db)).find(m=>m.id===id)!;await audit(db,actor,"mixture.update","mixtures",id,old,saved);return saved;
 }),
 delete:(id:string,version:number,actor:User)=>transaction(async db=>{
  await lock(db,"catalog");const old=(await listMixtures(db)).find(m=>m.id===id);
  if(!old)fail(404,"Смесь не найдена");if(old.version!==version)fail(409,"Смесь изменена. Обновите список.");
  if(old.recordCount)fail(409,"У смеси есть записи измерений. Её можно отправить в архив; удалить можно после удаления связанных записей.");
  await db.query("DELETE FROM mixtures WHERE id=$1",[id]);await audit(db,actor,"mixture.delete","mixtures",id,old,null);
 })
};
const deletionPreviews=new DeletionPreviews();
export const recordRepository={
 previewDelete:async(query:Record<string,unknown>,actor:User)=>deletionPreviews.preview(await listRecords(),query,actor.id),
 confirmDelete:(body:{token:string;confirmation:string},actor:User)=>transaction(async db=>{
  await lock(db,"catalog");const records=deletionPreviews.validate(await listRecords(db),body,actor.id);
  for(const old of records){await db.query("DELETE FROM measurements WHERE id=$1",[old.id]);await audit(db,actor,"record.delete","measurements",old.id,old,null)}
  return {count:records.length};
 }).then(result=>{deletionPreviews.consume(body.token);return result}),
 async all(query:Record<string,unknown>){return filterRecords(await listRecords(),query)},
 async list(query:Record<string,unknown>){
 const records=await this.all(query);const size=15,page=Math.max(1,Math.floor(Number(query.page))||1);
 return {records:records.slice((page-1)*size,page*size),total:records.length,ok:records.filter(r=>r.status==="Одобрено").length,nok:records.filter(r=>r.status==="Заблокировать").length};
 },
 save:(id:string|null,body:unknown,actor:User)=>transaction(async db=>{await lock(db,"catalog","Shared");return insertRecord(db,body,actor,id)}),
 delete:(id:string,version:number,actor:User)=>transaction(async db=>{
 await lock(db,"catalog","Shared");
 const old=(await db.query<Measurement>("SELECT "+projection+" FROM measurements WITH (UPDLOCK,HOLDLOCK) WHERE id=$1",[id])).rows[0];
 if(!old)fail(404,"Запись не найдена");if(old.version!==version)fail(409,"Запись изменена. Обновите журнал.");
 await db.query("DELETE FROM measurements WHERE id=$1 AND version=$2",[id,version]);await audit(db,actor,"record.delete","measurements",id,old,null);
 })
};

