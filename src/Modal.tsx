import {modalKeydown} from "./modal-keyboard";
import {useEffect,useRef,type ReactNode} from "react";
import {X} from "lucide-react";
export function Modal({title,children,onClose,className=""}:{title:string;children:ReactNode;onClose:()=>void;className?:string}){
 const root=useRef<HTMLElement>(null),close=useRef(onClose);close.current=onClose;
 useEffect(()=>{
 const before=document.activeElement as HTMLElement|null;const old=document.body.style.overflow;document.body.style.overflow="hidden";
 const nodes=()=>Array.from(root.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]')??[]);
 nodes()[0]?.focus();
 const key=(e:KeyboardEvent)=>modalKeydown(e,root.current,close.current);document.addEventListener("keydown",key);return()=>{document.removeEventListener("keydown",key);document.body.style.overflow=old;before?.focus()}
 },[]);
 return <div className="modal-backdrop"><section className={"modal"+(className?" "+className:"")} ref={root} role="dialog" aria-modal="true" aria-label={title}><button type="button" className="modal-close" onClick={onClose} aria-label="Закрыть"><X size={20}/></button><h2>{title}</h2>{children}</section></div>
}
