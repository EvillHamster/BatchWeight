import type {User,Role} from './domain';
export const permissions=['journal.view','record.create','record.edit','record.delete','journal.import','journal.export','mixtures.manage','users.manage','profile.edit','help.view'] as const;
export type Permission=typeof permissions[number];
const grants:Record<Role,readonly Permission[]>={
 KEYUSER:permissions,
 ADMIN:permissions,
 QUALITY:['journal.view','journal.export','profile.edit','help.view'],
 OPERATOR:['journal.view','record.create','record.edit','help.view'],
};
export function can(user:Pick<User,'role'>|null|undefined,permission:Permission){return !!user&&!!grants[user.role]?.includes(permission)}
export function assertPermission(user:Pick<User,'role'>|null|undefined,permission:Permission){if(!can(user,permission))throw Object.assign(Error('Недостаточно прав для этого действия'),{status:403})}
export const isManager=(user:Pick<User,'role'>)=>can(user,'users.manage');
export const canManageAccount=(actor:Pick<User,'role'>,target:Pick<User,'role'>)=>isManager(actor)&&(actor.role==='KEYUSER'||target.role!=='KEYUSER');
export const assignableRoles=(actor:Pick<User,'role'>):Role[]=>actor.role==='KEYUSER'?['KEYUSER','ADMIN','QUALITY','OPERATOR']:actor.role==='ADMIN'?['ADMIN','QUALITY','OPERATOR']:[];
export const canEditMeasurement=(user:Pick<User,'role'>)=>can(user,'record.edit');
export function apiPermission(method:string,path:string):Permission|null{
 if(path==='/auth/profile'||path==='/auth/credentials')return 'profile.edit';
 if(path==='/help')return 'help.view';
 if(path==='/users'||path.startsWith('/users/'))return 'users.manage';
 if(path==='/mixtures/options')return 'journal.view';
 if(path==='/mixtures'||path.startsWith('/mixtures/'))return 'mixtures.manage';
 if(path.startsWith('/records/delete/'))return 'record.delete';
 if(path.startsWith('/records/import/')||path==='/records/template')return 'journal.import';
 if(path==='/records/export')return 'journal.export';
 if(path==='/records'||path.startsWith('/records/'))return method==='GET'?'journal.view':method==='POST'?'record.create':method==='PUT'?'record.edit':method==='DELETE'?'record.delete':null;
 return null;
}

export const canOpenPage=(user:Pick<User,"role">|null,tab:string)=>tab==="journal"?can(user,"journal.view"):tab==="mixtures"?can(user,"mixtures.manage"):tab==="users"?can(user,"users.manage"):tab==="account"?can(user,"profile.edit"):false;
