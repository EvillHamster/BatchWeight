import {useEffect,useState} from 'react';
import {api,ApiError} from './api';
import {Modal} from './Modal';
import type {Filters} from './JournalFilters';
type Preview={token:string;count:number;all:boolean;confirmation:string};
export function BulkDeleteModal({filters,onClose,onDeleted}:{filters:Filters;onClose:()=>void;onDeleted:(count:number)=>void}){
 const [preview,setPreview]=useState<Preview|null>(null),[confirmation,setConfirmation]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function refresh(){setBusy(true);setPreview(null);setConfirmation('');setError('');try{setPreview(await api<Preview>('/records/delete/preview',{method:'POST',body:JSON.stringify(filters)}))}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 useEffect(()=>{void refresh()},[]);
 async function remove(){if(!preview||!preview.count||confirmation!==preview.confirmation)return;setBusy(true);setError('');try{const result=await api<{count:number}>('/records/delete/confirm',{method:'POST',body:JSON.stringify({token:preview.token,confirmation})});onDeleted(result.count)}catch(e){setError((e as Error).message);if(e instanceof ApiError&&e.status===409){setPreview(null);setConfirmation('')}}finally{setBusy(false)}}
 return <Modal title={Object.values(filters).some(Boolean)?'Удалить по фильтрам':'Удалить все записи'} onClose={()=>{if(!busy)onClose()}}><p className="modal-subtitle">Операция охватывает все страницы журнала.</p>
 {preview&&<><div className="delete-warning">{preview.all?'Будут удалены все записи журнала':'Будут удалены записи по выбранным фильтрам'}</div><p className="delete-count">Будет удалено записей: <strong>{preview.count}</strong></p><label className="delete-confirm">Для подтверждения введите {preview.confirmation}<input autoComplete="off" value={confirmation} placeholder={preview.confirmation} disabled={busy} onChange={e=>setConfirmation(e.target.value)}/></label></>}
 {busy&&<p role="status">Обработка…</p>}{error&&<p className="form-error" role="alert">{error}</p>}
 <div className="modal-buttons"><button className="button secondary" disabled={busy} onClick={onClose}>Отмена</button><button className="button secondary" disabled={busy} onClick={()=>void refresh()}>Обновить предварительный просмотр</button><button className="button danger" disabled={busy||!preview?.count||confirmation!==preview.confirmation} onClick={()=>void remove()}>Удалить</button></div></Modal>
}
