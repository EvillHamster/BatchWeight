import {useState} from "react";
import {Upload} from "lucide-react";
import {api,ApiError} from "./api";
import {Modal} from "./Modal";
import type {ImportKind,ImportPreview} from "../shared/imports";
import type {Measurement} from "../shared/domain";
export function ImportDialog({kind,onClose,onSaved}:{kind:ImportKind;onClose:()=>void;onSaved:(count:number,blocked:Measurement[],summary?:string)=>void}){
 const [preview,setPreview]=useState<ImportPreview|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false),[filename,setFilename]=useState("");
 async function read(file:File){
 setPreview(null);setFilename(file.name);setError("");
 if(!file.name.toLowerCase().endsWith(".xlsx")){setError("Выберите файл Excel (.xlsx)");return}
 if(file.size>5*1024*1024){setError("Размер файла не должен превышать 5 МБ");return}
 setBusy(true);try{
 const response=await fetch("/api/"+kind+"/import/preview",{method:"POST",headers:{"Content-Type":"application/octet-stream"},body:file});
 const data=await response.json();if(!response.ok)throw new Error(data.message);setPreview(data);
 }catch(e){setError((e as Error).message)}finally{setBusy(false)}
 }
 return <Modal className="import-modal" title={kind==="records"?"Импорт журнала":"Импорт базы смесей"} onClose={()=>{if(!busy)onClose()}}>
 <p className="modal-subtitle">Файл проверяется целиком. При ошибке ни одна строка не сохраняется. Максимум 5000 строк и 5 МБ.</p>
 <label className="import-file">Выберите файл .xlsx<input type="file" accept=".xlsx" disabled={busy} onChange={e=>{const f=e.target.files?.[0];if(f)void read(f);e.target.value=""}}/></label>
 {filename&&<p className="modal-subtitle">{filename}</p>}
 {kind==="records"&&<ol className="form-info import-instructions">
 <li>SUP должен содержать ровно 7 цифр.</li>
 <li>Ведущие нули сохраняйте в текстовом формате Excel.</li>
 <li>Смеси должны существовать в базе смесей.</li>
 <li>Дельта и результат пересчитываются автоматически из весов.</li>
 <li>Для обновления используйте экспорт журнала со столбцом ID. Существующий ID обновляет запись, новый или пустой — добавляет.</li>
 <li>Записи, отсутствующие в файле, остаются без изменений.</li>
 </ol>}
 {busy&&<p role="status">Обработка файла…</p>}
 {error&&<p className="form-error" role="alert">{error}</p>}
 {preview&&<><p className="modal-subtitle">Корректных строк: {preview.count}. {kind==="records"&&"Требуют блокировки: "+preview.blocked+"."}</p>
 {kind==="records"&&preview.items&&<>
 <p className="import-summary">Добавить: <strong>{preview.created}</strong> · Обновить: <strong>{preview.updated}</strong> · Без изменений: <strong>{preview.unchanged}</strong></p>
 {preview.missingIds&&<p className="form-info">В файле есть строки без ID — они будут добавлены как новые. Чтобы обновить существующие записи, используйте файл из «Экспорт в Excel» и сохраните его столбец ID.</p>}
 {([['update','Будут обновлены'],['create','Будут добавлены'],['unchanged','Без изменений']] as const).map(([action,title])=>{const rows=preview.items!.filter(item=>item.action===action);return rows.length?<details className="import-plan" key={action} open={action==='update'}><summary>{title}: {rows.length}</summary><div className="table-scroll import-changes"><table><thead><tr><th>Строка</th><th>ID / SUP</th><th>Изменения</th></tr></thead><tbody>{rows.map(item=><tr key={item.row}><td>{item.row}</td><td><code>{item.id}</code><span>SUP {item.sup}</span></td><td>{item.changes.length?<ul>{item.changes.map(change=><li key={change.field}><strong>{change.field}</strong><span className="import-before">{change.before||'пусто'}</span><span aria-hidden="true"> → </span><span className="import-after">{change.after||'пусто'}</span></li>)}</ul>:'Значения совпадают. Запись не изменится.'}</td></tr>)}</tbody></table></div></details>:null})}
 </>}
 {preview.errors.length>0?<><p className="form-error" role="alert">Импорт отменён. Исправьте ошибки и загрузите файл повторно.</p><div className="table-scroll import-errors"><table><thead><tr><th>Строка</th><th>Причина</th></tr></thead><tbody>{preview.errors.map((e,i)=><tr key={i}><td>{e.row}</td><td>{e.message}</td></tr>)}</tbody></table></div></>:<p className="form-info">{kind==="records"&&preview.updated===0&&preview.created===0?"Изменений нет. Данные в файле уже совпадают с журналом.":"Проверка завершена. Проверьте список изменений и подтвердите импорт."}</p>}</>}
 <div className="modal-buttons"><button className="button secondary" disabled={busy} onClick={onClose}>Отмена</button><button className="button primary" disabled={busy||!preview?.id||!!preview?.errors.length||(kind==="records"&&preview.created===0&&preview.updated===0)} onClick={async()=>{
 if(!preview?.id)return;setBusy(true);setError("");
 try{const r=await api<{count:number;blocked:Measurement[];created:number;updated:number;unchanged:number}>("/"+kind+"/import/confirm",{method:"POST",body:JSON.stringify({id:preview.id})});onSaved(r.count,r.blocked,kind==="records"?"Добавлено: "+r.created+". Обновлено: "+r.updated+". Без изменений: "+r.unchanged:undefined)}catch(e){setError((e as Error).message);if(e instanceof ApiError&&[400,409].includes(e.status))setPreview(null)}finally{setBusy(false)}
 }}><Upload size={16}/>Импортировать</button></div></Modal>
}
