import test from "node:test";
import assert from "node:assert/strict";
import {weight,calculate} from "../shared/weight.ts";
import {searchMixtures,searchRank} from "../shared/mixture-search.ts";
import {matchesStep,mixtureKey} from "../shared/mixtures.ts";
import {filterRecords} from "../shared/journal.ts";

for(const name of ["H123","h123","Н123","н123","  H123  ","\tн123\t"])
 test("Совместимость смеси "+name,()=>{for(const step of ["FMF","FMR"])assert.ok(matchesStep(step,name));for(const step of ["M1","M2"])assert.ok(!matchesStep(step,name))});
test("Обычные смеси и неизвестный шаг",()=>{assert.ok(matchesStep("M1","AB123"));assert.ok(matchesStep("M2","AB123"));assert.ok(!matchesStep("FMF","AB123"));assert.ok(!matchesStep("X","AB123"))});
test("Ключ смеси сохраняет обозначение без регистра и краевых пробелов",()=>assert.equal(mixtureKey(" Ab123 "),mixtureKey("ab123")));
const rows=Array.from({length:48},(_,i)=>({id:String(i).padStart(4,"0"),date:"2026-11-26",sup:String(i).padStart(7,"0"),step:i%2?"M1":"FMF",mixtureId:i%2?"a":"b",mixtureName:i%2?"AB123":"H123",mms:"100",sheet:i%2?"108.1":"95",delta:i%2?"8.1":"-5",status:i%2?"Заблокировать":"Одобрено",comments:i===47?"needle":"",version:1}));
test("Фильтрация на всём журнале, включая последнюю страницу",()=>assert.deepEqual(filterRecords(rows,{search:"needle",step:"M1",mixtureId:"a",status:"Заблокировать",deltaMin:"8"}).map(r=>r.sup),["0000047"]));
test("Множественный выбор и сортировка",()=>{const r=filterRecords(rows,{step:"M1,FMF",mixtureId:"a",deltaMin:"8,1",deltaMax:"8.1",sort:"sup",direction:"desc"});assert.equal(r.length,24);assert.equal(r[0].sup,"0000047")});
test("Фильтр отрицательных дельт",()=>assert.equal(filterRecords(rows,{deltaMin:"-6",deltaMax:"0"}).length,24));
test("Некорректные диапазоны",()=>{assert.throws(()=>filterRecords([],{mmsMin:"abc"}));assert.throws(()=>filterRecords(rows,{deltaMin:"9",deltaMax:"8"}));assert.throws(()=>filterRecords([],{from:"2026-11-27",to:"2026-11-26"}))});
test("Совместный поиск и даты",()=>{assert.equal(filterRecords(rows,{from:"2026-11-27"}).length,0);assert.equal(filterRecords(rows,{search:"ab123 0000047"}).length,1)});

for (const [mms,sheet,delta,status] of [
 ["100","108","8","Одобрено"],
 ["100","108.1","8.1","Заблокировать"],
 ["100","100","0","Одобрено"],
 ["100","95","-5","Одобрено"],
 ["0.1","8.1","8","Одобрено"],
 ["0.2","8.200000000001","8.000000000001","Заблокировать"],
 ["0.2","8.199999999999","7.999999999999","Одобрено"],
 ["100,1","108,1","8","Одобрено"],
 ["99999999999990","99999999999998.000000000001","8.000000000001","Заблокировать"],
 ["8","0","-8","Одобрено"],
 ["0","0","0","Одобрено"]
]) test("Расчёт "+mms+" / "+sheet,()=>assert.deepEqual(calculate(mms,sheet),{delta,status}));

test("Нормализация веса",()=>assert.equal(weight("00100,1000"),"100.1"));
for(const invalid of ["","-1","NaN","Infinity","1e3","1.2.3","1 2","100000000000000","0.0000000000001",null,{},true])
 test("Некорректный вес "+String(invalid),()=>assert.throws(()=>weight(invalid)));

test("Поиск: регистр, е/ё и пробелы",()=>assert.equal(searchRank("  СМЁСЬ   AB12 ","смесь ab12"),0));
test("Поиск: фрагменты в любом порядке",()=>assert.equal(searchRank("AB12 Смесь Пример","пример ab12"),2));
test("Ранжирование: точное, начало, часть, опечатка",()=>{
 const names=["X AB12","AB12 Плюс","AB12","AC12"].map(name=>({name}));
 assert.deepEqual(searchMixtures(names,"AB12").map(m=>m.name),["AB12","AB12 Плюс","X AB12","AC12"]);
});
test("Опечатки не заменяют цифры",()=>assert.equal(searchRank("AC13","AB12"),Infinity));
test("Нет результатов",()=>assert.deepEqual(searchMixtures([{name:"H123"}],"другой"),[]));

