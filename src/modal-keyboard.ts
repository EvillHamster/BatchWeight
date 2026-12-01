export function modalKeydown(e:KeyboardEvent,root:HTMLElement|null,onClose:()=>void){
 if(!root)return;
 const doc=root.ownerDocument;
 if(Array.from(doc.querySelectorAll('[role="dialog"][aria-modal="true"]')).at(-1)!==root)return;
 if(e.key==='Escape'&&!e.defaultPrevented){e.preventDefault();onClose();return}
 if(e.key==='Tab'){
  const nodes=Array.from(root.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]'));
  const first=nodes[0],last=nodes.at(-1);
  if(e.shiftKey&&doc.activeElement===first){e.preventDefault();last?.focus()}else if(!e.shiftKey&&doc.activeElement===last){e.preventDefault();first?.focus()}
 }
}
