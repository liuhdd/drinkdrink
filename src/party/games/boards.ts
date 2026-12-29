import { defineGame, type Player, type GameSpec, type GameView, type Cell } from './contract.ts';

type Piece = Player | null;
type Outcome = Player | 'draw' | null;
type BoardState = { board: Piece[]; turn: Player; winner: Outcome; last: number | null };
const other = (player: Player): Player => player === 0 ? 1 : 0;
const directions = [[1, 0], [0, 1], [1, 1], [1, -1]] as const;
const inside = (x: number, y: number, width: number, height: number) =>
  x >= 0 && y >= 0 && x < width && y < height;

function parseAction(action: string, prefix: string, limit: number): number | null {
  if (!action.startsWith(prefix)) return null;
  const raw = action.slice(prefix.length);
  if (!/^(0|[1-9][0-9]*)$/.test(raw)) return null;
  const index = Number(raw);
  return Number.isSafeInteger(index) && index < limit ? index : null;
}

function fresh(width: number, height: number): BoardState {
  return { board: Array<Piece>(width * height).fill(null), turn: 0, winner: null, last: null };
}
function lineLength(board: Piece[], width: number, height: number, index: number, player: Player, dx: number, dy: number): number {
  let total = 1;
  for (const sign of [-1, 1]) {
    let x = index % width + sign * dx, y = Math.floor(index / width) + sign * dy;
    while (inside(x, y, width, height) && board[y * width + x] === player) {
      total++;
      x += sign * dx;
      y += sign * dy;
    }
  }
  return total;
}
function status(state: BoardState, player: Player): string {
  if (state.winner === 'draw') return '平局';
  if (state.winner !== null) return state.winner === player ? '你赢了！' : '对手赢了';
  return state.turn === player ? '轮到你落子' : '等待对手落子';
}
function place(state: BoardState, player: Player, index: number, width: number, height: number, needed: number): BoardState {
  if (state.winner !== null || state.turn !== player || state.board[index] !== null) return state;
  const board = state.board.slice();
  board[index] = player;
  const won = directions.some(([dx, dy]) => lineLength(board, width, height, index, player, dx, dy) >= needed);
  return { board, turn: other(player), winner: won ? player : board.every(piece => piece !== null) ? 'draw' : null, last: index };
}
function cell(piece: Piece, aria: string, symbols: readonly [string,string], action?: string): Cell {
  return {
    label: piece === null ? (action ? '·' : '') : symbols[piece],
    tone: piece === null ? (action ? 'accent' : 'muted') : piece === 0 ? 'one' : 'two',
    aria: aria + (piece === null ? ' 空格' : ' ' + symbols[piece]),
    ...(action === undefined ? {} : { action }),
  };
}
function lineGame(id: string, title: string, width: number, height: number, needed: number, gravity = false): GameSpec<BoardState> {
  const symbols = id === 'tic-tac-toe' ? ['×', '○'] as const : ['●', '○'] as const;
  const description = gravity ? '轮流选列，先连成四子获胜。' : '轮流落子，先在横、竖、斜方向连成' + needed + '子获胜。';
  return {
    id, title, description,
    init: () => fresh(width, height),
    play(state, player, action) {
      if (state.winner !== null || state.turn !== player) return state;
      let index = parseAction(action, gravity ? 'drop:' : 'place:', gravity ? width : width * height);
      if (index === null) return state;
      if (gravity) {
        const column = index;
        index = null;
        for (let y = height - 1; y >= 0; y--) {
          if (state.board[y * width + column] === null) {
            index = y * width + column;
            break;
          }
        }
        if (index === null) return state;
      }
      return place(state, player, index, width, height, needed);
    },
    view(state, player): GameView {
      const canPlay = state.winner === null && state.turn === player;
      return {
        title, hint: description, status: status(state, player), columns: width,
        cells: state.board.map((piece, index) => cell(piece,
          '第' + (Math.floor(index / width) + 1) + '行第' + (index % width + 1) + '列',
          symbols, !gravity && canPlay && piece === null ? 'place:' + index : undefined)),
        ...(gravity ? { actions: Array.from({ length: width }, (_, col): Cell => ({
          label: '↓ ' + (col + 1), aria: '在第' + (col + 1) + '列落子',
          tone: canPlay && state.board[col] === null ? 'accent' : 'muted',
          ...(canPlay && state.board[col] === null ? { action: 'drop:' + col } : {}),
        })) } : {}),
        details: ['你的棋子：' + symbols[player], ...(state.last === null ? [] : [
          '上一手：第' + (Math.floor(state.last / width) + 1) + '行第' + (state.last % width + 1) + '列'
        ])],
        ...(state.winner === null ? {} : { winner: state.winner }),
      };
    },
  };
}
export const ticTacToe = lineGame('tic-tac-toe', '井字棋', 3, 3, 3);
export const gomoku = lineGame('gomoku', '五子棋', 9, 9, 5);
export const connectFour = lineGame('connect-four', '四子棋', 7, 6, 4, true);

