import type {GameView,Cell,Player} from './contract.ts';
import type {DuelSnapshot} from './match.ts';
import {partySeatId} from '../../shared/party-protocol.ts';
function record(value:unknown):Record<string,unknown>{
  if(value===null||typeof value!=='object'||Array.isArray(value))throw new Error('无效游戏视图');return value as Record<string,unknown>;
}
function str(value:unknown,max:number):string{
  if(typeof value!=='string'||value.length>max)throw new Error('无效视图文字');return value;
}
function int(value:unknown,min:number,max:number):number{
  if(typeof value!=='number'||!Number.isSafeInteger(value)||value<min||value>max)throw new Error('无效游戏数值');return value;
}
function cell(value:unknown):Cell{
  const v=record(value),c:Cell={label:str(v.label,100)};
  if(v.action!==undefined)c.action=str(v.action,64);
  if(v.aria!==undefined)c.aria=str(v.aria,120);
  if(v.tone!==undefined){if(v.tone!=='one'&&v.tone!=='two'&&v.tone!=='accent'&&v.tone!=='muted')throw new Error('无效颜色');c.tone=v.tone;}
  return c;
}
function list<T>(value:unknown,max:number,parse:(v:unknown)=>T):T[]{
  if(!Array.isArray(value)||value.length>max)throw new Error('无效游戏列表');return value.map(parse);
}
function view(value:unknown):GameView {
  const v=record(value),g:GameView={title:str(v.title,60),hint:str(v.hint,250),status:str(v.status,120)};
  if(v.columns!==undefined)g.columns=int(v.columns,1,9);
  if(v.cells!==undefined)g.cells=list(v.cells,81,cell);
  if(v.actions!==undefined)g.actions=list(v.actions,24,cell);
  if(v.details!==undefined)g.details=list(v.details,16,x=>str(x,250));
  if(v.winner!==undefined){if(v.winner!==0&&v.winner!==1&&v.winner!=='draw')throw new Error('无效游戏结果');g.winner=v.winner;}
  if(v.numberInput!==undefined){const n=record(v.numberInput);const min=int(n.min,0,1000),max=int(n.max,min,1000);g.numberInput={min,max,label:str(n.label,60)};}
  return g;
}
export function parseDuelView(value:unknown):DuelSnapshot {
  const v=record(value);
  if(v.player!==null&&v.player!==0&&v.player!==1||typeof v.ready!=='boolean'||typeof v.opponent!=='string')throw new Error('无效对战座位');
  const opponent=partySeatId(v.opponent);
  if(opponent==='host'||(v.player===null)!==(v.view===null))throw new Error('无效对战视图');
  return {opponent,revision:int(v.revision,0,Number.MAX_SAFE_INTEGER),player:v.player as Player|null,ready:v.ready,view:v.view===null?null:view(v.view)};
}
