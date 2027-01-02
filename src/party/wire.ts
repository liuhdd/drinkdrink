import {parseDuelView} from './games/view-wire.ts';
import type {DuelSnapshot} from './games/match.ts';
import {field} from '../shared/values.ts';
import { PARTY_LIMIT, PARTY_MESSAGE_LIMIT, partyName, partySeatId, type PartySeat } from '../shared/party-protocol.ts';
import type { ExternalValue } from '../shared/types.ts';
import { arrayInput, integerInput, invalid, required, textInput } from '../shared/validation.ts';

export type Snapshot = {game:string;epoch:number;seats:PartySeat[];nextSeq:number;duel?:DuelSnapshot};
export type Wire =
  | {type:'snapshot';state:Snapshot}
  | {type:'command';epoch:number;seq:number;payload:string}
  | {type:'view';epoch:number;seq:number;payload:string}
  | {type:'close'};
export function parseWire(raw:string):Wire{
  if(new TextEncoder().encode(raw).length>PARTY_MESSAGE_LIMIT)throw new Error('消息超过容量');
  const value=JSON.parse(raw) as ExternalValue;
  const type=required(value,'type','wire');
  if(type==='close')return {type};
  if(type==='snapshot'){
    const state=required(value,'state','wire');
    const seats=arrayInput(required(state,'seats','state'),'seats').map(s=>({id:partySeatId(required(s,'id','seat')),name:partyName(required(s,'name','seat'))}));
    if(seats.length<1||seats.length>PARTY_LIMIT||seats[0]?.id!=='host'||new Set(seats.map(s=>s.id)).size!==seats.length)invalid('seats','有效的座位列表',null);
    const game=textInput(required(state,'game','state'),'game',40);
    if(!/^[a-z][a-z0-9-]*$/.test(game))invalid('game','游戏 ID',null);
    const rawDuel=field(state,'duel'); const duel=rawDuel===undefined?undefined:parseDuelView(rawDuel);
    if(duel&&!seats.some(s=>s.id===duel.opponent))invalid('duel.opponent','房间座位',null);
    return {type,state:{seats,game,...(duel===undefined?{}:{duel}),epoch:integerInput(required(state,'epoch','state'),'epoch',1,Number.MAX_SAFE_INTEGER),
      nextSeq:integerInput(required(state,'nextSeq','state'),'nextSeq',1,Number.MAX_SAFE_INTEGER)}};
  }
  if(type==='command'||type==='view'){
    const payload=required(value,'payload','wire');
    if(typeof payload!=='string'||payload.length>8000)invalid('payload','游戏消息',null);
    return {type,epoch:integerInput(required(value,'epoch','wire'),'epoch',1,Number.MAX_SAFE_INTEGER),seq:integerInput(required(value,'seq','wire'),'seq',1,Number.MAX_SAFE_INTEGER),payload};
  }
  throw new Error('不支持的游戏消息');
}
