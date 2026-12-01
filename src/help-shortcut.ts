import {useEffect} from 'react';
export function bindHelpShortcut(target:Pick<Window,'addEventListener'|'removeEventListener'>,open:()=>void){
 const key=(event:Event)=>{const e=event as KeyboardEvent;if(e.key==='F1'){e.preventDefault();e.stopPropagation();open()}};
 target.addEventListener('keydown',key,{capture:true});return()=>target.removeEventListener('keydown',key,{capture:true});
}
export function useHelpShortcut(open:()=>void){useEffect(()=>bindHelpShortcut(window,open),[open])}
