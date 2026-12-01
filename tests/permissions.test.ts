import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {can,permissions,canManageAccount,assignableRoles,apiPermission,canOpenPage} from '../shared/permissions.js';
import {profileSchema} from '../shared/accounts.js';
import {helpSections} from '../shared/help.js';
import {hashPassword,verifyPassword} from '../server/security.js';
import {UserGuide} from '../src/UserGuide.js';
import {bindHelpShortcut} from '../src/help-shortcut.js';
import type {User,Role} from '../shared/domain.js';
const expected:Record<Role,readonly string[]>={KEYUSER:permissions,ADMIN:permissions,QUALITY:['journal.view','journal.export','profile.edit','help.view'],OPERATOR:['journal.view','record.create','record.edit','help.view']};
for(const role of Object.keys(expected) as Role[]){
 test('Complete permission matrix '+role,()=>{for(const permission of permissions)assert.equal(can({role},permission),expected[role].includes(permission),role+' '+permission)});
 test('Role-specific help renders available functions only '+role,()=>{const user:User={id:'u',login:'test',name:'Test',role,active:true,version:1};const sections=helpSections(user),titles=sections.map(s=>s.title);assert.equal(titles.includes('Пользователи'),['KEYUSER','ADMIN'].includes(role));assert.equal(titles.includes('Настройки профиля'),role!=='OPERATOR');assert.equal(titles.includes('Экспорт журнала'),role!=='OPERATOR');assert.equal(titles.includes('Создать и отредактировать запись'),role!=='QUALITY');const html=renderToStaticMarkup(createElement(UserGuide,{user,onClose:()=>{}}));assert.match(html,/role="dialog"/);assert.match(html,/SUP/);assert.match(html,/7 цифр/);assert.match(html,/Заблокировать/);assert.match(html,/Escape/);if(role==='ADMIN')assert.match(html,/Администратор управляет всеми ролями, кроме keyuser/)})
}
test('Account management protects keyuser from every administrator action',()=>{for(const role of ['KEYUSER','ADMIN','QUALITY','OPERATOR'] as Role[]){assert.equal(canManageAccount({role},{role:'KEYUSER'}),role==='KEYUSER');assert.equal(assignableRoles({role}).includes('KEYUSER'),role==='KEYUSER')}assert.equal(canManageAccount({role:'ADMIN'},{role:'QUALITY'}),true)});
test('All protected API groups use shared permission mapping',()=>{const cases=[['GET','/records','journal.view'],['POST','/records','record.create'],['PUT','/records/id','record.edit'],['DELETE','/records/id','record.delete'],['POST','/records/delete/confirm','record.delete'],['POST','/records/import/confirm','journal.import'],['GET','/records/export','journal.export'],['GET','/records/template','journal.import'],['GET','/mixtures/options','journal.view'],['GET','/mixtures','mixtures.manage'],['POST','/mixtures/import/preview','mixtures.manage'],['DELETE','/users/id','users.manage'],['PUT','/users/id/role','users.manage'],['PUT','/auth/profile','profile.edit'],['GET','/help','help.view']];for(const [method,path,result] of cases)assert.equal(apiPermission(method,path),result)});
test('Direct page access follows role permissions',()=>{assert.equal(canOpenPage({role:'OPERATOR'},'mixtures'),false);assert.equal(canOpenPage({role:'QUALITY'},'users'),false);assert.equal(canOpenPage({role:'OPERATOR'},'account'),false);assert.equal(canOpenPage({role:'QUALITY'},'account'),true);assert.equal(canOpenPage(null,'journal'),false)});
test('Profile permits blank new password, refuses mismatched confirmation and role injection',()=>{const d={login:'test',name:'Test',currentPassword:'old-pass',password:'',confirmPassword:''};assert.ok(profileSchema.safeParse(d).success);assert.ok(!profileSchema.safeParse({...d,password:'new-pass'}).success);assert.ok(!profileSchema.safeParse({...d,role:'KEYUSER'}).success)});
test('F1 prevents browser help, repeated events retain one open state, cleanup removes listener',()=>{const target=new EventTarget();let open=false;const close=bindHelpShortcut(target as unknown as Window,()=>{open=true});for(let i=0;i<3;i++){const event=new Event('keydown',{cancelable:true});Object.defineProperty(event,'key',{value:'F1'});target.dispatchEvent(event);assert.equal(event.defaultPrevented,true);assert.equal(open,true)}close();open=false;const event=new Event('keydown',{cancelable:true});Object.defineProperty(event,'key',{value:'F1'});target.dispatchEvent(event);assert.equal(open,false);assert.equal(event.defaultPrevented,false)});
test('Scrypt hashes are salted and verify passwords without storing plaintext',async()=>{const a=await hashPassword('test-password'),b=await hashPassword('test-password');assert.notEqual(a,b);assert.ok(!a.includes('test-password'));assert.equal(await verifyPassword('test-password',a),true);assert.equal(await verifyPassword('wrong',a),false)});

test('Escape closes only the topmost help modal and Tab keeps focus inside it',async()=>{
 const {modalKeydown}=await import('../src/modal-keyboard.js');let bottomClosed=0,topClosed=0,focus='';
 const first={focus:()=>focus='first'},last={focus:()=>focus='last'};
 const doc={querySelectorAll:()=>[bottom,top],activeElement:last};
 const bottom={ownerDocument:doc,querySelectorAll:()=>[first,last]} as unknown as HTMLElement,top={ownerDocument:doc,querySelectorAll:()=>[first,last]} as unknown as HTMLElement;
 const e=new Event('keydown',{cancelable:true}) as KeyboardEvent;Object.defineProperty(e,'key',{value:'Escape'});modalKeydown(e,bottom,()=>bottomClosed++);modalKeydown(e,top,()=>topClosed++);assert.equal(bottomClosed,0);assert.equal(topClosed,1);assert.equal(e.defaultPrevented,true);
 const tab=new Event('keydown',{cancelable:true}) as KeyboardEvent;Object.defineProperty(tab,'key',{value:'Tab'});Object.defineProperty(tab,'shiftKey',{value:false});modalKeydown(tab,top,()=>{});assert.equal(focus,'first');assert.equal(tab.defaultPrevented,true);
});