/** 翻转必须被该玩家另一颗棋子包围；碰到空位或边界不算。 */
function captured(board: Piece[], index: number, player: Player): number[] {
  if (board[index] !== null) return [];
  const flips: number[] = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      let x = index % 8 + dx, y = Math.floor(index / 8) + dy;
      const run: number[] = [];
      while (inside(x, y, 8, 8) && board[y * 8 + x] === other(player)) {
        run.push(y * 8 + x);
        x += dx;
        y += dy;
      }
      if (run.length > 0 && inside(x, y, 8, 8) && board[y * 8 + x] === player) flips.push(...run);
    }
  }
  return flips;
}
function hasMove(board: Piece[], player: Player): boolean {
  return board.some((_, index) => captured(board, index, player).length > 0);
}
function score(board: Piece[], player: Player): number {
  return board.filter(piece => piece === player).length;
}
export const reversi: GameSpec<BoardState> = {
  id: 'reversi', title: '黑白棋', description: '夹住对方棋子即可翻色，无法落子时自动跳过，终局棋子多者获胜。',
  init() {
    const state = fresh(8, 8);
    state.board[27] = state.board[36] = 1;
    state.board[28] = state.board[35] = 0;
    return state;
  },
  play(state, player, action) {
    if (state.winner !== null || state.turn !== player) return state;
    const index = parseAction(action, 'place:', 64);
    if (index === null) return state;
    const flips = captured(state.board, index, player);
    if (flips.length === 0) return state;
    const board = state.board.slice();
    board[index] = player;
    for (const i of flips) board[i] = player;
    const rival = other(player);
    if (hasMove(board, rival)) return { board, turn: rival, winner: null, last: index };
    if (hasMove(board, player)) return { board, turn: player, winner: null, last: index };
    const a = score(board, 0), b = score(board, 1);
    return { board, turn: player, winner: a === b ? 'draw' : a > b ? 0 : 1, last: index };
  },
  view(state, player) {
    const canPlay = state.winner === null && state.turn === player;
    return {
      title: '黑白棋', hint: '夹住对方棋子即可翻色；无法落子自动跳过。',
      status: status(state, player), columns: 8,
      cells: state.board.map((piece, index) => cell(piece,
        '第' + (Math.floor(index / 8) + 1) + '行第' + (index % 8 + 1) + '列',
        ['●', '○'], canPlay && captured(state.board, index, player).length ? 'place:' + index : undefined)),
      details: ['黑棋：' + score(state.board, 0) + ' · 白棋：' + score(state.board, 1), '你的棋子：' + (player === 0 ? '●' : '○')],
      ...(state.winner === null ? {} : { winner: state.winner }),
    };
  },
};
export const boardGames = [defineGame(ticTacToe), defineGame(gomoku), defineGame(connectFour), defineGame(reversi)];
