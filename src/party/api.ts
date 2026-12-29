import { parsePartyRoom, parsePartySignal, type PartyIdentity, type PartyRoom, type PartySignal, type SignalKind } from '../shared/party-protocol.ts';
import { arrayInput, required } from '../shared/validation.ts';
import type { ExternalValue } from '../shared/types.ts';

export class PartyApiError extends Error {
  readonly status:number;
  constructor(status:number,message:string){super(message);this.status=status;this.name='PartyApiError';}
}
export function token():string{return [...crypto.getRandomValues(new Uint8Array(32))].map(v=>v.toString(16).padStart(2,'0')).join('');}
export function inviteCode():string {
  const letters='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return [...crypto.getRandomValues(new Uint8Array(12))].map(byte=>letters[byte&31]).join('');
}
async function request(path:string,method:'GET'|'POST',data:object|null,bearer:string|null):Promise<ExternalValue>{
  const ctrl=new AbortController(), timer=setTimeout(()=>ctrl.abort(),5000);
  try{
    const headers:Record<string,string>={};
    if(bearer)headers.Authorization='Bearer '+bearer;
    if(data!==null)headers['Content-Type']='application/json';
    const response=await fetch('/api/party/'+path,{method,headers,...(data===null?{}:{body:JSON.stringify(data)}),cache:'no-store',signal:ctrl.signal});
    const value=await response.json() as ExternalValue;
    if(!response.ok) {
      let message='房间服务不可用';
      if(typeof value==='object'&&value!==null&&'error' in value&&typeof value.error==='object'&&value.error!==null&&'message' in value.error&&typeof value.error.message==='string')message=value.error.message;
      throw new PartyApiError(response.status,message);
    }
    return value;
  }finally{clearTimeout(timer);}
}
export async function createOnline(id:string,name:string,code:string,secret:string):Promise<PartyRoom>{
  return parsePartyRoom(await request('create','POST',{id,name,code,token:secret},null));
}
export async function joinOnline(id:string,name:string,code:string,secret:string):Promise<PartyRoom>{
  return parsePartyRoom(await request('join','POST',{id,name,code,token:secret},null));
}
export class Mailbox {
  readonly identity:PartyIdentity;
  private timer:number|null=null;
  private stopped=false;
  private seen=new Set<string>();
  private ackSeq=0;
  constructor(identity:PartyIdentity){this.identity=identity;}
  private path(action:string):string{return 'rooms/'+this.identity.roomId+'/'+action;}
  async send(to:string,attempt:string,kind:SignalKind,payload:string):Promise<void>{
    await request(this.path('send'),'POST',{id:crypto.randomUUID(),to,attempt,kind,payload},this.identity.token);
  }
  async close():Promise<void>{await request(this.path('close'),'POST',{},this.identity.token);}
  bestEffortClose():void {
    void fetch('/api/party/'+this.path('close'),{method:'POST',headers:{Authorization:'Bearer '+this.identity.token,'Content-Type':'application/json'},body:'{}',keepalive:true}).catch(()=>{});
  }
  start(onRoom:(room:PartyRoom)=>void,onMessage:(signal:PartySignal)=>Promise<void>,onError:(error:Error)=>void,onSignalError:(error:Error)=>void):void{
    const poll=async()=>{
      if(this.stopped)return;
      let delay=600;
      try{
        const input=await request(this.path('inbox'),'GET',null,this.identity.token);
        if(this.stopped)return;
        onRoom(parsePartyRoom(required(input,'room','inbox')));
        const signals=arrayInput(required(input,'messages','inbox'),'messages').map(parsePartySignal);
        for(const signal of signals){
          if(this.stopped)return;
          if(!this.seen.has(signal.id)){
            try{await onMessage(signal);}catch(error){onSignalError(error instanceof Error?error:new Error('消息处理失败'));}
            this.seen.add(signal.id);
            if(this.seen.size>512){const first=this.seen.values().next().value;if(first)this.seen.delete(first);}
          }
          this.ackSeq=Math.max(this.ackSeq,signal.seq);
        }
        if(this.ackSeq>0){await request(this.path('ack'),'POST',{seq:this.ackSeq},this.identity.token);this.ackSeq=0;}
      }catch(error){if(!this.stopped)onError(error instanceof Error?error:new Error('联网失败'));delay=2000;}
      if(!this.stopped)this.timer=window.setTimeout(()=>void poll(),delay);
    };
    void poll();
  }
  stop():void{this.stopped=true;if(this.timer!==null)clearTimeout(this.timer);}
}
