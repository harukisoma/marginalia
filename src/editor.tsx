import React,{useEffect,useLayoutEffect,useState,useRef,useMemo} from 'react';
import {createPortal} from 'react-dom';
import {VoiceInput} from './voice-input';
import {ImageControl,type ImageRequest} from './image-input';
import {VoiceInsertionAnchor} from './voice-placement';
import type {VoiceAuthorize} from './voice-live';
import {EditorContent, useEditor, ReactNodeViewRenderer, NodeViewWrapper, type NodeViewProps} from '@tiptap/react';
import {Node,Extension,generateHTML,mergeAttributes,Editor as CoreEditor, type Editor} from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Collaboration from '@tiptap/extension-collaboration';
import Link from '@tiptap/extension-link';
import Image from '@tiptap/extension-image';
import Highlight from '@tiptap/extension-highlight';
import Underline from '@tiptap/extension-underline';
import TextStyle from '@tiptap/extension-text-style';
import Color from '@tiptap/extension-color';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import Placeholder from '@tiptap/extension-placeholder';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import {common,createLowlight} from 'lowlight';
import {yXmlFragmentToProsemirrorJSON,ySyncPluginKey} from 'y-prosemirror';
import Turndown from 'turndown';
import {gfm} from 'turndown-plugin-gfm';
import DOMPurify from 'dompurify';
import {mathjax} from 'mathjax-full/js/mathjax.js';
import {TeX} from 'mathjax-full/js/input/tex.js';
import {SVG} from 'mathjax-full/js/output/svg.js';
import {liteAdaptor} from 'mathjax-full/js/adaptors/liteAdaptor.js';
import {RegisterHTMLHandler} from 'mathjax-full/js/handlers/html.js';
import {AllPackages} from 'mathjax-full/js/input/tex/AllPackages.js';
import {ArrowUpRight,Code2,Copy,Ellipsis,Check,ChevronUp,ChevronDown} from 'lucide-react';
import {applyExactPatch,planExactPatches} from './patch.mjs';
import {Step} from '@tiptap/pm/transform';
import {markdownHTML,markdownSearchText} from './markdown.mjs';
import {textFromBlocks} from './library.mjs';
import {doc,pages,updatePage} from './data';
import {Plugin,PluginKey} from '@tiptap/pm/state';
import {Decoration,DecorationSet} from '@tiptap/pm/view';
import type {Node as DocumentNode} from '@tiptap/pm/model';
import {ColorPalette} from './palette';
const lowlight=createLowlight(common);
const adaptor=liteAdaptor();RegisterHTMLHandler(adaptor);
const mathDocument=mathjax.document('',{InputJax:new TeX({packages:AllPackages.filter(p=>!['require','autoload'].includes(p)),maxBuffer:50000,maxMacros:1000}),OutputJax:new SVG({fontCache:'none'})});
export function mathSVG(source:string,display=true){try{return DOMPurify.sanitize(adaptor.outerHTML(mathDocument.convert(source,{display})),{ADD_TAGS:['mjx-container']});}catch{return '<span class="math-error">数式を表示できません。元のTeXを確認してください。</span>';}}
export function cleanHTML(source:string){return DOMPurify.sanitize(markdownHTML(source),{ADD_ATTR:['data-math','data-source','data-page-embed','data-type','data-checked','data-footnote-source','data-markdown-extra']});}
export function displayMarkdown(source:string){const container=document.createElement('div');container.innerHTML=cleanHTML(source);container.querySelectorAll('[data-markdown-extra]').forEach(el=>{const raw=el.getAttribute('data-markdown-extra')||'';if(raw.trim().startsWith('<'))el.innerHTML=DOMPurify.sanitize(raw);});container.querySelectorAll('[data-math]').forEach(el=>el.innerHTML=mathSVG(el.getAttribute('data-source')||'',el.getAttribute('data-math')==='block'));container.querySelectorAll('pre code').forEach(code=>{const language=code.className.match(/language-([\w+-]+)/)?.[1],text=code.textContent||'';try{const highlighted=language&&lowlight.registered(language)?lowlight.highlight(language,text):lowlight.highlightAuto(text);const append=(parent:Element,node:any)=>{if(node.type==='text'){parent.append(document.createTextNode(node.value));return;}const span=document.createElement('span');span.className=(node.properties?.className||[]).join(' ');for(const child of node.children||[])append(span,child);parent.append(span);};code.replaceChildren();for(const child of highlighted.children)append(code,child);}catch{code.textContent=text;}});return container.innerHTML;}

