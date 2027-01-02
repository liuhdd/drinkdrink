import {duelGame} from './index.ts';
import type {DuelGame,GameView,Player} from './contract.ts';
export type DuelSnapshot={opponent:string;revision:number;player:Player|null;ready:boolean;view:GameView|null};
export class DuelMatch {
  readonly game:DuelGame;
  readonly opponent:string;
  revision=0;
  private state:unknown;
  constructor(id:string,opponent:string){
    const game=duelGame(id);if(!game||opponent==='host')throw new Error('对战游戏或座位无效');
    this.game=game;this.opponent=opponent;this.state=game.init();
  }
  player(seat:string):Player|null{return seat==='host'?0:seat===this.opponent?1:null;}
  view(seat:string,ready:boolean):DuelSnapshot{
    const player=this.player(seat);
    return {opponent:this.opponent,revision:this.revision,player,ready,view:player===null?null:this.game.view(this.state,player)};
  }
  play(seat:string,revision:number,action:string,ready:boolean):boolean{
    const player=this.player(seat);
    if(!ready||player===null||typeof action!=='string'||action.length>64)return false;
    // Simultaneous games may accept the immediately previous revision only while the same round still awaits this player.
    if(revision!==this.revision&&!(revision===this.revision-1&&this.game.acceptConcurrent?.(this.state,player)))return false;
    const state=this.game.play(this.state,player,action);
    if(state===this.state)return false;
    this.state=state;this.revision++;return true;
  }
}
export function parseDuelCommand(payload:string):{revision:number;action:string}|null{
  try{
    const value:unknown=JSON.parse(payload);
    if(!value||typeof value!=='object'||!('revision'in value)||!('action'in value)||typeof value.revision!=='number'||!Number.isSafeInteger(value.revision)||value.revision<0||typeof value.action!=='string'||value.action.length>64)return null;
    return {revision:value.revision,action:value.action};
  }catch{return null;}
}
