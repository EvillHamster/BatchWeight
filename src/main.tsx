import {bindHelpShortcut} from "./help-shortcut";
import {can,canOpenPage} from "../shared/permissions";
import {UserGuide} from "./UserGuide";
import {JournalFilters,blankFilters,type Filters} from "./JournalFilters";
import {BulkDeleteModal} from "./BulkDeleteModal";
import {MixtureLibrary} from "./MixtureLibrary";
import React,{useState,useEffect,useRef,type ReactNode} from "react";
import {createRoot} from "react-dom/client";
import {CircleHelp,Activity,CheckCheck,Scale,Database,ClipboardList,UsersRound,LogOut,Plus,Search,Download,Upload,Pencil,Trash2,X,ChevronLeft,ChevronRight,ChevronsUpDown,Settings} from "lucide-react";
import {AuthGate,useAuth} from "./auth";
import {Users} from "./Users";
import {AccountSettings} from "./AccountSettings";
import {MixturePicker} from "./MixturePicker";
import {ClearableFilter} from "./ClearableFilter";
import {DateFilterInput} from "./DateFilterInput";
import {ImportDialog} from "./ImportDialog";
import {api} from "./api";
import {recordSchema,calculate,weight,matchesStep,validateMixture,steps,today,roleNames,type Measurement,type Mixture} from "../shared/domain";
import type {ImportKind} from "../shared/imports";
import {searchMixtures} from "../shared/mixture-search";
import "./styles.css";
import "./access.css";
import "./typography.css";
import "./batchweight.css";

const show=(s:string)=>{const n=Number(s);return new Intl.NumberFormat("ru-RU",{maximumFractionDigits:3}).format(n)};
function Badge({status}:{status:string}){return <span className={"badge "+(status==="Заблокировать"?"NOK":"OK")}>{status}</span>}
import {Modal} from "./Modal";
type Draft={date:string;sup:string;step:string;mixtureId:string;mms:string;sheet:string;comments:string};
function RecordForm({record,catalog,onSaved,onClose,onBusyChange}:{record:Measurement|null;catalog:Mixture[];onSaved:(r:Measurement)=>void;onClose:()=>void;onBusyChange:(busy:boolean)=>void}){
 const [d,setD]=useState<Draft>(record?{date:record.date,sup:record.sup,step:record.step,mixtureId:record.mixtureId,mms:weight(record.mms),sheet:weight(record.sheet),comments:record.comments}:{date:today(),sup:"",step:"",mixtureId:"",mms:"",sheet:"",comments:""});
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[hint,setHint]=useState(""),[touched,setTouched]=useState<Record<string,boolean>>({});
 const parsed=recordSchema.safeParse(d);const fields:Record<string,string>={};
 if(!parsed.success)for(const i of parsed.error.issues)fields[String(i.path[0])]=i.message;
 if(parsed.success)try{validateMixture(parsed.data,catalog,record?.mixtureId)}catch(e){fields.mixtureId=(e as Error).message}
 const valid=parsed.success&&!Object.keys(fields).length;
 let preview:ReturnType<typeof calculate>|null=null;try{preview=calculate(d.mms,d.sheet)}catch{}
 function change(k:keyof Draft,v:string){setD(p=>({...p,[k]:v}));setError("")}
 async function submit(e:React.FormEvent){
 e.preventDefault();setTouched(Object.fromEntries(Object.keys(d).map(k=>[k,true])));if(!valid)return;
 setBusy(true);onBusyChange(true);setError("");try{
 const checked=recordSchema.parse(d);validateMixture(checked,catalog,record?.mixtureId);
 const saved=await api<Measurement>(record?"/records/"+record.id:"/records",{method:record?"PUT":"POST",body:JSON.stringify({...checked,...(record?{version:record.version}:{})})});onSaved(saved)
 }catch(e){setError((e as Error).message)}finally{setBusy(false);onBusyChange(false)}
 }
 const fieldError=(key:string)=>!d[key as keyof Draft]?<small className="field-error">Обязательно к заполнению</small>:fields[key]?<small className="field-error" role="alert">{fields[key]}</small>:null;
 const allowed=catalog.filter(m=>(!m.archived||m.id===record?.mixtureId)&&matchesStep(d.step,m.name));
 return <form className="record-form" onSubmit={submit} noValidate>
 <p className="modal-subtitle">Сравните вес батча. Дельта и результат рассчитываются автоматически.</p>
 <fieldset disabled={busy}><div className="form-grid">
 <label>Дата<input type="date" value={d.date} readOnly/></label>
 <label>SUP *<input inputMode="numeric" autoComplete="off" maxLength={7} pattern="[0-9]{7}" required placeholder="Например, 0123456" value={d.sup} onChange={e=>change("sup",e.target.value.replace(/[^0-9]/g,"").slice(0,7))} onBlur={()=>setTouched(p=>({...p,sup:true}))} aria-invalid={!!fields.sup}/><small>Введите ровно 7 цифр</small>{fieldError("sup")}</label>
 <label>Шаг *<select required value={d.step} onChange={e=>{
 const step=e.target.value;const m=catalog.find(m=>m.id===d.mixtureId);
 const clear=Boolean(m&&!matchesStep(step,m.name));setD(p=>({...p,step,mixtureId:clear?"":p.mixtureId}));setHint(clear?"Выбранная смесь не подходит к новому шагу. Выберите другую.":"")
 }} onBlur={()=>setTouched(p=>({...p,step:true}))}><option value="">Выберите шаг</option>{steps.map(s=><option key={s}>{s}</option>)}</select>{fieldError("step")}</label>
 <div><MixturePicker catalog={allowed} value={d.mixtureId} onChange={id=>{change("mixtureId",id);setHint("")}} required disabled={!d.step} allowAll={false}/>{!d.step&&<small className="field-error">Сначала выберите шаг</small>}{hint&&<small role="status">{hint}</small>}{fieldError("mixtureId")}</div>
 <label>Вес согласно MMS *<input required inputMode="decimal" value={d.mms} onChange={e=>change("mms",e.target.value)} onBlur={()=>setTouched(p=>({...p,mms:true}))}/>{fieldError("mms")}</label>
 <label>Вес согласно сопроводительному листу *<input required inputMode="decimal" value={d.sheet} onChange={e=>change("sheet",e.target.value)} onBlur={()=>setTouched(p=>({...p,sheet:true}))}/>{fieldError("sheet")}</label>
 <label className="span-2">Комментарии<textarea maxLength={10000} value={d.comments} onChange={e=>change("comments",e.target.value)}/></label>
 </div></fieldset>
 {record&&<div className="norm-preview" aria-live="polite"><span>Дельта веса <strong title={preview?.delta}>{preview?show(preview.delta):"—"}</strong></span>{preview?<Badge status={preview.status}/>:<span>Введите оба значения веса</span>}<small>Вес по листу − MMS. Блокировка при дельте строго больше 8.</small></div>}
 {error&&<p className="form-error" role="alert">{error}</p>}
 <div className="modal-buttons"><button type="button" className="button secondary" disabled={busy} onClick={onClose}>Отмена</button><button className="button primary" disabled={!valid||busy}>{busy?"Сохранение…":"Сохранить"}</button></div>
 </form>
}

