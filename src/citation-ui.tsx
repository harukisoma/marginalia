import {useEffect,useRef,useState} from 'react';
import {citationSeed,searchCitationSeeds,citationNeighborhood} from './citation-snowball.mjs';

type Paper=Awaited<ReturnType<typeof searchCitationSeeds>>[number];
type Neighborhood=Awaited<ReturnType<typeof citationNeighborhood>>;

export function CitationSnowball({title,url}:{title:string;url:string}){
 const [input,setInput]=useState<string|null>(null);
 const query=input??(citationSeed(url)?url:title);
 const [candidates,setCandidates]=useState<Paper[]|null>(null),[trail,setTrail]=useState<Neighborhood[]>([]);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const active=useRef<AbortController|null>(null);
 const cache=useRef(new Map<string,Neighborhood>());
 useEffect(()=>()=>active.current?.abort(),[]);
 const current=trail.at(-1);

 async function run(value:string,fromTrail=false){
  active.current?.abort();
  const controller=new AbortController();
  active.current=controller;
  const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(15000)]);
  setError('');setBusy(true);
  if(!fromTrail){setCandidates(null);setTrail([]);}
  try{
   const id=citationSeed(value);
   if(id){
    const result=cache.current.get(id)||await citationNeighborhood(id,signal);
    if(controller.signal.aborted)return;
    cache.current.set(id,result);cache.current.set(result.id,result);
    setTrail(old=>[...old,result]);setCandidates(null);
   }else{
    const results=await searchCitationSeeds(value,signal);
    if(!controller.signal.aborted)setCandidates(results);
   }
  }catch(problem){
   if(!controller.signal.aborted)setError(signal.aborted?'取得がタイムアウトしました。もう一度お試しください。':problem instanceof TypeError?'Semantic Scholarに接続できませんでした。通信を確認して再試行してください。':(problem as Error).message);
  }finally{if(!controller.signal.aborted)setBusy(false);}
 }

 function renderPapers(papers:Paper[],follow:boolean){
  return <ul>{papers.map(paper=><li key={paper.id}>
   <button onClick={()=>void run(paper.id,follow)} disabled={busy}>{paper.title}{paper.year?'（'+paper.year+'）':''}</button>
   {follow&&<a href={'https://www.semanticscholar.org/paper/'+paper.id} target="_blank" rel="noreferrer" aria-label={paper.title+'をSemantic Scholarで開く'}>↗</a>}
  </li>)}</ul>;
 }

 return <details className="research-panel citation-panel">
  <summary>関連研究（Citation Snowball）</summary>
  <form onSubmit={event=>{event.preventDefault();if(query.trim())void run(query);}}>
   <label>論文名・DOI・arXiv URL<input value={query} onChange={event=>setInput(event.target.value)} maxLength={400}/></label>
   <button className="secondary-button" disabled={busy||!query.trim()}>検索する</button>
  </form>
  <small>検索時に入力した論文名または識別子をSemantic Scholarへ送信します。</small>
  {busy&&<p role="status">引用関係を取得しています…</p>}
  {error&&<p role="alert">{error}</p>}
  {candidates&&(candidates.length?<><h3>起点の論文を選択</h3>{renderPapers(candidates,false)}</>:<p>候補がありません。別の表記やDOIで検索してください。</p>)}
  {current&&<>
   {trail.length>1&&<button disabled={busy} onClick={()=>{setTrail(old=>old.slice(0,-1));setError('');}}>前の論文へ戻る</button>}
   <h3><a href={'https://www.semanticscholar.org/paper/'+current.id} target="_blank" rel="noreferrer">{current.title}</a></h3>
   <div className="citation-columns">
    <section><h4>この論文が引用した研究</h4>{current.references.length?renderPapers(current.references,true):<p>登録された引用文献がありません。</p>}</section>
    <section><h4>この論文を引用した研究</h4>{current.citations.length?renderPapers(current.citations,true):<p>登録された被引用文献がありません。</p>}</section>
   </div>
  </>}
 </details>;
}
