import type {RecordInput,Measurement} from './domain';
export type ImportKind='records'|'mixtures';
export type ImportAction='create'|'update'|'unchanged';
export type RecordImportRow=RecordInput&{id:string;row:number;action:ImportAction;mixtureName:string};
export interface ImportChange{field:string;before:string;after:string}
export interface ImportItem{row:number;id:string;sup:string;action:ImportAction;changes:ImportChange[]}
export interface ImportPreview{id:string|null;count:number;blocked:number;errors:{row:number;message:string}[];created?:number;updated?:number;unchanged?:number;items?:ImportItem[];missingIds?:boolean}
