import {calculate,recordSchema,validateMixture,weight,type Measurement,type Mixture} from '../shared/domain.js';
import type {RecordImportRow,ImportItem} from '../shared/imports.js';
const fields=[['date','Дата'],['sup','SUP'],['step','Шаг'],['mixtureName','Смесь'],['mms','Вес согласно MMS'],['sheet','Вес согласно сопроводительному листу'],['delta','Дельта веса'],['status','Результат'],['comments','Комментарии']] as const;
function text(key:string,value:unknown){const s=String(value??'');if(['mms','sheet','delta'].includes(key)&&s){try{if(s.startsWith('-')){const abs=weight(s.slice(1));return abs==='0'?'0':'-'+abs}return weight(s)}catch{}}return s}
export function describeImport(row:Omit<RecordImportRow,'action'>,previous?:Measurement):ImportItem{
 const after={...row,...calculate(row.mms,row.sheet)};
 const changes=fields.filter(([key])=>!previous||text(key,previous[key])!==text(key,after[key])).map(([key,field])=>({field,before:previous?text(key,previous[key]):'—',after:text(key,after[key])}));
 return {id:row.id,row:row.row,sup:row.sup,action:previous?(changes.length?'update':'unchanged'):'create',changes};
}
export function validateRecordImportPlan(rows:RecordImportRow[],records:Measurement[],catalog:Mixture[]){
 const current=new Map(records.map(r=>[r.id.toLowerCase(),r])),seen=new Set<string>();
 for(const row of rows){
  if(!row.id||!['create','update','unchanged'].includes(row.action)||seen.has(row.id))throw Object.assign(Error('План импорта устарел. Загрузите файл повторно.'),{status:409});seen.add(row.id);
  const previous=current.get(row.id.toLowerCase());
  if(row.action==='create'?!!previous:!previous||previous.version!==row.version)throw Object.assign(Error('Запись ID '+row.id+' изменилась после предварительного просмотра. Загрузите файл повторно.'),{status:409});
  const input=recordSchema.parse(row),mixture=validateMixture(input,catalog,previous?.mixtureId);
  if(mixture.name!==row.mixtureName)throw Object.assign(Error('Обозначение смеси изменилось. Загрузите файл повторно.'),{status:409});
 }
}
