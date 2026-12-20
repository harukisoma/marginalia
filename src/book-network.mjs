import {normalize} from './library.mjs';

function bookTags(book){
 const tags=new Map();
 for(const name of [...book.bookTopics||[],...book.tags||[]]){
  if(typeof name==='string'&&normalize(name))tags.set(normalize(name),name);
 }
 return tags;
}

export function relatedBooks(books,book){
 if(!book||book.kind!=='book'||book.deleted)return [];
 const topics=bookTags(book);
 return books.filter(other=>other.kind==='book'&&!other.deleted&&other.id!==book.id)
  .map(other=>({book:other,tags:[...bookTags(other).keys()].filter(key=>topics.has(key)).map(key=>topics.get(key))}))
  .filter(match=>match.tags.length)
  .sort((a,b)=>b.tags.length-a.tags.length||a.book.title.localeCompare(b.book.title,'ja'));
}
