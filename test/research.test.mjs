import {test} from 'node:test';
import assert from 'node:assert/strict';
import {citationSeed,citationNeighborhood,searchCitationSeeds} from '../src/citation-snowball.mjs';
import {relatedBooks} from '../src/book-network.mjs';
import {classificationKey,leafClassifications} from '../src/taxonomy.mjs';

test('book links use normalized topic and legacy tags and exclude deleted pages, papers and genres',()=>{
 const center={id:'a',kind:'book',title:'A',bookTopics:['ＡＩ'],tags:['歴史'],bookGenres:['科学']};
 const pages=[center,
  {id:'b',kind:'book',title:'B',bookTopics:['ai','歴史']},
  {id:'c',kind:'book',title:'C',tags:['ai']},
  {id:'d',kind:'book',title:'D',bookGenres:['科学']},
  {id:'e',kind:'book',title:'E',deleted:true,bookTopics:['ai']},
  {id:'f',kind:'paper',title:'F',tags:['歴史']},
 ];
 assert.deepEqual(relatedBooks(pages,center).map(({book,tags})=>[book.id,tags]),[['b',['ＡＩ','歴史']],['c',['ＡＩ']]]);
 assert.ok(leafClassifications(center).some(tag=>tag.key===classificationKey('book','bookTopics','ai')));
});

test('citation lookup accepts common paper identifiers and keeps API requests on the public index',async()=>{
 const id='a'.repeat(40),ref='b'.repeat(40),cites='c'.repeat(40);
 assert.equal(citationSeed('https://doi.org/10.1234/test%2Fpart'),'DOI:10.1234/test/part');
 assert.equal(citationSeed('https://arxiv.org/pdf/2310.09876v3.pdf'),'ARXIV:2310.09876');
 assert.equal(citationSeed('https://www.semanticscholar.org/paper/some-title/'+id),id);
 assert.equal(citationSeed('https://unknown.example/paper/'+id),'');
 const seed={paperId:id,title:'Seed',year:2020};
 const fetcher=async(url,options)=>{
  assert.equal(url.origin,'https://api.semanticscholar.org');
  assert.equal(options.credentials,'omit');
  assert.equal(options.referrerPolicy,'no-referrer');
  if(url.pathname.endsWith('/search')){
   assert.equal(url.searchParams.get('query'),'Seed title');
   return Response.json({data:[seed,seed]});
  }
  assert.equal(decodeURIComponent(url.pathname.split('/').at(-1)),'DOI:10.1234/test/part');
  return Response.json({...seed,references:[{paperId:ref,title:'Earlier'},seed],citations:[{paperId:cites,title:'Later'},{title:'Unindexed'}]});
 };
 const signal=new AbortController().signal;
 assert.deepEqual((await searchCitationSeeds(' Seed title ',signal,fetcher)).map(paper=>paper.id),[id]);
 const result=await citationNeighborhood('DOI:10.1234/test/part',signal,fetcher);
 assert.deepEqual(result.references.map(paper=>paper.id),[ref]);
 assert.deepEqual(result.citations.map(paper=>paper.id),[cites]);
 await assert.rejects(citationNeighborhood(id,signal,async()=>new Response(null,{status:429})),/利用上限/);
});
