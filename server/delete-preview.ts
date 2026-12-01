import {createHash,randomUUID} from 'node:crypto';
import {filterRecords} from '../shared/journal.js';
import {dateSchema,steps,type Measurement} from '../shared/domain.js';
export function deletionQuery(source:Record<string,unknown>){
 const query:Record<string,string>={};
 for(const key of ['search','sup','step','mixtureId','status','from','to']){const value=source[key];if(value!==undefined&&typeof value!=='string')throw Error('Некорректный фильтр');if(typeof value==='string'&&value.trim())query[key]=value.trim()}
 for(const key of ['from','to'])if(query[key])dateSchema.parse(query[key]);
 if(query.step&&!query.step.split(',').every(s=>steps.includes(s as typeof steps[number])))throw Error('Некорректный шаг');
 if(query.status&&!query.status.split(',').every(s=>['Одобрено','Заблокировать'].includes(s)))throw Error('Некорректный результат');
 return query;
}
const fingerprint=(rows:Measurement[])=>createHash('sha256').update(rows.map(r=>r.id+':'+r.version).sort().join('|')).digest('hex');
export class DeletionPreviews{
 private jobs=new Map<string,{actor:string;query:Record<string,string>;fingerprint:string;expires:number}>();
 preview(records:Measurement[],query:Record<string,unknown>,actor:string){
  for(const [key,value] of this.jobs)if(value.expires<Date.now())this.jobs.delete(key);
  const filters=deletionQuery(query),rows=filterRecords(records,filters),all=!Object.keys(filters).length,token=randomUUID();
  this.jobs.set(token,{actor,query:filters,fingerprint:fingerprint(rows),expires:Date.now()+10*60*1000});
  return {token,count:rows.length,all,confirmation:all?'УДАЛИТЬ ВСЁ':'УДАЛИТЬ'};
 }
 validate(records:Measurement[],input:{token?:unknown;confirmation?:unknown},actor:string){
  const job=this.jobs.get(String(input.token));
  if(!job||job.actor!==actor||job.expires<Date.now())throw Object.assign(Error('Предварительный просмотр устарел. Обновите его.'),{status:409});
  const phrase=Object.keys(job.query).length?'УДАЛИТЬ':'УДАЛИТЬ ВСЁ';
  if(input.confirmation!==phrase)throw Object.assign(Error('Введите '+phrase+' для подтверждения'),{status:400});
  const rows=filterRecords(records,job.query);
  if(fingerprint(rows)!==job.fingerprint)throw Object.assign(Error('Состав записей изменился. Обновите предварительный просмотр.'),{status:409});
  return rows;
 }
 consume(token:string){this.jobs.delete(token)}
}
