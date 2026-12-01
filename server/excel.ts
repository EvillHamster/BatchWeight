import ExcelJS from "exceljs";
import {type Measurement,type Mixture} from "../shared/domain.js";
export const recordHeaders=["Дата","SUP","Шаг","Смесь","Вес согласно MMS","Вес согласно сопроводительному листу","Дельта веса","Результат","Комментарии","ID"];
export function workbook(kind:"records"|"mixtures",rows:(Measurement|Mixture)[]=[]){
 const book=new ExcelJS.Workbook();book.creator="BatchWeight";const sheet=book.addWorksheet(kind==="records"?"Журнал":"База смесей");
 sheet.addRow(kind==="records"?recordHeaders:["Обозначение"]);
 for(const r of rows){if(kind==="records"){const m=r as Measurement;sheet.addRow([m.date,m.sup,m.step,m.mixtureName,m.mms,m.sheet,m.delta,m.status,m.comments,m.id])}else sheet.addRow([(r as Mixture).name])}
 sheet.getRow(1).font={bold:true,color:{argb:"FFFFFFFF"}};sheet.getRow(1).fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF3B5575"}};
 sheet.views=[{state:"frozen",ySplit:1}];sheet.columns.forEach((col,i)=>{col.width=kind==="records"?[14,14,10,26,24,42,24,22,45,40][i]:40;col.numFmt="@"});sheet.autoFilter={from:"A1",to:kind==="records"?"J1":"A1"};
 return book;
}

