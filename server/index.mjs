import express from 'express';
import {randomBytes,randomUUID} from 'node:crypto';
import {readFile,mkdir,writeFile,rename} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createRemoteJWKSet,jwtVerify} from 'jose';
import {chatGPTFailure,terminalRefreshCodes} from './connection-errors.mjs';
import {withAbort} from '../src/ai-request.mjs';
import {createInference} from './inference.mjs';
import {AIRelay} from './relay.mjs';
import {createAttempt,callbackClient,parseAIResult,readResponseStream,resource,allowedRequestOrigin,setupReturn} from './protocol.mjs';
const port=Number(process.env.COMPANION_PORT||4318),root=resolve('.'),runtime=join(root,'.runtime');
await mkdir(runtime,{recursive:true,mode:0o700});
async function read(name){try{return JSON.parse(await readFile(join(runtime,name),'utf8'));}catch(error){if(error.code==='ENOENT')return null;throw error;}}
const saveQueues=new Map();
async function save(name,data){const previous=saveQueues.get(name)||Promise.resolve();const serialized=JSON.stringify(data);const task=previous.catch(()=>{}).then(async()=>{const temp=join(runtime,name+'.tmp');await writeFile(temp,serialized,{mode:0o600});await rename(temp,join(runtime,name));});saveQueues.set(name,task);await task;}
let host=await read('host.json');if(!host){host={id:'urn:uuid:'+randomUUID(),pairing:randomBytes(32).toString('base64url')};await save('host.json',host);}
let profile=await read('chatgpt.json'),registration=await read('registration.json'),attempt,refreshPromise;
const setupOrigins=new Set([`http://127.0.0.1:${port}`,'http://127.0.0.1:5173','http://127.0.0.1:4173','https://harukisoma.github.io']);
const app=express();app.disable('x-powered-by');app.use(express.json({limit:'6mb'}));app.use(express.urlencoded({extended:false,limit:'64kb'}));
const origins=new Set([`http://127.0.0.1:${port}`,'http://127.0.0.1:5173','http://127.0.0.1:4173',`http://localhost:${port}`,'http://localhost:5173','http://localhost:4173','https://harukisoma.github.io']);
app.use((req,res,next)=>{if(!['127.0.0.1','localhost'].includes(req.hostname))return res.status(403).json({error:'Invalid host'});const origin=req.get('origin');if(!allowedRequestOrigin(origin,origins,{method:req.method,path:req.path,pairing:req.body?.pairing},host.pairing))return res.status(403).json({error:'Invalid origin'});if(origin&&origins.has(origin)){res.set('Access-Control-Allow-Origin',origin);res.set('Vary','Origin');res.set('Access-Control-Allow-Headers','Content-Type, Authorization');res.set('Access-Control-Allow-Methods','GET,POST,OPTIONS');res.set('Access-Control-Allow-Private-Network','true');}res.set('Cache-Control','no-store');res.set('X-Content-Type-Options','nosniff');if(req.method==='OPTIONS')return res.sendStatus(204);next();});
app.get('/auth/callback',async(req,res)=>{try{const pending=attempt;const clientId=callbackClient(pending,req.query);attempt=null;registration={client_id:clientId};await save('registration.json',registration);const tokenResponse=await fetch('https://auth.openai.com/api/accounts/oauth/token',{method:'POST',signal:AbortSignal.timeout(20000),body:new URLSearchParams({grant_type:'authorization_code',client_id:clientId,code:String(req.query.code),code_verifier:pending.verifier,redirect_uri:pending.redirect,resource})});if(!tokenResponse.ok)throw new Error('ChatGPTの認証を完了できませんでした。接続画面から新しくログインを開始してください。');const tokens=await tokenResponse.json();const {payload}=await jwtVerify(tokens.id_token,createRemoteJWKSet(new URL('https://auth.openai.com/.well-known/jwks.json')),{issuer:'https://auth.openai.com',audience:clientId});if(payload.nonce!==pending.nonce||!payload.sub||(pending.subject&&pending.subject!==payload.sub))throw new Error('認証情報が一致しません。');if(!tokens.access_token)throw new Error('AIへのアクセスが許可されませんでした。');const scopes=String(tokens.scope||'').split(' ');profile={...tokens,client_id:clientId,subject:payload.sub,email:payload.email,scopes,expires_at:Date.now()+tokens.expires_in*1000};await save('chatgpt.json',profile);if(pending.setup)return res.redirect(303,'/auth/setup?'+new URLSearchParams({...pending.setup,authorized:'1'}));res.type('html').send('<meta name="viewport" content="width=device-width"><script>history.replaceState(null,"","/auth/complete")</script><h1>ChatGPTに接続しました</h1><p>この画面を閉じてmemoに戻ってください。</p>');}catch(error){res.status(400).type('text').send(error.message);}});
app.get('/auth/setup',async(req,res)=>{try{setupReturn(req.query,setupOrigins);const html=await readFile(join(root,'server/setup.html'),'utf8');res.set('Referrer-Policy','no-referrer');res.type('html').send(html.replace('<head>',`<head><meta name="companion-token" content="${host.pairing}">`));}catch{res.status(400).type('text').send('Marginaliaから接続画面を開き直してください。');}});
app.get('/auth/setup.js',(_req,res)=>res.sendFile(join(root,'server/setup.js')));
app.get('/bootstrap',(req,res)=>{if(req.get('sec-fetch-site')!=='same-origin')return res.status(403).json({error:'Local app only'});res.json({token:host.pairing});});
app.use('/api',(req,res,next)=>{if(req.get('authorization')!=='Bearer '+host.pairing)return res.status(401).json({error:'AI補助サーバーの接続コードを設定してください。'});next();});
app.get('/api/status',(_req,res)=>res.json({connected:!!profile?.access_token,email:profile?.email||null,planEnabled:!!profile?.scopes?.includes('chatgpt.tokens.use.direct'),relayConnected:!!relay.client}));
app.post('/api/sign-in',(req,res)=>{try{attempt=createAttempt(host.id,port,req.body.newAccount?null:(profile||registration),{consent:req.body.consent===true,setup:setupReturn(req.body.setup,setupOrigins)});res.json({url:attempt.url});}catch{res.status(400).json({error:'Marginaliaから接続画面を開き直してください。'});}});
async function accessToken(){if(!profile?.access_token||!profile.scopes.includes('chatgpt.tokens.use.direct'))throw new Error('Continue with ChatGPTから契約の利用を許可してください。');if(profile.expires_at<Date.now()+60000){if(!refreshPromise){const refreshDeadline=AbortSignal.timeout(20000);refreshPromise=withAbort(async()=>{const response=await fetch('https://auth.openai.com/api/accounts/oauth/token',{method:'POST',signal:refreshDeadline,body:new URLSearchParams({grant_type:'refresh_token',client_id:profile.client_id,refresh_token:profile.refresh_token,resource})});if(!response.ok){const failure=await response.json().catch(()=>({}));const code=failure.error?.code||failure.error;if(terminalRefreshCodes.has(code)){const {client_id,subject,email}=profile;profile={client_id,subject,email};await save('chatgpt.json',profile);}throw new Error(chatGPTFailure(response.status,code));}const tokens=await response.json();refreshDeadline.throwIfAborted();profile={...profile,...tokens,scopes:tokens.scope?tokens.scope.split(' '):profile.scopes,expires_at:Date.now()+tokens.expires_in*1000};await save('chatgpt.json',profile);},refreshDeadline).catch(error=>{if(error.name==='TimeoutError')throw new Error('ChatGPTの認証更新が遅れています。しばらくして再送信してください。認証情報は保持しています。');throw error;}).finally(()=>{refreshPromise=null;});}await refreshPromise;}return profile.access_token;}
const route=fn=>async(req,res)=>{try{await fn(req,res);}catch(error){if(!res.headersSent)res.status(400).json({error:error.message});}};
async function listModels(){return withAbort(async()=>{const token=await accessToken();const response=await fetch('https://api.openai.com/v1/models',{signal:AbortSignal.timeout(8000),headers:{Authorization:'Bearer '+token}});if(!response.ok){const failure=await response.json().catch(()=>({}));throw new Error(chatGPTFailure(response.status,failure.error?.code));}const data=await response.json();const models=(data.models||[]).filter(m=>m.visibility==='list').map(m=>({id:m.slug,name:m.display_name}));if(!models.length)throw new Error('このChatGPTアカウントで利用できるモデルがありません。契約枠の利用条件を確認してください。');return models;},AbortSignal.timeout(30000));}
app.get('/api/models',route(async(_req,res)=>res.json({models:await listModels()})));
app.post('/api/sign-out',route(async(_req,res)=>{let revoked=!profile?.refresh_token;if(profile?.refresh_token){try{const response=await fetch('https://auth.openai.com/api/accounts/oauth/revoke',{method:'POST',body:new URLSearchParams({token:profile.refresh_token,token_type_hint:'refresh_token',client_id:profile.client_id})});revoked=response.ok;}catch{revoked=false;}}if(profile){const {client_id,subject,email}=profile;profile={client_id,subject,email};await save('chatgpt.json',profile);}res.json({revoked});}));
const inference=createInference({accessToken});
app.post('/api/chat',async(req,res)=>{
 const controller=new AbortController();res.on('close',()=>{if(!res.writableEnded)controller.abort();});
 if(!req.body.streamProgress){try{res.json(await inference(req.body,{signal:controller.signal}));}catch(error){if(!res.headersSent)res.status(400).json({error:error.message});}return;}
 res.type('application/x-ndjson');res.flushHeaders();
 const send=event=>{if(!res.destroyed)res.write(JSON.stringify(event)+'\n');};
 let progress='ChatGPTに接続しています';
 const heartbeat=setInterval(()=>send({type:'progress',message:progress}),5000);
 try{const result=await inference(req.body,{signal:controller.signal,onProgress:message=>{progress=message;send({type:'progress',message});}});send({type:'result',result});}
 catch(error){if(!controller.signal.aborted)send({type:'error',message:error.message});}
 finally{clearInterval(heartbeat);res.end();}
});
const relay=new AIRelay({hostId:host.id,read,save,inference,models:listModels,connected:()=>!!profile?.access_token&&profile?.scopes?.includes('chatgpt.tokens.use.direct')});
app.post('/connect-cloud',(_req,res)=>res.status(410).type('text').send('memoの設定からAI中継専用のログインを行ってください。'));
app.post('/api/cloud-connect',route(async(_req,res)=>res.status(410).json({error:'memoの設定からAI中継専用のログインを行ってください。'})));
app.post('/api/cloud-relay-code',route(async(req,res)=>{
 if(!profile?.scopes?.includes('chatgpt.tokens.use.direct'))throw new Error('先にこのMacでChatGPTへ接続してください。');
 const {url,key,email}=req.body;
 if(typeof email!=='string'||!email.trim())throw new Error('クラウド同期のメールアドレスを確認してください。');
 await relay.sendCode({url,key},email.trim());res.json({sent:true});
}));
app.post('/api/cloud-relay-verify',route(async(req,res)=>{
 if(!profile?.scopes?.includes('chatgpt.tokens.use.direct'))throw new Error('先にこのMacでChatGPTへ接続してください。');
 const {url,key,email,code}=req.body;
 if(typeof email!=='string'||!email.trim()||typeof code!=='string'||!/^\d{6,8}$/.test(code))throw new Error('AI中継用の認証コードを確認してください。');
 await relay.connect({url,key},{email:email.trim(),token:code});res.json({connected:true});
}));
app.post('/api/cloud-disconnect',route(async(_req,res)=>{if(relay.client)await relay.client.from('ai_hosts').update({connected:false,updated_at:new Date().toISOString()}).eq('owner',relay.owner).eq('host_id',host.id);relay.stop();await save('cloud-config.json',null);res.json({connected:false});}));
const retainedRelay=await read('cloud-config.json');if(retainedRelay)void relay.connect(retainedRelay).catch(()=>console.log('AI中継は再接続が必要です。'));
app.get('/',async(_req,res)=>{try{const html=await readFile(join(root,'dist/index.html'),'utf8');res.type('html').send(html.replace('<head>',`<head><meta name="companion-token" content="${host.pairing}">`));}catch{res.status(503).send('先に npm run build を実行してください。');}});
app.use(express.static(join(root,'dist'),{index:false}));
app.use((error,_req,res,_next)=>res.status(400).json({error:'リクエストを読み取れませんでした。'}));
app.listen(port,'127.0.0.1',()=>{console.log(`Marginalia: http://127.0.0.1:${port}`);if(!process.env.QUIET_PAIRING)console.log('GitHub PagesのAI接続コード（設定画面に入力）: '+host.pairing);console.log('ChatGPTの認証情報は .runtime/ 内にのみ保存されます。');});