function MathView({node,updateAttributes,selected}:NodeViewProps){const[editing,setEditing]=useState(false);const inline=node.type.name==='inlineMath';return <NodeViewWrapper as={inline?'span':'div'} className={'math-node '+(selected?'selected':'')} contentEditable={false}>
 <span role="button" tabIndex={0} title="クリックしてTeXを編集" onClick={()=>setEditing(!editing)} onKeyDown={e=>{if(e.key==='Enter')setEditing(!editing);}} dangerouslySetInnerHTML={{__html:mathSVG(node.attrs.source,!inline)}}/>
 {editing&&<span className="math-edit"><textarea aria-label="TeXソース" value={node.attrs.source} onChange={e=>updateAttributes({source:e.target.value})}/><button onClick={()=>setEditing(false)}>完了</button></span>}
 </NodeViewWrapper>;}
function equation(name:string,inline:boolean){return Node.create({name,group:inline?'inline':'block',inline,atom:true,draggable:!inline,addAttributes(){return{source:{default:'',parseHTML:el=>el.getAttribute('data-source')}};},parseHTML(){return[{tag:`${inline?'span':'div'}[data-math="${inline?'inline':'block'}"]`}]},renderHTML({HTMLAttributes}){return[inline?'span':'div',mergeAttributes({'data-math':inline?'inline':'block','data-source':HTMLAttributes.source}),HTMLAttributes.source];},addNodeView(){return ReactNodeViewRenderer(MathView);}});}
function EmbedView({node}:NodeViewProps){const[,rerender]=useState(0);useEffect(()=>{const fn=()=>rerender(n=>n+1);doc.on('update',fn);return()=>doc.off('update',fn);},[]);const page=pages.get(node.attrs.pageId);let content='';if(page&&!page.deleted){try{content=getPageHTML(page.id,false);}catch{content='';}}
 return <NodeViewWrapper className="page-embed" contentEditable={false}><button className="embed-title" onClick={()=>window.dispatchEvent(new CustomEvent('open-page',{detail:node.attrs.pageId}))}><span>↳ {page&&!page.deleted?page.title:'ページが見つかりません'}</span><ArrowUpRight size={16}/></button>{content&&<div className="embed-preview prose" dangerouslySetInnerHTML={{__html:content}}/>}</NodeViewWrapper>;
}
const PageEmbed=Node.create({name:'pageEmbed',group:'block',atom:true,draggable:true,addAttributes(){return{pageId:{default:'',parseHTML:el=>el.getAttribute('data-page-embed')}};},parseHTML(){return[{tag:'div[data-page-embed]'}]},renderHTML({HTMLAttributes}){return['div',{'data-page-embed':HTMLAttributes.pageId},HTMLAttributes.pageId];},addNodeView(){return ReactNodeViewRenderer(EmbedView);}});
const extraHTML=Node.create({name:'markdownExtra',group:'block',atom:true,draggable:true,addAttributes(){return{source:{default:'',parseHTML:el=>el.getAttribute('data-markdown-extra')}};},parseHTML(){return[{tag:'div[data-markdown-extra]'}]},renderHTML({HTMLAttributes}){return['div',{'data-markdown-extra':HTMLAttributes.source},HTMLAttributes.source];},addNodeView(){return ReactNodeViewRenderer(({node,updateAttributes}:NodeViewProps)=><NodeViewWrapper className="raw-block" contentEditable={false}><small>Markdown拡張</small><textarea aria-label="Markdown拡張の原文" value={node.attrs.source} onChange={e=>updateAttributes({source:e.target.value})}/><div dangerouslySetInnerHTML={{__html:DOMPurify.sanitize(node.attrs.source.trim().startsWith('<')?node.attrs.source:markdownHTML(node.attrs.source.replace(/^\[\^[^\]]+\]:\s*/,'')))}}/></NodeViewWrapper>);}});
const FootnoteReference=Node.create({name:'footnoteReference',priority:1000,inline:true,group:'inline',atom:true,addAttributes(){return{source:{default:'[^note]',parseHTML:el=>el.getAttribute('data-footnote-source')}};},parseHTML(){return[{tag:'span[data-footnote-source]'}];},renderHTML({HTMLAttributes}){return['span',{'data-footnote-source':HTMLAttributes.source,class:'footnote-reference'},HTMLAttributes.source];}});
export function baseExtensions(){return[StarterKit.configure({history:false,codeBlock:false}),Link.configure({openOnClick:false,protocols:['https','http','mailto'],autolink:true}),Image.configure({allowBase64:true}),Highlight.configure({multicolor:true}),Underline,TextStyle,Color,Table.configure({resizable:true}),TableRow,TableCell,TableHeader,TaskList,TaskItem.configure({nested:true}),CodeBlockLowlight.configure({lowlight}),Subscript,Superscript,equation('mathBlock',false),equation('inlineMath',true),PageEmbed,extraHTML,FootnoteReference];}
const td=new Turndown({headingStyle:'atx',codeBlockStyle:'fenced',bulletListMarker:'-'});td.use(gfm);
td.addRule('footnote',{filter:node=>node.hasAttribute('data-footnote-source'),replacement:(_c,node)=>(node as HTMLElement).dataset.footnoteSource||''});
td.addRule('equation',{filter:node=>node.hasAttribute('data-math'),replacement:(_c,node)=>{const el=node as HTMLElement;return el.dataset.math==='inline'?`$${el.dataset.source||''}$`:`\n\n$$\n${el.dataset.source||''}\n$$\n\n`;}});
td.addRule('embed',{filter:node=>node.hasAttribute('data-page-embed'),replacement:(_c,node)=>`\n\n![[${(node as HTMLElement).dataset.pageEmbed}]]\n\n`});
td.addRule('extra',{filter:node=>node.hasAttribute('data-markdown-extra'),replacement:(_c,node)=>`\n\n${(node as HTMLElement).dataset.markdownExtra}\n\n`});
td.addRule('strike',{filter:node=>['S','DEL','STRIKE'].includes(node.nodeName),replacement:content=>`~~${content}~~`});
td.addRule('simpleTable',{filter:node=>node.nodeName==='TABLE'&&Array.from(node.querySelectorAll('td,th')).every(cell=>Number(cell.getAttribute('colspan')||1)===1&&Number(cell.getAttribute('rowspan')||1)===1),replacement:(_content,node)=>{const rows=Array.from((node as HTMLElement).querySelectorAll('tr')).map(row=>Array.from(row.children).map(cell=>td.turndown(cell.innerHTML).trim().replaceAll('|','\\|').replaceAll('\n','<br>')));if(!rows.length)return '';const head=(node as HTMLElement).querySelector('tr th');if(!head)rows.unshift(rows[0].map(()=>''));const divider=rows[0].map(()=> '---');return '\n\n'+[rows[0],divider,...rows.slice(1)].map(row=>'| '+row.join(' | ')+' |').join('\n')+'\n\n';}});
td.addRule('color',{filter:node=>node.nodeName==='SPAN'&&!!(node as HTMLElement).style.color,replacement:(content,node)=>`<span style="color:${(node as HTMLElement).style.color}">${content}</span>`});
td.addRule('mark',{filter:'mark',replacement:(content,node)=>{const color=(node as HTMLElement).style.backgroundColor;return color?`<mark style="background-color:${color}">${content}</mark>`:`==${content}==`;}});
td.addRule('sub',{filter:'sub',replacement:content=>`~${content}~`});td.addRule('sup',{filter:'sup',replacement:content=>`^${content}^`});
td.addRule('underline',{filter:'u',replacement:content=>`<u>${content}</u>`});
td.addRule('tasks',{filter:node=>node.nodeName==='LI'&&node.hasAttribute('data-checked'),replacement:(content,node)=>`\n- [${(node as HTMLElement).dataset.checked==='true'?'x':' '}] ${content.trim()}\n`});
td.addRule('code',{filter:node=>node.nodeName==='PRE',replacement:(_c,node)=>{const code=node.firstChild as HTMLElement;const lang=code?.getAttribute('class')?.match(/language-([\w+-]+)/)?.[1]||'';const text=code?.textContent||node.textContent||'';const fence='`'.repeat(Math.max(3,...(text.match(/`+/g)||[]).map(v=>v.length+1)));return`\n\n${fence}${lang}\n${text.replace(/\n$/,'')}\n${fence}\n\n`;}});
export function htmlToMarkdown(html:string){return td.turndown(html);}
export function getPageHTML(id:string,preview=true,workspace=doc){const fragment=workspace.getXmlFragment('page:'+id);if(!fragment.length)return cleanHTML(workspace.getMap<string>('seeds').get(id)||'');let html=generateHTML(yXmlFragmentToProsemirrorJSON(fragment),baseExtensions());if(!preview){const container=document.createElement('div');container.innerHTML=html;container.querySelectorAll('[data-page-embed]').forEach(el=>el.replaceWith(document.createTextNode('↳ 関連ページ')));container.querySelectorAll('[data-math]').forEach(el=>el.innerHTML=mathSVG(el.getAttribute('data-source')||'',el.getAttribute('data-math')==='block'));html=container.innerHTML;}return DOMPurify.sanitize(html,{ADD_ATTR:['data-math','data-source','data-page-embed','data-type','data-checked','data-markdown-extra']});}
export function getPageMarkdown(id:string){return htmlToMarkdown(getPageHTML(id));}
const searchTextCache=new WeakMap<object,string>(),seedSearchCache=new Map<string,{source:string;text:string}>(),observedSearchRoots=new WeakSet<object>();
export function getPageSearchText(id:string){
 const fragment=doc.getXmlFragment('page:'+id);
 if(!fragment.length){
  const source=doc.getMap<string>('seeds').get(id)||'';
  const cached=seedSearchCache.get(id);if(cached?.source===source)return cached.text;
  const text=markdownSearchText(source);seedSearchCache.set(id,{source,text});return text;
 }
 seedSearchCache.delete(id);
 if(!observedSearchRoots.has(fragment)){fragment.observeDeep(()=>searchTextCache.delete(fragment));observedSearchRoots.add(fragment);}
 const cached=searchTextCache.get(fragment);if(cached!==undefined)return cached;
 const text=textFromBlocks(yXmlFragmentToProsemirrorJSON(fragment));searchTextCache.set(fragment,text);return text;
}
export function locateDocumentPatch(document:DocumentNode,before:string,after:string){
 const full=htmlToMarkdown(generateHTML(document.toJSON(),baseExtensions()));applyExactPatch(full,before,after);const begin=full.indexOf(before),end=begin+before.length;
 let cursor=0,first=-1,last=-1,from=-1,to=-1;
 document.forEach((node,offset)=>{const md=htmlToMarkdown(generateHTML({type:'doc',content:[node.toJSON()]},baseExtensions()));if(!md)return;const start=full.indexOf(md,cursor);if(start<0)return;const finish=start+md.length;cursor=finish;if(finish>begin&&start<end){if(first<0){first=start;from=offset;}last=finish;to=offset+node.nodeSize;}});
 if(first<0||last<end)throw new Error('変更対象のブロックを確認できませんでした。再提案してください。');
 return{from,to,replacement:applyExactPatch(full.slice(first,last),before,after)};
}
export type InlineReview={key:string;before:string;after:string;reason:string};
type ReviewState={items:InlineReview[];decorations:DecorationSet};
export const inlineReviewKey=new PluginKey<ReviewState>('marginalia-inline-review');
export function createReviewExtension(onAction:(key:string,accept:boolean)=>void){return Extension.create({name:'inlineReview',addProseMirrorPlugins(){
 function decorate(document:DocumentNode,items:InlineReview[]){const decorations:Decoration[]=[];items.forEach((item,index)=>{let target:{from:number;to:number;replacement:string}|null=null,error='';try{target=locateDocumentPatch(document,item.before,item.after);}catch(cause){error=(cause as Error).message;}
  if(target)document.forEach((node,offset)=>{if(offset>=target!.from&&offset<target!.to)decorations.push(Decoration.node(offset,offset+node.nodeSize,{class:'ai-original-block','data-ai-original':'変更前'}));});
  const rendered=target?.replacement??item.after;
  decorations.push(Decoration.widget(target?.to??document.content.size,()=>{const panel=window.document.createElement('section');panel.className='inline-review '+(error?'stale-review':'');panel.contentEditable='false';panel.dataset.reviewKey=item.key;panel.setAttribute('aria-label','AI変更案 '+(index+1));const header=window.document.createElement('div');header.className='inline-review-header';const label=window.document.createElement('strong');label.textContent='AI変更案 '+(index+1)+' / '+items.length;header.append(label);const actions=window.document.createElement('div');actions.className='inline-review-actions';for(const [accept,text]of [[false,'却下'],[true,'この変更を採用']] as const){const button=window.document.createElement('button');button.type='button';button.textContent=text;button.className=accept?'primary':'';button.disabled=accept&&!!error;button.onclick=event=>{event.preventDefault();onAction(item.key,accept);};actions.append(button);}header.append(actions);panel.append(header);const reason=window.document.createElement('p');reason.className='inline-review-reason';reason.textContent=error?'元の文章が更新されています。AIに再提案を依頼してください。':item.reason;panel.append(reason);const content=window.document.createElement('div');content.className='prose inline-review-content';content.innerHTML=rendered.trim()?displayMarkdown(rendered):'<p class="review-deletion">この箇所を削除する変更案です。</p>';panel.append(content);return panel;},{key:item.key+':'+rendered+':'+error,side:1,stopEvent:()=>true,ignoreSelection:true}));
 });return DecorationSet.create(document,decorations);}
 return[new Plugin<ReviewState>({key:inlineReviewKey,state:{init:()=>({items:[],decorations:DecorationSet.empty}),apply:(transaction,value,_old,next)=>{const metadata=transaction.getMeta(inlineReviewKey);const items:InlineReview[]=metadata?.items??value.items;return metadata||transaction.docChanged?{items,decorations:decorate(next.doc,items)}:value;}},props:{decorations:state=>inlineReviewKey.getState(state)?.decorations??DecorationSet.empty}})];
 }});}
export function applyPagePatch(id:string,before:string,after:string,live:Editor|null=null){
 const target=pages.get(id);if(!target||target.deleted)throw new Error('対象のページが見つかりません。');
 const temporary=!live;const editor=live||new CoreEditor({element:document.createElement('div'),extensions:[...baseExtensions(),Collaboration.configure({document:doc,fragment:doc.getXmlFragment('page:'+id)})]});
 try{if(!doc.getXmlFragment('page:'+id).length){const seed=doc.getMap<string>('seeds').get(id);if(seed)editor.commands.setContent(cleanHTML(seed));}
  const {from,to,replacement}=locateDocumentPatch(editor.state.doc,before,after);
  if(replacement.trim())editor.commands.insertContentAt({from,to},cleanHTML(replacement));else editor.commands.deleteRange({from,to});updatePage(id,{});
 }finally{if(temporary)editor.destroy();}
}
export function applyPagePatchBatch(edits:{pageId:string;before:string;after:string}[],livePage:string|null=null,live:Editor|null=null){
 const grouped=new Map<string,typeof edits>();for(const edit of edits)grouped.set(edit.pageId,[...(grouped.get(edit.pageId)||[]),edit]);
 const plans:{id:string;initial:object;final:object;steps:object[];empty:boolean}[]=[];
 // Build every transaction in detached editors first. A stale or overlapping
 // proposal anywhere stops the whole batch, including edits on other pages.
 for(const [id,items] of grouped){
  const page=pages.get(id);if(!page||page.deleted)throw new Error('対象のページが見つかりません。');
  const fragment=doc.getXmlFragment('page:'+id),empty=!fragment.length;
  const content=livePage===id&&live?live.getJSON():empty?cleanHTML(doc.getMap<string>('seeds').get(id)||''):yXmlFragmentToProsemirrorJSON(fragment);
  const mirror=new CoreEditor({element:document.createElement('div'),extensions:baseExtensions(),content});
  try{
   const initial=mirror.getJSON(),steps:object[]=[];
   const source=htmlToMarkdown(mirror.getHTML()),ordered=planExactPatches(source,items);
   mirror.on('transaction',({transaction})=>{steps.push(...transaction.steps.map(step=>step.toJSON()));});
   for(const item of ordered){const {from,to,replacement}=locateDocumentPatch(mirror.state.doc,item.before,item.after);if(replacement.trim())mirror.commands.insertContentAt({from,to},cleanHTML(replacement));else mirror.commands.deleteRange({from,to});}
   plans.push({id,initial,final:mirror.getJSON(),steps,empty});
  }finally{mirror.destroy();}
 }
 const temporary:CoreEditor[]=[],transactions:{id:string;editor:Editor;transaction:ReturnType<Editor['state']['tr']['setMeta']>}[]=[];
 try{
  for(const plan of plans){
   const target=livePage===plan.id&&live?live:new CoreEditor({element:document.createElement('div'),extensions:[...baseExtensions(),Collaboration.configure({document:doc,fragment:doc.getXmlFragment('page:'+plan.id)})]});
   if(target!==live)temporary.push(target);
   const tr=target.state.tr;
   if(plan.empty)tr.replaceWith(0,tr.doc.content.size,target.schema.nodeFromJSON(plan.final).content);
   else{if(JSON.stringify(target.getJSON())!==JSON.stringify(plan.initial))throw new Error('本文が更新されました。変更案を再確認してください。');for(const step of plan.steps)tr.step(Step.fromJSON(target.schema,step));}
   if(JSON.stringify(tr.doc.toJSON())!==JSON.stringify(plan.final))throw new Error('変更案を安全に反映できませんでした。個別に確認してください。');
   transactions.push({id:plan.id,editor:target,transaction:tr});
  }
  doc.transact(()=>{for(const item of transactions){item.editor.view.dispatch(item.transaction);updatePage(item.id,{});}});
 }finally{temporary.forEach(editor=>editor.destroy());}
}
export function RichEditor({pageId,onReady,onChange,reviews=[],onReviewAction=()=>{},voiceAuthorize}:{pageId:string;onReady:(editor:Editor|null)=>void;onChange:()=>void;reviews?:InlineReview[];onReviewAction?:(key:string,accept:boolean)=>void;voiceAuthorize?:VoiceAuthorize}){
 const actionRef=useRef(onReviewAction);actionRef.current=onReviewAction;const reviewExtension=useMemo(()=>createReviewExtension((key,accept)=>actionRef.current(key,accept)),[]);
 const imageRequest=useRef<ImageRequest>(()=>{});
 const[menu,setMenu]=useState<'more'|'slash'|'embed'|null>(null);
 const trigger=useRef<HTMLButtonElement>(null),panel=useRef<HTMLDivElement>(null);
 const[position,setPosition]=useState({left:8,top:8,maxHeight:320,width:300});
 useLayoutEffect(()=>{
  if(!menu)return;
  const place=()=>{
   const rect=trigger.current?.getBoundingClientRect();if(!rect)return;
   const viewport=window.visualViewport;
   const left=viewport?.offsetLeft||0,top=viewport?.offsetTop||0;
   const width=Math.min(300,(viewport?.width||innerWidth)-16);
   const end=top+(viewport?.height||innerHeight);
   const above=Math.max(0,rect.top-top-12),below=Math.max(0,end-rect.bottom-12);
   const flip=below<210&&above>below;
   const maxHeight=Math.min(320,Math.max(80,flip?above:below));
   const height=Math.min(panel.current?.scrollHeight||maxHeight,maxHeight);
   setPosition({left:Math.max(left+8,Math.min(rect.left,left+(viewport?.width||innerWidth)-width-8)),
    top:Math.max(top+8,Math.min(flip?rect.top-height-6:rect.bottom+6,end-height-8)),maxHeight,width});
  };
  const closeOutside=(event:PointerEvent)=>{const target=event.target as globalThis.Node;if(!panel.current?.contains(target)&&!trigger.current?.contains(target))setMenu(null);};
  place();
  if(menu!=='slash')panel.current?.querySelector('button')?.focus({preventScroll:true});
  document.addEventListener('scroll',place,true);
  document.addEventListener('pointerdown',closeOutside);
  window.addEventListener('resize',place);
  window.visualViewport?.addEventListener('resize',place);
  window.visualViewport?.addEventListener('scroll',place);
  return()=>{
   document.removeEventListener('scroll',place,true);
   document.removeEventListener('pointerdown',closeOutside);
   window.removeEventListener('resize',place);
   window.visualViewport?.removeEventListener('resize',place);
   window.visualViewport?.removeEventListener('scroll',place);
  };
 },[menu]);
 const editor=useEditor({extensions:[...baseExtensions(),reviewExtension,VoiceInsertionAnchor,Placeholder.configure({placeholder:'ここから書き始める。 / でブロックを追加'}),Collaboration.configure({document:doc,fragment:doc.getXmlFragment('page:'+pageId)})],editorProps:{scrollMargin:{top:120,right:12,bottom:112,left:12},attributes:{class:'prose','aria-label':'ページ本文'},handlePaste:(_view,event)=>{const picture=Array.from(event.clipboardData?.files||[]).find(file=>file.type.startsWith('image/'));if(picture){event.preventDefault();imageRequest.current(picture);return true;}const text=event.clipboardData?.getData('text/plain');const html=event.clipboardData?.getData('text/html');if(text&&((!html&&/\n/.test(text))||/(^#{1,6}\s|\$|```|\[\[|\*\*|^- \[)/m.test(text))){event.preventDefault();editor?.commands.insertContent(cleanHTML(text));return true;}return false;},handleDrop:(view,event,_slice,moved)=>{if(moved)return false;const picture=Array.from(event.dataTransfer?.files||[]).find(file=>file.type.startsWith('image/'));if(!picture)return false;event.preventDefault();imageRequest.current(picture,view.posAtCoords({left:event.clientX,top:event.clientY})?.pos);return true;},handleKeyDown:(_view,event)=>{if(event.key==='/'&&!event.metaKey&&!event.ctrlKey){setMenu('slash');}if(event.key==='Escape'){setMenu(null);}return false;}},onCreate:({editor})=>{if(!doc.getXmlFragment('page:'+pageId).length){const seed=doc.getMap<string>('seeds').get(pageId);if(seed)editor.commands.setContent(cleanHTML(seed));}onReady(editor);},onUpdate:({transaction})=>{if(!transaction.getMeta(ySyncPluginKey)?.isChangeOrigin)updatePage(pageId,{});onChange();}},[pageId]);
 useEffect(()=>()=>onReady(null),[pageId]);
 useEffect(()=>{if(editor&&!editor.isDestroyed)editor.view.dispatch(editor.state.tr.setMeta(inlineReviewKey,{items:reviews}));},[editor,reviews]);
 const run=(action:()=>void)=>{if(menu==='slash'&&editor){const {from}=editor.state.selection;if(editor.state.doc.textBetween(Math.max(0,from-1),from)==='/')editor.commands.deleteRange({from:from-1,to:from});}setMenu(null);action();};
 const items=[['見出し1',()=>editor?.chain().focus().toggleHeading({level:1}).run()],['見出し2',()=>editor?.chain().focus().toggleHeading({level:2}).run()],['見出し3',()=>editor?.chain().focus().toggleHeading({level:3}).run()],['チェックリスト',()=>editor?.chain().focus().toggleTaskList().run()],['引用',()=>editor?.chain().focus().toggleBlockquote().run()],['コード',()=>editor?.chain().focus().toggleCodeBlock().run()],['数式',()=>editor?.chain().focus().insertContent({type:'mathBlock',attrs:{source:'\\sum_{k=0}^{n} \\binom{n}{k} x^k'}}).run()],['段落',()=>editor?.chain().focus().setParagraph().run()],['区切り線',()=>editor?.chain().focus().setHorizontalRule().run()],['画像',()=>imageRequest.current()],['上付き文字',()=>editor?.chain().focus().toggleSuperscript().run()],['下付き文字',()=>editor?.chain().focus().toggleSubscript().run()],['脚注',()=>editor?.chain().focus().insertContent([{type:'footnoteReference',attrs:{source:'[^note]'}},{type:'markdownExtra',attrs:{source:'[^note]: 注釈を書く'}}]).run()],['表',()=>editor?.chain().focus().insertTable({rows:3,cols:3,withHeaderRow:true}).run()],['ページ埋め込み',()=>setMenu('embed')]] as const;
 function moveBlock(direction:-1|1){if(!editor)return;const {$from}=editor.state.selection;if($from.depth<1)return;const start=$from.before(1),index=$from.index(0),node=editor.state.doc.child(index);const otherIndex=index+direction;if(otherIndex<0||otherIndex>=editor.state.doc.childCount)return;const other=editor.state.doc.child(otherIndex);const otherStart=direction===-1?start-other.nodeSize:start+node.nodeSize;const tr=editor.state.tr;if(direction===-1)tr.replaceWith(otherStart,start+node.nodeSize,[node,other]);else tr.replaceWith(start,otherStart+other.nodeSize,[other,node]);editor.view.dispatch(tr);editor.commands.focus();}
 return <><VoiceInput editor={editor} pageId={pageId} authorize={voiceAuthorize}/><div className="toolbar" aria-label="文書の装飾"><button ref={trigger} className="add-block" title="その他の編集操作" aria-haspopup="dialog" aria-expanded={menu!==null} onClick={()=>setMenu(menu?null:'more')}><Ellipsis size={17}/>その他</button>{[1,2,3].map(level=><button key={level} title={'見出し'+level} aria-label={'見出し'+level} className={editor?.isActive('heading',{level})?'active':''} onClick={()=>editor?.chain().focus().toggleHeading({level:level as 1|2|3}).run()}>H{level}</button>)}{editor?.isActive('table')&&<><button title="行を追加" onClick={()=>editor.chain().focus().addRowAfter().run()}>行＋</button><button title="列を追加" onClick={()=>editor.chain().focus().addColumnAfter().run()}>列＋</button><button title="行を削除" onClick={()=>editor.chain().focus().deleteRow().run()}>行−</button><button title="列を削除" onClick={()=>editor.chain().focus().deleteColumn().run()}>列−</button></>}<span className="separator"/>{[['B','太字','bold'],['I','斜体','italic'],['U','下線','underline'],['S','取り消し線','strike']] .map(([text,title,name])=><button key={name} title={title} aria-label={title} className={editor?.isActive(name)?'active':''} onClick={()=>editor?.chain().focus().toggleMark(name).run()}>{text}</button>)}<ColorPalette editor={editor}/><button title="リンク" onClick={()=>{const url=window.prompt('リンク先URL');if(url&&/^https?:\/\//.test(url))editor?.chain().focus().setLink({href:url}).run();}}>↗</button><button title="箇条書き" onClick={()=>editor?.chain().focus().toggleBulletList().run()}>•</button><button title="番号付きリスト" onClick={()=>editor?.chain().focus().toggleOrderedList().run()}>1.</button><button title="コード" onClick={()=>editor?.chain().focus().toggleCodeBlock().run()}><Code2 size={15}/></button><ImageControl editor={editor} pageId={pageId} bind={request=>{imageRequest.current=request;}}/><button title="ブロックを上へ移動" onClick={()=>moveBlock(-1)}><ChevronUp size={16}/></button><button title="ブロックを下へ移動" onClick={()=>moveBlock(1)}><ChevronDown size={16}/></button></div>
 {menu&&createPortal(<div className="block-menu editor-block-popover" ref={panel} style={position} role="dialog" aria-label={menu==='embed'?'埋め込むページを選択':'その他の編集操作'} onKeyDown={event=>{
  if(event.key==='Escape'){event.stopPropagation();setMenu(null);trigger.current?.focus();}
 }}>
  {menu==='embed'?[...pages.values()].filter(p=>p.id!==pageId&&!p.deleted).map(p=><button key={p.id} onClick={()=>{editor?.chain().focus().insertContent({type:'pageEmbed',attrs:{pageId:p.id}}).run();setMenu(null);}}>{p.title}</button>):
   items.filter(([name])=>menu==='slash'||!['見出し1','見出し2','見出し3','コード','画像'].includes(name)).map(([name,action])=><button key={name} onClick={()=>run(action)}>{name}</button>)}
  <button onClick={()=>{setMenu(null);trigger.current?.focus();}}>閉じる</button>
 </div>,document.body)}
 <EditorContent editor={editor}/><div className="editor-hint">/ ブロック追加 <span>⌘ Z 元に戻す</span><button onClick={()=>{if(editor)void navigator.clipboard.writeText(htmlToMarkdown(editor.getHTML()));}}><Copy size={12}/> Markdownをコピー</button></div></>;
}
