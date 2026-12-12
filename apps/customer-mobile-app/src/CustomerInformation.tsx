import {useEffect,useId,useRef,useState,type ReactNode} from 'react';
import {CustomerLanguageSwitcher,useCustomerLanguage} from './customer-language';
import {customerInformationCopy,CUSTOMER_SUPPORT,INFORMATION_UPDATED,type InformationDocument} from './customer-information-copy';
import './customer-information.css';
const ids:InformationDocument[]=['about','terms','privacy','support','faq','safety'];
export function publicInformationDocument(search:string):InformationDocument|null{const value=new URLSearchParams(search).get('information');return ids.includes(value as InformationDocument)?value as InformationDocument:null;}
function Body({documentId,titleId}:{documentId:InformationDocument;titleId?:string}){
 const {language}=useCustomerLanguage();const c=customerInformationCopy[language],doc=c.documents[documentId];
 return <>{documentId==='about'&&<img className="customer-information-icon" src={`${import.meta.env.BASE_URL??'./'}icons/hallo-shipper-192.png`} alt="HALLO Shipper" width="72" height="72"/>}<p className="customer-information-brand">HALLO SMART LOGISTICS</p><h1 id={titleId}>{doc.title}</h1><p className="customer-information-date">{c.updated}: <time dateTime={INFORMATION_UPDATED}>{INFORMATION_UPDATED}</time></p><p className="customer-information-intro">{doc.intro}</p>{doc.sections.map(([title,body])=><section key={title}><h2>{title}</h2><p>{body}</p></section>)}<section className="customer-information-contact"><h2>{c.contact}</h2><a href={`mailto:${CUSTOMER_SUPPORT.email}`}>{CUSTOMER_SUPPORT.email}</a>{CUSTOMER_SUPPORT.phones.map(phone=><a key={phone} href={`tel:${phone}`}>{phone}</a>)}</section></>;
}
export function CustomerInformationLink({documentId,children,className}:{documentId:InformationDocument;children?:ReactNode;className?:string}){
 const {language}=useCustomerLanguage();const c=customerInformationCopy[language];const [open,setOpen]=useState(false);const dialog=useRef<HTMLDialogElement>(null);const titleId=useId();
 useEffect(()=>{const target=dialog.current;if(!open||!target)return;target.showModal();return()=>{if(target.open)target.close();};},[open]);
 return <><button type="button" className={className??'customer-information-link'} aria-haspopup="dialog" aria-controls={titleId+"-dialog"} onClick={()=>setOpen(true)}>{children??c.documents[documentId].title}</button><dialog ref={dialog} id={titleId+"-dialog"} className="customer-information-dialog" aria-labelledby={titleId} onClose={()=>setOpen(false)} onCancel={()=>setOpen(false)}><div className="customer-information-toolbar"><button type="button" onClick={()=>{dialog.current?.close();setOpen(false);}}>{c.close}</button><CustomerLanguageSwitcher compact/></div><article className="customer-information-body"><Body documentId={documentId} titleId={titleId}/></article></dialog></>;
}
export function CustomerInformationLinks(){return <div className="customer-information-links"><CustomerInformationLink documentId="terms"/><CustomerInformationLink documentId="privacy"/><CustomerInformationLink documentId="about"/></div>;}
export function CustomerInformationPage({documentId}:{documentId:InformationDocument}){
 const {language}=useCustomerLanguage();const c=customerInformationCopy[language];const back=new URL(window.location.href);back.searchParams.delete('information');
 return <main className="customer-information-page"><div className="customer-information-toolbar"><a href={back.pathname+back.search+back.hash}>{c.back}</a><CustomerLanguageSwitcher compact/></div><article className="customer-information-body"><Body documentId={documentId}/></article><nav className="customer-information-links" aria-label={c.contact}>{ids.filter(id=>id!==documentId).map(id=><a key={id} href={`?information=${id}`}>{c.documents[id].title}</a>)}</nav></main>;
}
