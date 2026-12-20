const graph='https://api.semanticscholar.org/graph/v1/';
const fields='title,year';
const neighborhoodFields=[fields,'references.title','references.year','citations.title','citations.year'].join(',');

export function citationSeed(value){
 const input=value.trim();
 if(/^10\.\d{4,9}\/\S+$/i.test(input))return 'DOI:'+input;
 if(/^(?:DOI:10\.\d{4,9}\/\S+|ARXIV:[\w./-]+)$/i.test(input))return input;
 try{
  const url=new URL(input);
  if(!['https:','http:'].includes(url.protocol))return '';
  if(['doi.org','dx.doi.org'].includes(url.hostname))return citationSeed(decodeURIComponent(url.pathname.slice(1)));
  if(['arxiv.org','www.arxiv.org'].includes(url.hostname)){
   const id=url.pathname.match(/^\/(?:abs|pdf)\/([\w./-]+)$/)?.[1];
   if(id)return 'ARXIV:'+id.replace(/\.pdf$|v\d+$/g,'').replace(/v\d+$/,'');
  }
  if(['semanticscholar.org','www.semanticscholar.org'].includes(url.hostname)){
   return url.pathname.match(/^\/paper\/(?:[^/]+\/)?([a-f0-9]{40})\/?$/i)?.[1]||'';
  }
 }catch{}
 return /^[a-f0-9]{40}$/i.test(input)?input:'';
}

async function request(path,params,signal,fetcher){
 const url=new URL(path,graph);
 url.search=new URLSearchParams(params).toString();
 const response=await fetcher(url,{signal,credentials:'omit',referrerPolicy:'no-referrer'});
 if(response.status===404)return null;
 if(response.status===429)throw new Error('Semantic Scholarの利用上限に達しました。少し待ってから再試行してください。');
 if(!response.ok)throw new Error('Semantic Scholarから取得できませんでした。');
 return response.json();
}

function papers(results,exclude=''){
 const unique=new Map();
 for(const item of Array.isArray(results)?results:[]){
  if(typeof item?.title==='string'&&item.title.trim()&&/^[a-f0-9]{40}$/i.test(item.paperId||'')&&item.paperId!==exclude){
   unique.set(item.paperId,{id:item.paperId,title:item.title,year:Number.isInteger(item.year)?item.year:null});
  }
 }
 return [...unique.values()];
}

export async function searchCitationSeeds(query,signal,fetcher=fetch){
 const data=await request('paper/search',{query:query.trim(),limit:'8',fields},signal,fetcher);
 return papers(data?.data);
}

export async function citationNeighborhood(id,signal,fetcher=fetch){
 const data=await request('paper/'+encodeURIComponent(id),{fields:neighborhoodFields},signal,fetcher);
 const paper=papers([data])[0];
 if(!paper)throw new Error('該当する論文が見つかりませんでした。タイトルで検索できます。');
 return {...paper,references:papers(data.references,paper.id),citations:papers(data.citations,paper.id)};
}
