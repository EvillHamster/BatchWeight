import test from "node:test";
import assert from "node:assert/strict";
import {workbook} from "../server/excel.js";
import {parseWorkbook} from "../server/imports.js";
import type {Measurement} from "../shared/domain.js";
const mixture={id:"00000000-0000-4000-8000-000000000001",name:"AB123"};
const record:Measurement={id:"00000000-0000-4000-8000-000000000002",date:"2026-11-26",sup:"0011223",step:"M1",mixtureId:mixture.id,mixtureName:mixture.name,mms:"100",sheet:"108.000000000001",delta:"999",status:"Одобрено",comments:"пример",version:1};
test("Export/import preserves SUP and recalculates blocked status",async()=>{
 const book=workbook("records",[record]);assert.equal(book.worksheets[0].getCell("B2").type,3);assert.equal(book.worksheets[0].getCell("B2").numFmt,"@");
 const parsed=await parseWorkbook(Buffer.from(await book.xlsx.writeBuffer()),"records",[mixture]);
 assert.deepEqual(parsed.errors,[]);assert.equal(parsed.blocked,1);assert.equal((parsed.data[0] as any).sup,"0011223");assert.equal((parsed.data[0] as any).sheet,"108.000000000001");
});
test("Ambiguous short numeric SUP rejected without padding",async()=>{
 const book=workbook("records",[record]);book.worksheets[0].getCell("B2").value=11223;book.worksheets[0].getCell("B2").numFmt="0000000";
 const parsed=await parseWorkbook(Buffer.from(await book.xlsx.writeBuffer()),"records",[mixture]);assert.equal(parsed.errors[0].row,2);assert.match(parsed.errors[0].message,/7/);
});
test("All rows checked with row numbers",async()=>{
 const book=workbook("records",[record,{...record,sup:"123"}, {...record,step:"FMF"}, {...record,mms:"-1"}]);
 const parsed=await parseWorkbook(Buffer.from(await book.xlsx.writeBuffer()),"records",[mixture]);assert.deepEqual(parsed.errors.map(e=>e.row),[3,4,5]);assert.equal(parsed.data.length,1);
});
test("Unknown catalog mixture rejected",async()=>{const book=workbook("records",[record]);const r=await parseWorkbook(Buffer.from(await book.xlsx.writeBuffer()),"records",[]);assert.equal(r.errors.length,1)});
test("Duplicate catalog names normalized",async()=>{const book=workbook("mixtures",[{id:"1",name:"NEW"},{id:"2",name:" new "}]);const r=await parseWorkbook(Buffer.from(await book.xlsx.writeBuffer()),"mixtures",[]);assert.equal(r.errors[0].row,3)});
test("Mixture imports cannot duplicate database",async()=>{const book=workbook("mixtures",[{id:"1",name:" ab123 "}]);const r=await parseWorkbook(Buffer.from(await book.xlsx.writeBuffer()),"mixtures",[mixture]);assert.equal(r.errors[0].row,2)});
test("Formulas in SUP rejected",async()=>{const book=workbook("records",[record]);book.worksheets[0].getCell("B2").value={formula:'"0011223"',result:"0011223"};const r=await parseWorkbook(Buffer.from(await book.xlsx.writeBuffer()),"records",[mixture]);assert.equal(r.errors[0].row,2)});
test("Blank templates have expected headers",()=>{assert.equal(workbook("records").worksheets[0].getCell("F1").value,"Вес согласно сопроводительному листу");assert.equal(workbook("mixtures").worksheets[0].getCell("A1").value,"Обозначение")});

