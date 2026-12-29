import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ticTacToe, gomoku, connectFour, reversi } from '../src/party/games/boards.ts';
import type { Player } from '../src/party/games/contract.ts';

test('井字棋：校验回合、输入、占位，横向三连锁定胜负', () => {
  const initial = ticTacToe.init();
  assert.equal(ticTacToe.play(initial, 1, 'place:0'), initial);
  for (const action of ['place:-1', 'place:9', 'place:00', 'drop:0', 'place:0.5']) {
    assert.equal(ticTacToe.play(initial, 0, action), initial);
  }
  let state = ticTacToe.play(initial, 0, 'place:0');
  assert.equal(initial.board[0], null);
  assert.equal(ticTacToe.play(state, 1, 'place:0'), state);
  state = ticTacToe.play(state, 1, 'place:3');
  state = ticTacToe.play(state, 0, 'place:1');
  state = ticTacToe.play(state, 1, 'place:4');
  state = ticTacToe.play(state, 0, 'place:2');
  assert.equal(state.winner, 0);
  assert.equal(ticTacToe.play(state, 1, 'place:8'), state);
  assert.equal(ticTacToe.view(state, 1).winner, 0);
  assert.equal(ticTacToe.view(state, 0).cells?.some(c => c.action !== undefined), false);
});
test('井字棋：九步全满平局', () => {
  let state = ticTacToe.init();
  const moves = [0, 1, 2, 4, 3, 5, 7, 6, 8];
  for (const [i, n] of moves.entries()) state = ticTacToe.play(state, (i % 2) as Player, 'place:' + n);
  assert.equal(state.winner, 'draw');
});
test('五子棋：9×9 棋盘斜线五连，不把跨行连续下标当作横线', () => {
  let state = gomoku.init();
  for (const [i, move] of [0, 8, 10, 17, 20, 26, 30, 35, 40].entries()) {
    state = gomoku.play(state, (i % 2) as Player, 'place:' + move);
  }
  assert.equal(state.winner, 0);
  state = gomoku.init();
  for (const [i, move] of [7, 50, 8, 52, 9, 54, 10, 56, 11].entries()) {
    state = gomoku.play(state, (i % 2) as Player, 'place:' + move);
  }
  assert.equal(state.winner, null);
});
test('四子棋：棋子下落到最底空位，满列拒绝，纵向四连获胜', () => {
  let state = connectFour.init();
  for (let i = 0; i < 6; i++) {
    state = connectFour.play(state, (i % 2) as Player, 'drop:0');
    assert.equal(state.board[(5 - i) * 7], i % 2);
  }
  assert.equal(connectFour.play(state, 0, 'drop:0'), state);
  assert.equal(connectFour.view(state, 0).actions?.[0]?.action, undefined);
  state = connectFour.init();
  for (const [i, col] of [1, 0, 1, 0, 1, 0, 1].entries()) {
    state = connectFour.play(state, (i % 2) as Player, 'drop:' + col);
  }
  assert.equal(state.winner, 0);
});
test('黑白棋：只显示合法落点，落子翻转，非法输入不改变状态', () => {
  let state = reversi.init();
  const actions = reversi.view(state, 0).cells?.flatMap(c => c.action ? [c.action] : []);
  assert.deepEqual(actions, ['place:19', 'place:26', 'place:37', 'place:44']);
  assert.equal(reversi.view(state, 1).cells?.some(c => c.action), false);
  assert.equal(reversi.play(state, 0, 'place:0'), state);
  assert.equal(reversi.play(state, 1, 'place:19'), state);
  state = reversi.play(state, 0, 'place:19');
  assert.equal(state.board[27], 0);
  assert.equal(state.turn, 1);
  assert.equal(state.board.filter(c => c === 0).length, 4);
});
test('黑白棋：对手没有合法落点自动跳过；双方都不能落子即结束', () => {
  const state = reversi.init();
  // 只有第 0 和第 7 格为空，各夹一个白子。
  state.board.fill(0);
  state.board[0] = state.board[7] = null;
  state.board[1] = state.board[6] = 1;
  const next = reversi.play(state, 0, 'place:0');
  assert.equal(next.winner, null);
  assert.equal(next.turn, 0);
  const done = reversi.play(next, 0, 'place:7');
  assert.equal(done.winner, 0);
  assert.equal(done.board.every(c => c === 0), true);
});
