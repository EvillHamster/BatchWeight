import test from "node:test";
import assert from "node:assert/strict";
import {recordSchema,supSchema,matchesStep,validateMixture,mixtureKey,dateSchema,type Measurement} from "../shared/domain.js";
import {filterRecords} from "../shared/journal.js";
const id="00000000-0000-4000-8000-000000000001";
const input={date:"2026-11-26",sup:"0011223",step:"M1",mixtureId:id,mms:"100",sheet:"108,1",comments:""};
test("SUP: leading zeroes and repeated digits",()=>{assert.equal(supSchema.parse("0011223"),"0011223");assert.equal(supSchema.parse("1111111"),"1111111")});
for(const sup of ["123456","12345678","12a4567"," 123456","１２３４５６７","123 567",1234567])
 test("SUP rejects "+sup,()=>assert.equal(supSchema.safeParse(sup).success,false));
for(const name of ["H123","h123","Н123","н123","  H123  ","\tн123\t"])
 test("Final-step mixture "+name,()=>{for(const step of ["FMF","FMR"])assert.ok(matchesStep(step,name));for(const step of ["M1","M2"])assert.ok(!matchesStep(step,name))});
test("Ordinary mixtures",()=>{for(const step of ["M1","M2"])assert.ok(matchesStep(step,"AB123"));assert.ok(!matchesStep("FMF","AB123"));assert.ok(!matchesStep("X","AB123"))});
test("Unselected step, mixture, weight rejected",()=>{for(const [key,v] of [["step",""],["mixtureId",""],["mms",""],["sheet",""]])assert.ok(!recordSchema.safeParse({...input,[key]:v}).success)});
test("Mixture must exist and match step",()=>{const d=recordSchema.parse(input);assert.throws(()=>validateMixture(d,[]));assert.throws(()=>validateMixture(d,[{id,name:"Н123"}]));assert.equal(validateMixture(d,[{id,name:"AB123"}]).id,id)});
test("Catalog duplicate key",()=>assert.equal(mixtureKey("  Ab123  "),mixtureKey("ab123")));
test("Calendar dates",()=>{assert.ok(!dateSchema.safeParse("2026-02-30").success);assert.ok(dateSchema.safeParse("2024-02-29").success)});
const rows:Measurement[]=Array.from({length:48},(_,i)=>({id:String(i).padStart(4,"0"),date:"2026-11-26",sup:String(i).padStart(7,"0"),step:i%2?"M1":"FMF",mixtureId:i%2?id:"00000000-0000-4000-8000-000000000002",mixtureName:i%2?"AB123":"H123",mms:"100",sheet:i%2?"108.1":"95",delta:i%2?"8.1":"-5",status:i%2?"Заблокировать":"Одобрено",comments:i===47?"needle":"",version:1}));
test("Filters run over all pages before pagination",()=>{const filtered=filterRecords(rows,{step:"M1",search:"needle",deltaMin:"8",status:"Заблокировать",sort:"sup",direction:"asc"});assert.deepEqual(filtered.map(r=>r.sup),["0000047"])});
test("Multi-select conditions and exact numeric sorting",()=>{const r=filterRecords(rows,{step:"FMF,M1",mixtureId:id,deltaMin:"8,1",deltaMax:"8.1",sort:"sup",direction:"desc"});assert.equal(r.length,24);assert.equal(r[0].sup,"0000047")});
test("Negative delta range",()=>assert.equal(filterRecords(rows,{deltaMin:"-6",deltaMax:"0"}).length,24));
test("Invalid numeric bounds fail even for an empty journal",()=>{assert.throws(()=>filterRecords([],{mmsMin:"abc"}));assert.throws(()=>filterRecords(rows,{deltaMin:"9",deltaMax:"8"}))});
test("Date and search combine",()=>{assert.equal(filterRecords(rows,{from:"2026-11-27"}).length,0);assert.equal(filterRecords(rows,{search:"ab123 0000047"}).length,1)});

