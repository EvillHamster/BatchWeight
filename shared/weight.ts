export type Status = "Одобрено" | "Заблокировать";
const scale = 1000000000000n;
export function weight(value:unknown):string {
  if (typeof value !== "string" && typeof value !== "number") throw new Error("Введите неотрицательное число");
  const s=String(value).trim().replace(",",".");
  if (!/^\d{1,14}(?:\.\d{1,12})?$/.test(s)) throw new Error("Неотрицательное число: до 14 цифр и 12 знаков после запятой");
  const [i,f=""]=s.split(".");
  return BigInt(i).toString() + (f.replace(/0+$/,"") ? "."+f.replace(/0+$/,"") : "");
}
export function units(s:string):bigint {
 const [i,f=""] = s.split(".");
 return BigInt(i)*scale+BigInt(f.padEnd(12,"0"));
}
export function decimal(n:bigint):string {
 const sign=n<0n?"-":""; const a=n<0n?-n:n;
 const f=(a%scale).toString().padStart(12,"0").replace(/0+$/,"");
 return sign+(a/scale).toString()+(f?"."+f:"");
}
export function calculate(mms:unknown,sheet:unknown) {
 const d=units(weight(sheet))-units(weight(mms));
 return {delta:decimal(d),status:(d>8n*scale?"Заблокировать":"Одобрено") as Status};
}

