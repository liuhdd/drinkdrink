import {boardGames} from './boards.ts';
import {hiddenGames} from './hidden.ts';
import {strategyGames} from './strategy.ts';
export const duelGames=[...boardGames,...hiddenGames,...strategyGames];
export const duelGame=(id:string)=>duelGames.find(g=>g.id===id);
