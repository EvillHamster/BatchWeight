import {useEffect,useRef,useState} from 'react';
import {Calendar,ChevronDown,Search,X} from 'lucide-react';
import {ClearableFilter} from './ClearableFilter';
import {ClearFilterButton} from './ClearFilterButton';
import {DateFilterInput} from './DateFilterInput';
import {MixturePicker} from './MixturePicker';
import {steps,type Mixture} from '../shared/domain';
export const blankFilters={sup:'',step:'',mixtureId:'',status:'',from:'',to:''};
export type Filters=typeof blankFilters;
export function JournalFilters({filters,onChange,catalog}:{filters:Filters;onChange:(next:Filters)=>void;catalog:Mixture[]}){
 const [dateOpen,setDateOpen]=useState(false),root=useRef<HTMLDivElement>(null);
 const change=(key:keyof Filters,value:string)=>onChange({...filters,[key]:value});
 useEffect(()=>{if(!dateOpen)return;const close=(e:PointerEvent)=>{if(!root.current?.contains(e.target as Node))setDateOpen(false)};document.addEventListener('pointerdown',close);return()=>document.removeEventListener('pointerdown',close)},[dateOpen]);
 const active=Object.values(filters).some(Boolean);
 return <div className="filter-bar journal-filter-bar"><label className="search"><Search size={17}/><input placeholder="Поиск по SUP..." aria-label="Поиск по SUP" maxLength={7} value={filters.sup} onChange={e=>change('sup',e.target.value.replace(/[^0-9]/g,'').slice(0,7))}/>{filters.sup&&<ClearFilterButton label="Очистить поиск" onClear={()=>change('sup','')}/>}</label>
 <div className="filter-controls">
 <ClearableFilter className="filter-dates" active={!!(filters.from||filters.to)} label="Очистить даты" onClear={()=>{onChange({...filters,from:'',to:''});setDateOpen(false)}}><div className="date-filter" ref={root} onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();setDateOpen(false)}}}>
 <button className={'filter-button '+(filters.from||filters.to?'selected':'')} aria-expanded={dateOpen} onClick={()=>setDateOpen(v=>!v)}><Calendar size={16}/>{filters.from||filters.to?'Период выбран':'Все даты'}<ChevronDown size={13}/></button>
 {dateOpen&&<div className="date-popover"><label>С даты<DateFilterInput aria-label="С даты" value={filters.from} max={filters.to||undefined} onChange={e=>change('from',e.target.value)}/></label><label>По дату<DateFilterInput aria-label="По дату" value={filters.to} min={filters.from||undefined} onChange={e=>change('to',e.target.value)}/></label><button className="button primary" onClick={()=>setDateOpen(false)}>Применить</button></div>}</div></ClearableFilter>
 <ClearableFilter className="filter-mixture" active={!!filters.mixtureId} label="Очистить смесь" onClear={()=>change('mixtureId','')}><MixturePicker compact multiple catalog={catalog} value={filters.mixtureId} onChange={v=>change('mixtureId',v)} label="Смесь"/></ClearableFilter>
 <ClearableFilter className="filter-step" active={!!filters.step} label="Очистить шаг" onClear={()=>change('step','')}><select aria-label="Шаги" value={filters.step} onChange={e=>change('step',e.target.value)}><option value="">Все шаги</option>{steps.map(step=><option key={step}>{step}</option>)}</select></ClearableFilter>
 <ClearableFilter className="filter-result" active={!!filters.status} label="Очистить результат" onClear={()=>change('status','')}><select aria-label="Результат" value={filters.status} onChange={e=>change('status',e.target.value)}><option value="">Все результаты</option><option>Одобрено</option><option>Заблокировать</option></select></ClearableFilter>
 {active&&<button className="button secondary clear-all" onClick={()=>{onChange({...blankFilters});setDateOpen(false)}}><X size={14}/>Очистить всё</button>}
 </div></div>
}
