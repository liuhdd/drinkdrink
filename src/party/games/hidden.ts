import { defineGame, type Cell, type GameSpec, type GameView, type Player } from './contract.ts';

const other = (player: Player): Player => player === 0 ? 1 : 0;
const turnStatus = (turn: Player, player: Player): string => turn === player ? '轮到你了' : '等待对手';
const resultStatus = (winner: Player | undefined, player: Player, fallback: string): string =>
  winner === undefined ? fallback : winner === player ? '你赢了！' : '对手获胜';
const index = (action: string, count: number): number => {
  if (!/^(0|[1-9][0-9]*)$/.test(action)) return -1;
  const value = Number(action);
  return Number.isSafeInteger(value) && value < count ? value : -1;
};
const shuffled = <T>(values: T[]): T[] => {
  const result = [...values];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
};
const coordinate = (i: number): string => 'ABCDE'[i % 5] + String(Math.floor(i / 5) + 1);

type Gesture = 'rock' | 'paper' | 'scissors';
const gestures: readonly Gesture[] = ['rock', 'paper', 'scissors'];
const gestureLabels: Record<Gesture, string> = { rock: '✊ 石头', paper: '✋ 布', scissors: '✌️ 剪刀' };
type RpsState = {
  scores: [number, number];
  pending: [Gesture | null, Gesture | null];
  last: [Gesture, Gesture] | null;
  round: number;
  winner?: Player | undefined;
};
export const rps: GameSpec<RpsState> = {
  id: 'rock-paper-scissors', title: '猜拳', description: '同时出拳，先赢两轮者获胜。',
  init: () => ({ scores: [0, 0], pending: [null, null], last: null, round: 1 }),
  // The other player has just locked a choice. Accept a same-round action racing that choice.
  acceptConcurrent: (state, player) => state.winner === undefined && state.pending[player] === null && state.pending[other(player)] !== null,
  play(state, player, action) {
    if (state.winner !== undefined || state.pending[player] !== null || !gestures.includes(action as Gesture)) return state;
    const pending: RpsState['pending'] = [...state.pending];
    pending[player] = action as Gesture;
    if (pending[0] === null || pending[1] === null) return { ...state, pending };
    const scores: RpsState['scores'] = [...state.scores];
    const last: [Gesture, Gesture] = [pending[0], pending[1]];
    if (last[0] !== last[1]) {
      const wins = (gestures.indexOf(last[0]) - gestures.indexOf(last[1]) + 3) % 3 === 1;
      scores[wins ? 0 : 1]++;
    }
    const winner = scores[0] >= 2 ? 0 : scores[1] >= 2 ? 1 : undefined;
    return { scores, last, pending: [null, null], round: state.round + 1, winner };
  },
  view(state, player) {
    const chosen = state.pending[player];
    const details = ['你 ' + state.scores[player] + ' : ' + state.scores[other(player)] + ' 对手'];
    if (state.last) details.push('上一轮：你 ' + gestureLabels[state.last[player]] + ' · 对手 ' + gestureLabels[state.last[other(player)]]);
    if (chosen) details.push('本轮已选：' + gestureLabels[chosen]);
    return {
      title: '猜拳', hint: '出拳后锁定选择；双方出拳才揭晓，平局不计分。',
      status: resultStatus(state.winner, player, chosen ? '已出拳，等待揭晓' : '第 ' + state.round + ' 轮，请出拳'),
      details, ...(state.winner === undefined ? {} : { winner: state.winner }),
      actions: state.winner === undefined && !chosen ? gestures.map(action => ({ label: gestureLabels[action], action })) : [],
    };
  },
};

type BattleState = { fleet: [number[], number[]]; shots: [number[], number[]]; turn: Player; winner?: Player | undefined };
export const battleship: GameSpec<BattleState> = {
  id: 'battleship', title: '海战', description: '5×5 海域，轮流瞄准，先击沉对手三艘船。',
  init() {
    const fleet = () => shuffled(Array.from({ length: 25 }, (_, i) => i)).slice(0, 3);
    return { fleet: [fleet(), fleet()], shots: [[], []], turn: 0 };
  },
  play(state, player, action) {
    const target = index(action, 25);
    if (state.winner !== undefined || player !== state.turn || target < 0 || state.shots[player].includes(target)) return state;
    const shots: BattleState['shots'] = [...state.shots];
    shots[player] = [...shots[player], target];
    const winner = state.fleet[other(player)].every(cell => shots[player].includes(cell)) ? player : undefined;
    return { ...state, shots, turn: other(player), winner };
  },
  view(state, player) {
    const enemy = other(player);
    const hits = state.shots[player].filter(cell => state.fleet[enemy].includes(cell));
    const incoming = state.shots[enemy];
    const ownFleet = state.fleet[player].map(cell => coordinate(cell) + (incoming.includes(cell) ? '（已沉）' : ''));
    const cells = Array.from({ length: 25 }, (_, i): Cell => {
      const tried = state.shots[player].includes(i);
      const hit = hits.includes(i);
      return {
        label: hit ? '✹' : tried ? '·' : coordinate(i),
        aria: coordinate(i) + (hit ? ' 命中' : tried ? ' 未命中' : ' 未攻击'),
        ...(hit ? { tone: 'accent' as const } : tried ? { tone: 'muted' as const } : {}),
        ...(!tried && state.turn === player && state.winner === undefined ? { action: String(i) } : {}),
      };
    });
    return {
      title: '海战', hint: '下方为敌方海域。每轮攻击一格，命中标 ✹，落空标 ·。',
      status: resultStatus(state.winner, player, turnStatus(state.turn, player)), ...(state.winner === undefined ? {} : { winner: state.winner }),
      columns: 5, cells, details: ['已击沉对方 ' + hits.length + ' / 3 艘', '己方舰队：' + ownFleet.join('、')],
    };
  },
};

