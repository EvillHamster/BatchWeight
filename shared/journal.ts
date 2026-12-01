import type {Measurement} from "./domain.js";
import {units,weight} from "./weight.ts";
import {normalize} from "./mixture-search.ts";
function scaled(s:string){const t=s.trim().replace(",",".");if(!/^-?\d{1,14}(?:\.\d{1,12})?$/.test(t))throw Object.assign(new Error("Некорректная граница числового фильтра"),{status:400});return t.startsWith("-")?-units(weight(t.slice(1))):units(weight(t))}
export function filterRecords(records:Measurement[],q:Record<string,unknown>){
 const text=(key:string)=>typeof q[key]==="string"?q[key] as string:"";
 const tokens=normalize(text("search")).split(" ").filter(Boolean);
 for(const key of ["mms","sheet","delta"]){
   const min=text(key+"Min"),max=text(key+"Max");
   if(min)scaled(min);if(max)scaled(max);
   if(min&&max&&scaled(min)>scaled(max))throw Object.assign(new Error("Нижняя граница фильтра больше верхней"),{status:400});
 }
 if(text("from")&&text("to")&&text("from")>text("to"))throw Object.assign(new Error("Начальная дата позже конечной"),{status:400});
 let rows=records.filter(r=>{
 if(tokens.some(t=>!normalize([r.date,r.sup,r.step,r.mixtureName,r.mms,r.sheet,r.delta,r.status,r.comments].join(" ")).includes(t)))return false;
 if(text("sup")&&!r.sup.includes(text("sup")))return false;
 if(text("step")&&!text("step").split(",").includes(r.step))return false;
 if(text("mixtureId")&&!text("mixtureId").split(",").includes(r.mixtureId))return false;
 if(text("status")&&!text("status").split(",").includes(r.status))return false;
 if(text("from")&&r.date<text("from")||text("to")&&r.date>text("to"))return false;
 for(const key of ["mms","sheet","delta"] as const){const n=scaled(r[key]);if(text(key+"Min")&&n<scaled(text(key+"Min"))||text(key+"Max")&&n>scaled(text(key+"Max")))return false}
 return true;
 });
 const key=(["date","sup","step","mixtureName","mms","sheet","delta","status","comments"].includes(text("sort"))?text("sort"):"date") as keyof Measurement;
 const direction=text("direction")==="asc"?1:-1;
 rows.sort((a,b)=>{let cmp=0;if(["mms","sheet","delta"].includes(key)){const x=scaled(String(a[key])),y=scaled(String(b[key]));cmp=x<y?-1:x>y?1:0}else cmp=String(a[key]).localeCompare(String(b[key]),"ru");return direction*cmp||a.id.localeCompare(b.id)});
 return rows;
}

