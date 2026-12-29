export type Player = 0 | 1;
export type Cell = {label:string;action?:string|undefined;tone?:'one'|'two'|'accent'|'muted'|undefined;aria?:string};
export type GameView = {title:string;hint:string;status:string;columns?:number;cells?:Cell[];actions?:Cell[];details?:string[];winner?:Player|'draw'|undefined;numberInput?:{min:number;max:number;label:string}};
export type GameSpec<S> = {id:string;title:string;description:string;init:()=>S;play:(state:S,player:Player,action:string)=>S;view:(state:S,player:Player)=>GameView;acceptConcurrent?:(state:S,player:Player)=>boolean};
export type DuelGame = GameSpec<unknown>;
// The registry pairs a game with its own private state; untyped input never becomes state.
export function defineGame<S>(spec:GameSpec<S>):DuelGame {
  return {id:spec.id,title:spec.title,description:spec.description,init:spec.init,play:(state,player,action)=>spec.play(state as S,player,action),view:(state,player)=>spec.view(state as S,player),...(spec.acceptConcurrent?{acceptConcurrent:(state:unknown,player:Player)=>spec.acceptConcurrent!(state as S,player)}:{})};
}
export function other(player:Player):Player{return player===0?1:0;}
