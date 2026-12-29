import { description, type Description } from './rtc.ts';
import { partyName } from '../shared/party-protocol.ts';
import { required, uuidInput } from '../shared/validation.ts';
import type { ExternalValue } from '../shared/types.ts';

export type OfferCode={v:1;kind:'offer';room:string;seat:string;attempt:string;hostName:string;description:Description};
export type AnswerCode={v:1;kind:'answer';room:string;seat:string;attempt:string;name:string;description:Description};
export type PairCode=OfferCode|AnswerCode;
function encode(value:object):string{
  const bytes=new TextEncoder().encode(JSON.stringify(value));
  return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
}
function decode(value:string):ExternalValue{
  if(value.length>16000||!/^[A-Za-z0-9_-]+$/.test(value))throw new Error('配对码无效');
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0)))) as ExternalValue;
}
export function partyURL(origin:string):URL {return new URL('/party/index.html',origin);}
export function isPartyPath(path:string):boolean{return path==='/party/index.html'||path==='/party/';}
export function inviteURL(origin:string,code:string):string{const url=partyURL(origin);url.hash=new URLSearchParams({join:code}).toString();return url.href;}
export function pairURL(origin:string,code:PairCode):string{const url=partyURL(origin);url.hash=new URLSearchParams({pair:encode(code)}).toString();return url.href;}
export function parsePair(origin:string,value:string):PairCode{
  const url=new URL(value,origin);
  if(url.origin!==origin||!isPartyPath(url.pathname))throw new Error('请扫描当前站点的配对码');
  const raw=new URLSearchParams(url.hash.slice(1)).get('pair');if(!raw)throw new Error('这个二维码不是离线配对码');
  const x=decode(raw),kind=required(x,'kind','pair');
  if(required(x,'v','pair')!==1||(kind!=='offer'&&kind!=='answer'))throw new Error('配对版本不兼容');
  const base={v:1 as const,room:uuidInput(required(x,'room','pair'),'room'),seat:uuidInput(required(x,'seat','pair'),'seat'),attempt:uuidInput(required(x,'attempt','pair'),'attempt')};
  return kind==='offer'?{...base,kind,hostName:partyName(required(x,'hostName','pair')),description:description(required(x,'description','pair'),'offer')}:
    {...base,kind,name:partyName(required(x,'name','pair')),description:description(required(x,'description','pair'),'answer')};
}
