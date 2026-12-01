import {Modal} from './Modal';
import {helpSections} from '../shared/help';
import {roleNames,type User} from '../shared/domain';
export function UserGuide({user,onClose}:{user:User;onClose:()=>void}){return <Modal className="help-modal" title={'Справка — '+roleNames[user.role]} onClose={onClose}><div className="user-guide">{helpSections(user).map(section=><section key={section.title}><h3>{section.title}</h3><ol>{section.steps.map((text,i)=><li key={i}>{text}</li>)}</ol></section>)}</div><div className="modal-buttons"><button className="button primary" onClick={onClose}>Закрыть справку</button></div></Modal>}