type Data={records:Measurement[];total:number;ok:number;nok:number};
const initialTab=()=>(({journal:"journal",mixtures:"mixtures",users:"users",profile:"account"} as Record<string,string>)[window.location.pathname.split("/")[1]]??"journal");
function App(){
 const {user,logout}=useAuth();
 const [helpOpen,setHelpOpen]=useState(false);
 const setTab=(next:string)=>{setRawTab(next);window.history.pushState(null,"",next==="journal"?"/":next==="account"?"/profile":"/"+next)};
 useEffect(()=>{const back=()=>setRawTab(initialTab());window.addEventListener("popstate",back);return()=>window.removeEventListener("popstate",back)},[]);
 useEffect(()=>bindHelpShortcut(window,()=>setHelpOpen(true)),[]);
 const [formBusy,setFormBusy]=useState(false);
 const [bulkFilters,setBulkFilters]=useState<Filters|null>(null);
 const [tab,setRawTab]=useState<string>(initialTab),[catalog,setCatalog]=useState<Mixture[]>([]),[data,setData]=useState<Data>({records:[],total:0,ok:0,nok:0}),[filters,setFilters]=useState<Filters>(blankFilters),[query,setQuery]=useState<Filters>(blankFilters),[page,setPage]=useState(1),[sort,setSort]=useState("date"),[direction,setDirection]=useState("desc"),[revision,setRevision]=useState(0),[loading,setLoading]=useState(true),[error,setError]=useState(""),[toast,setToast]=useState("");
 const [editing,setEditing]=useState<Measurement|null|undefined>(),[deleting,setDeleting]=useState<Measurement|null>(null),[adding,setAdding]=useState(false),[name,setName]=useState(""),[mixSearch,setMixSearch]=useState(""),[importKind,setImportKind]=useState<ImportKind|null>(null),[blocked,setBlocked]=useState<Measurement[]>([]),[expanded,setExpanded]=useState(false),[busy,setBusy]=useState(false),[modalError,setModalError]=useState("");
 useEffect(()=>{const t=setTimeout(()=>{setQuery(filters);setPage(1)},250);return()=>clearTimeout(t)},[filters]);
 const params=new URLSearchParams({...query,page:String(page),sort,direction}).toString();
 useEffect(()=>{
 const abort=new AbortController();setLoading(true);setError("");
 Promise.all([api<Data>("/records?"+params,{signal:abort.signal}),api<Mixture[]>(can(user,"mixtures.manage")?"/mixtures":"/mixtures/options",{signal:abort.signal})]).then(([d,m])=>{setData(d);setCatalog(m);if(page>1&&!d.records.length)setPage(p=>p-1)}).catch(e=>{if(e.name!=="AbortError")setError(e.message)}).finally(()=>{if(!abort.signal.aborted)setLoading(false)});
 return()=>abort.abort()
 },[params,revision,user.role]);
 useEffect(()=>{if(!toast)return;const t=setTimeout(()=>setToast(""),5000);return()=>clearTimeout(t)},[toast]);
 function saved(message:string){setRevision(r=>r+1);setToast(message)}
 function filter(k:keyof Filters,v:string){setFilters(f=>({...f,[k]:v}))}
 function changeSort(key:string){setDirection(sort===key&&direction==="asc"?"desc":"asc");setSort(key);setPage(1)}
 async function download(path:string,filename:string){try{
 const r=await fetch("/api/"+path);if(!r.ok)throw new Error((await r.json()).message);const url=URL.createObjectURL(await r.blob());const a=document.createElement("a");a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
 }catch(e){setToast((e as Error).message)}}
 const headings=[["date","Дата"],["sup","SUP"],["step","Шаг"],["mixtureName","Смесь"],["mms","Вес согласно MMS"],["sheet","Вес согласно сопроводительному листу"],["delta","Дельта веса"],["status","Результат"],["comments","Комментарии"]];
 const tabAllowed=canOpenPage(user,tab);
 const title=!tabAllowed?"Доступ запрещён":tab==="journal"?"Журнал записей":tab==="mixtures"?"База смесей":tab==="users"?"Пользователи":"Настройки аккаунта";
 const clearFilter=(k:keyof Filters,label:string,children:ReactNode)=><ClearableFilter active={!!filters[k]} label={label} onClear={()=>filter(k,"")}>{children}</ClearableFilter>;
 return <div className="app-shell">
 <aside className="sidebar"><a className="brand" href="#" onClick={e=>{e.preventDefault();setTab("journal")}}><span className="brand-icon"><Scale size={23}/></span><span>BatchWeight<span className="brand-dot">.</span></span></a>
 <nav>{[["journal","Журнал записей",ClipboardList],["mixtures","База смесей",Database],["users","Пользователи",UsersRound]].filter(([key])=>key==="journal"||key==="mixtures"&&can(user,"mixtures.manage")||key==="users"&&can(user,"users.manage")).map(([key,label,Icon])=>{const I=Icon as typeof Scale;return <button key={key as string} className={tab===key?"active":""} onClick={()=>setTab(key as string)}><I size={19}/>{label as string}</button>})}</nav>
 <div className="sidebar-bottom"><div className="profile"><div className="profile-avatar">{user.name.slice(0,2).toUpperCase()}</div><div><strong>{user.name}</strong><small>{roleNames[user.role]}</small></div></div></div></aside>
 <div className="main-shell"><header className="topbar"><div className="topbar-right"><span className="signed-in">{user.name} · {roleNames[user.role]}</span><button className="button secondary help-trigger" onClick={()=>setHelpOpen(true)}><CircleHelp size={15}/>Помощь · F1</button>{can(user,"profile.edit")&&<button className="logout-button" title="Настройки профиля" aria-label="Настройки профиля" onClick={()=>setTab("account")}><Settings size={18}/></button>}<button className="logout-button" aria-label="Выйти" onClick={()=>void logout().catch(e=>setToast(e.message))}><LogOut size={18}/></button><span className="header-date">{new Date().toLocaleDateString("ru-RU",{day:"numeric",month:"long",year:"numeric"})}</span></div></header>
 <main><div className="page-heading"><div><div className="eyebrow">BATCHWEIGHT / КОНТРОЛЬ ВЕСА</div><h1>{title}</h1><p>{tab==="journal"?"Сравнение веса батчей и контроль перевеса":tab==="mixtures"?"Справочник производственных смесей.":tab==="users"?"Команда и учётные записи":"Данные для входа"}</p></div>{tab==="journal"&&can(user,"record.create")?<button className="button primary" onClick={()=>setEditing(null)}><Plus size={17}/>Новая запись</button>:tab==="mixtures"&&can(user,"mixtures.manage")?<button className="button primary" onClick={()=>{setAdding(true);setName("");setModalError("")}}><Plus size={17}/>Добавить смесь</button>:null}</div>
 {!tabAllowed&&<div className="error-banner" role="alert">Этот раздел недоступен для вашей роли.<button onClick={()=>setTab("journal")}>Открыть журнал</button></div>}
 {error&&<div className="error-banner" role="alert">{error}<button onClick={()=>setRevision(r=>r+1)}>Повторить</button></div>}
 {tab==="journal"&&<>
 <div className="stats-grid summary-cards">
 <div className="stat"><div className="stat-title">Всего записей<ClipboardList size={18}/></div><div className="stat-value">{data.total}</div><div className="stat-description"><i/>{Object.values(query).some(Boolean)?"По выбранным условиям":"За всё время"}</div></div>
 <div className="stat good"><div className="stat-title">Одобрено<CheckCheck size={18}/></div><div className="stat-value">{data.ok}<span>OK</span></div><div className="stat-description"><i/>Все условия соблюдены</div></div>
 <div className="stat bad"><div className="stat-title">Заблокировано<Activity size={18}/></div><div className="stat-value">{data.nok}<span>NOK</span></div><div className="stat-description"><i/>Требуют внимания</div></div>
 </div>
 <section className="table-panel journal-table"><div className="table-panel-heading"><div><h2>Записи измерений <span>{data.total}</span></h2><p>Блокировка требуется при дельте больше 8</p></div><div className="toolbar">{can(user,"journal.import")&&<button className="button secondary" onClick={()=>setImportKind("records")}><Upload size={16}/>Импорт</button>}{can(user,"journal.export")&&<button className="button secondary" onClick={()=>void download("records/export?"+params,"BatchWeight-журнал.xlsx")}><Download size={16}/>Экспорт в Excel</button>}{can(user,"record.delete")&&<button className="button secondary" disabled={loading||!!error||!data.total||JSON.stringify(filters)!==JSON.stringify(query)} onClick={()=>setBulkFilters({...filters})}><Trash2 size={16}/>Удалить по фильтрам</button>}</div></div>
 <JournalFilters filters={filters} onChange={setFilters} catalog={catalog}/>
 <div className="table-scroll" aria-busy={loading}><table><thead><tr>{headings.map(([k,label])=><th key={k} aria-sort={sort===k?(direction==="asc"?"ascending":"descending"):"none"}><button onClick={()=>changeSort(k)}>{label}<ChevronsUpDown size={13}/></button></th>)}{(can(user,"record.edit")||can(user,"record.delete"))&&<th>Действия</th>}</tr></thead><tbody>
 {data.records.map(r=><tr key={r.id}><td className="date-cell">{r.date.split("-").reverse().join(".")}</td><td className="sup-cell">{r.sup}</td><td>{r.step}</td><td>{r.mixtureName}</td><td title={r.mms}>{show(r.mms)}</td><td title={r.sheet}>{show(r.sheet)}</td><td className="fact" title={r.delta}>{show(r.delta)}</td><td><Badge status={r.status}/></td><td className="comment-cell" title={r.comments}>{r.comments||"—"}</td>{(can(user,"record.edit")||can(user,"record.delete"))&&<td><div className="row-actions">{can(user,"record.edit")&&<button aria-label={"Редактировать "+r.sup} onClick={()=>setEditing(r)}><Pencil size={16}/></button>}{can(user,"record.delete")&&<button aria-label={"Удалить "+r.sup} onClick={()=>{setDeleting(r);setModalError("")}}><Trash2 size={16}/></button>}</div></td>}</tr>)}
 </tbody></table></div>{!data.records.length&&<div className="empty-state"><ClipboardList size={30}/><h3>{loading?"Загрузка…":"Записи не найдены"}</h3><p>Добавьте запись или измените условия поиска.</p></div>}
 <div className="table-footer"><span>Всего записей: {data.total}</span><div className="pagination"><span>Страница {page} из {Math.max(1,Math.ceil(data.total/15))}</span><button aria-label="Предыдущая страница" disabled={page<=1||loading} onClick={()=>setPage(p=>p-1)}><ChevronLeft size={16}/></button><span className="page-number" aria-current="page">{page}</span><button aria-label="Следующая страница" disabled={page*15>=data.total||loading} onClick={()=>setPage(p=>p+1)}><ChevronRight size={16}/></button></div></div></section>
 </>}
 {tab==="mixtures"&&can(user,"mixtures.manage")&&<MixtureLibrary catalog={catalog} adding={adding} onCloseAdd={()=>setAdding(false)} onSaved={saved} onImport={()=>setImportKind("mixtures")} onExport={()=>void download("mixtures/export","BatchWeight-смеси.xlsx")}/>}
 {tab==="users"&&can(user,"users.manage")&&<Users revision={revision} onSaved={saved}/>}
 {tab==="account"&&can(user,"profile.edit")&&<AccountSettings/>}
 </main></div>
 {editing!==undefined&&can(user,editing?"record.edit":"record.create")&&<Modal title={editing?"Редактировать запись":"Новая запись"} onClose={()=>{if(!formBusy)setEditing(undefined)}}><RecordForm record={editing} catalog={catalog} onBusyChange={setFormBusy} onClose={()=>setEditing(undefined)} onSaved={r=>{setEditing(undefined);saved("Запись сохранена");if(r.status==="Заблокировать"){setBlocked([r]);setExpanded(true)}}}/></Modal>}
 {deleting&&can(user,"record.delete")&&<Modal title="Удалить запись?" onClose={()=>{if(!busy)setDeleting(null)}}><p className="modal-subtitle">SUP {deleting.sup} · {deleting.mixtureName}. Подтвердите удаление записи.</p>{modalError&&<p className="form-error" role="alert">{modalError}</p>}<div className="modal-buttons"><button className="button secondary" disabled={busy} onClick={()=>setDeleting(null)}>Отмена</button><button className="button danger" disabled={busy} onClick={async()=>{setBusy(true);try{await api("/records/"+deleting.id+"?version="+deleting.version,{method:"DELETE"});setDeleting(null);saved("Запись удалена")}catch(e){setModalError((e as Error).message)}finally{setBusy(false)}}}>Удалить</button></div></Modal>}
 {importKind&&can(user,importKind==="records"?"journal.import":"mixtures.manage")&&<ImportDialog kind={importKind} onClose={()=>setImportKind(null)} onSaved={(count,rows,summary)=>{setImportKind(null);saved(summary??("Импортировано: "+count));if(rows.length){setBlocked(rows);setExpanded(false)}}}/>}
 {bulkFilters&&can(user,"record.delete")&&<BulkDeleteModal filters={bulkFilters} onClose={()=>setBulkFilters(null)} onDeleted={count=>{setBulkFilters(null);setPage(1);saved("Удалено записей: "+count)}}/>}
 {blocked.length>0&&<Modal title="Необходимо заблокировать батч" onClose={()=>setBlocked([])}><p className="modal-subtitle">{blocked.length===1?"У сохранённой записи дельта больше 8.":"Записей с результатом «Заблокировать»: "+blocked.length}</p>{!expanded&&<button className="button secondary" onClick={()=>setExpanded(true)}>Просмотреть список</button>}{expanded&&<div className="table-scroll"><table><thead><tr><th>SUP</th><th>Шаг</th><th>Смесь</th></tr></thead><tbody>{blocked.map(r=><tr key={r.id}><td>{r.sup}</td><td>{r.step}</td><td>{r.mixtureName}</td></tr>)}</tbody></table></div>}<p className="modal-subtitle">Выполните блокировку во внешней системе.</p><div className="modal-buttons"><button className="button primary" onClick={()=>setBlocked([])}>Понятно</button></div></Modal>}
 {helpOpen&&<UserGuide user={user} onClose={()=>setHelpOpen(false)}/>}
 {toast&&<div className="toast" role="status">{toast}<button aria-label="Закрыть уведомление" onClick={()=>setToast("")}><X size={17}/></button></div>}
 </div>
}
createRoot(document.getElementById("root")!).render(<AuthGate><App/></AuthGate>);
