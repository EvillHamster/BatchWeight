export const steps = ["M1","M2","FMF","FMR"] as const;
export type Step = typeof steps[number];
export const mixtureKey=(s:string)=>s.trim().toLowerCase();
export function isFinal(name:string){return /^[hн]/i.test(name.trim())}
export function matchesStep(step:string,name:string){return steps.includes(step as Step)&&(["FMF","FMR"].includes(step)===isFinal(name))}

