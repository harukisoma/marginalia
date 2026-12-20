import {useState} from 'react';
import type {Page} from './data';
import {relatedBooks} from './book-network.mjs';

export function BookNetwork({books,book,onOpen}:{books:Page[];book?:Page;onOpen:(id:string)=>void}){
 const [selection,setSelection]=useState('');
 const catalog=books.filter(item=>item.kind==='book'&&!item.deleted);
 const center=book||catalog.find(item=>item.id===selection)||catalog[0];
 if(!center)return null;
 const matches=relatedBooks(catalog,center) as {book:Page;tags:string[]}[];
 return <details className="research-panel">
  <summary>本の関連図{book&&'（'+matches.length+'件）'}</summary>
  {!book&&<label>中心に表示する本 <select value={center.id} onChange={event=>setSelection(event.target.value)}>
   {catalog.map(item=><option key={item.id} value={item.id}>{item.title||'無題の本'}</option>)}
  </select></label>}
  {matches.length?<div className="book-network" role="group" aria-label={center.title+'の関連図'}>
   <strong className="book-node">{center.title||'無題の本'}</strong>
   <ul>{matches.map(match=><li key={match.book.id}>
    <button className="book-node" onClick={()=>onOpen(match.book.id)}>{match.book.title||'無題の本'}</button>
    <small>{match.tags.join('、')}</small>
   </li>)}</ul>
  </div>:<p>共通の「関連タグ」がある本をここに表示します。</p>}
 </details>;
}
