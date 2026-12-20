import {useState} from 'react';

export function RelaySetup({email,request,onConnected}:{email:string;request:(stage:'code'|'verify',code?:string)=>Promise<unknown>;onConnected:()=>void}){
 const [sent,setSent]=useState(false),[code,setCode]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function run(stage:'code'|'verify'){
  setBusy(true);setError('');
  try{
   await request(stage,code);
   if(stage==='code'){setSent(true);setCode('');}
   else{setCode('');setSent(false);onConnected();}
  }catch(problem){setError((problem as Error).message);}
  finally{setBusy(false);}
 }
 return <div className="relay-setup">
  <p>iPhoneでAIを使うには、MacでAI中継用の認証を一度行います。</p>
  <button disabled={busy} onClick={()=>void run('code')}>{sent?'AI中継用コードを再送':'AI中継用コードを送信'}</button>
  {sent&&<form onSubmit={event=>{event.preventDefault();void run('verify');}}>
   <label>{email} に届いた認証コード<input value={code} required disabled={busy} inputMode="numeric" pattern="[0-9]{6,8}" maxLength={8} autoComplete="one-time-code" onChange={event=>setCode(event.target.value.normalize('NFKC').replace(/\D/g,''))}/></label>
   <button disabled={busy||!/^[0-9]{6,8}$/.test(code)}>AI中継を有効にする</button>
  </form>}
  {error&&<p role="alert">{error}</p>}
 </div>;
}
