export const normalize=(s:string)=>s.toLowerCase().replace(/ё/g,"е").trim().replace(/\s+/g," ");
function distance(a:string,b:string){let row=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){const next=[i];for(let j=1;j<=b.length;j++)next[j]=Math.min(next[j-1]+1,row[j]+1,row[j-1]+(a[i-1]===b[j-1]?0:1));row=next}return row[b.length]}
export function searchRank(name:string,query:string){
 const n=normalize(name),q=normalize(query);if(!q||n===q)return 0;if(n.startsWith(q))return 1;
 const parts=q.split(" ");if(parts.every(p=>n.includes(p)))return 2;
 // Never offer a different numeric designation as a typo correction.
 const digits=(s:string)=>s.match(/\d+/g)?.join("|")??"";
 if(digits(n)!==digits(q))return Infinity;
 const limit=q.length>=7?2:1;
 return q.length>=3&&distance(n,q)<=limit?3:Infinity;
}
export const matchesMixture=(name:string,query:string)=>Number.isFinite(searchRank(name,query));
export function searchMixtures<T extends {name:string}>(items:T[],query:string){return items.map((m,i)=>({m,i,rank:searchRank(m.name,query)})).filter(x=>Number.isFinite(x.rank)).sort((a,b)=>a.rank-b.rank||a.i-b.i).map(x=>x.m)}