type MemoryState = {
  deck: number[]; matched: number[]; open: number[]; scores: [number, number];
  turn: Player; winner?: Player | 'draw' | undefined;
};
const cardSymbols = ['☀', '★', '♥', '♣', '◆', '☾', '✿', '♫'];
export const memory: GameSpec<MemoryState> = {
  id: 'memory', title: '翻牌记忆', description: '翻开两张相同牌得一分并继续，配对更多者胜。',
  init: () => ({ deck: shuffled(Array.from({ length: 16 }, (_, i) => i % 8)), matched: [], open: [], scores: [0, 0], turn: 0 }),
  play(state, player, action) {
    const i = index(action, 16);
    if (state.winner !== undefined || state.turn !== player || i < 0 || state.matched.includes(i) || (state.open.length === 1 && state.open.includes(i))) return state;
    const open = state.open.length === 2 ? [i] : [...state.open, i];
    if (open.length === 1) return { ...state, open };
    const [a, b] = open as [number, number];
    if (state.deck[a] !== state.deck[b]) return { ...state, open, turn: other(player) };
    const matched = [...state.matched, a, b];
    const scores: MemoryState['scores'] = [...state.scores];
    scores[player]++;
    const winner = matched.length === 16 ? scores[0] === scores[1] ? 'draw' : scores[0] > scores[1] ? 0 : 1 : undefined;
    return { ...state, matched, open: [], scores, winner };
  },
  view(state, player) {
    const cells = state.deck.map((value, i): Cell => {
      const matched = state.matched.includes(i);
      const revealed = matched || state.open.includes(i);
      return {
        label: revealed ? cardSymbols[value]! : '?',
        aria: '第 ' + (i + 1) + ' 张牌' + (revealed ? ' ' + cardSymbols[value] : ' 未翻开'),
        ...(matched ? { tone: 'muted' as const } : revealed ? { tone: 'accent' as const } : {}),
        ...(state.winner === undefined && state.turn === player && !matched && (state.open.length === 2 || !revealed) ? { action: String(i) } : {}),
      };
    });
    return {
      title: '翻牌记忆', hint: '配对成功继续翻，失败的两张会保留显示至下一次翻牌。',
      status: state.winner === 'draw' ? '平局' : resultStatus(state.winner, player, turnStatus(state.turn, player)),
      ...(state.winner === undefined ? {} : { winner: state.winner }), columns: 4, cells,
      details: ['你 ' + state.scores[player] + ' : ' + state.scores[other(player)] + ' 对手'],
    };
  },
};

type NumberState = { target: number; low: number; high: number; turn: Player; last?: { player: Player; guess: number; hint: '大了' | '小了' | '猜中' }; winner?: Player | undefined };
export const numberDuel: GameSpec<NumberState> = {
  id: 'number-duel', title: '数字猜谜', description: '轮流猜数，根据公开范围缩小目标，先猜中获胜。',
  init: () => ({ target: Math.floor(Math.random() * 100) + 1, low: 1, high: 100, turn: 0 }),
  play(state, player, action) {
    const guess = index(action, 101);
    if (state.winner !== undefined || state.turn !== player || guess < state.low || guess > state.high) return state;
    if (guess === state.target) return { ...state, last: { player, guess, hint: '猜中' }, winner: player };
    return {
      ...state, turn: other(player), low: guess < state.target ? guess + 1 : state.low,
      high: guess > state.target ? guess - 1 : state.high, last: { player, guess, hint: guess > state.target ? '大了' : '小了' },
    };
  },
  view(state, player) {
    const detail = ['可猜范围：' + state.low + ' – ' + state.high];
    if (state.last) detail.push((state.last.player === player ? '你' : '对手') + ' 猜 ' + state.last.guess + '：' + state.last.hint);
    const view: GameView = {
      title: '数字猜谜', hint: '在当前范围内猜一个整数，越猜越接近答案。',
      status: resultStatus(state.winner, player, turnStatus(state.turn, player)), ...(state.winner === undefined ? {} : { winner: state.winner }), details: detail,
    };
    if (state.winner === undefined && state.turn === player) view.numberInput = { min: state.low, max: state.high, label: '提交猜测' };
    return view;
  },
};

export const hiddenGames = [defineGame(rps), defineGame(battleship), defineGame(memory), defineGame(numberDuel)];
