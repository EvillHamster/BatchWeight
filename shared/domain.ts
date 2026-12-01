import { z } from "zod";
export const roles = ["KEYUSER", "ADMIN", "QUALITY", "OPERATOR"] as const;
export type Role = typeof roles[number];
export const roleNames: Record<Role,string> = {KEYUSER:"keyuser",ADMIN:"Администратор",QUALITY:"Качество",OPERATOR:"Сотрудник"};
export interface User {id:string;login:string;name:string;role:Role;active:boolean;version:number}
export const databaseIdSchema = z.guid("Некорректный идентификатор").toLowerCase();
export const supSchema = z.string().regex(/^[0-9]{7}$/, "Введите ровно 7 цифр");
import {steps,matchesStep,type Step} from "./mixtures.js";
export {steps,matchesStep,mixtureKey,isFinal} from "./mixtures.js";
export type {Step} from "./mixtures.js";
export type Status = "Одобрено" | "Заблокировать";
export interface Mixture {id:string;name:string;archived?:boolean;recordCount?:number;version?:number}
export interface Measurement {id:string;date:string;sup:string;step:Step;mixtureId:string;mixtureName:string;mms:string;sheet:string;delta:string;status:Status;comments:string;version:number}
import {weight} from "./weight.js";
export {weight,units,decimal,calculate} from "./weight.js";
export const weightSchema=z.union([z.string(),z.number()]).transform((v,c)=>{
 try{return weight(v)}catch(e){c.addIssue({code:"custom",message:(e as Error).message});return z.NEVER}
});
export const dateSchema=z.string().regex(/^\d{4}-\d{2}-\d{2}$/,"Некорректная дата").refine(s=>{
 const d=new Date(s+"T00:00:00Z"); return !Number.isNaN(d.valueOf())&&d.toISOString().slice(0,10)===s;
},"Некорректная дата");
export const recordSchema=z.object({
 date:dateSchema,sup:supSchema,step:z.enum(steps,{error:"Выберите шаг"}),mixtureId:databaseIdSchema,
 mms:weightSchema,sheet:weightSchema,comments:z.string().max(10000,"Комментарий слишком длинный").default(""),
 version:z.number().int().positive().optional()
});
export type RecordInput=z.infer<typeof recordSchema>;
export const mixtureSchema=z.object({name:z.string().trim().min(1,"Введите обозначение").max(120)});
export function validateMixture(input:RecordInput,catalog:Mixture[],allowArchivedId?:string){
 const m=catalog.find(m=>m.id===input.mixtureId);
 if(!m) throw Object.assign(new Error("Выберите существующую смесь из базы"),{status:400});
 if(m.archived && m.id!==allowArchivedId) throw Object.assign(new Error("Смесь в архиве. Выберите смесь в работе."),{status:400});
 if(!matchesStep(input.step,m.name)) throw Object.assign(new Error("Смесь не соответствует выбранному шагу"),{status:400});
 return m;
}
export const today=()=>{const d=new Date();return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0")};

