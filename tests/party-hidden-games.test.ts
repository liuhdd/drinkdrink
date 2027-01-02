import { test } from 'node:test';
import assert from 'node:assert/strict';
import { battleship, memory, numberDuel, rps } from '../src/party/games/hidden.ts';

test('猜拳隐藏对手选择，平局不计分，先胜两轮锁定结果', () => {
  let state = rps.init();
  state = rps.play(state, 0, 'rock');
  const opponentView = rps.view(state, 1);
  assert.equal(opponentView.details?.length, 1);
  assert.equal(opponentView.actions?.length, 3);
  assert.strictEqual(rps.play(state, 0, 'paper'), state);
  state = rps.play(state, 1, 'rock');
  assert.deepEqual(state.scores, [0, 0]);
  for (let i = 0; i < 2; i++) {
    state = rps.play(state, 1, 'scissors');
    state = rps.play(state, 0, 'rock');
  }
  assert.deepEqual(state.scores, [2, 0]);
  assert.equal(rps.view(state, 0).winner, 0);
  assert.equal(rps.view(state, 1).actions?.length, 0);
  assert.strictEqual(rps.play(state, 0, 'paper'), state);
});
test('猜拳全部六种非平局组合，顺序无关', () => {
  const beats = [['rock','scissors'],['paper','rock'],['scissors','paper']];
  for (const [winner, loser] of beats) {
    let state = rps.init();
    state = rps.play(state, 0, winner!);
    state = rps.play(state, 1, loser!);
    assert.deepEqual(state.scores, [1,0]);
    state = rps.init();
    state = rps.play(state, 1, winner!);
    state = rps.play(state, 0, loser!);
    assert.deepEqual(state.scores, [0,1]);
  }
});

test('海战各舰三格，每一方仅可见己方及已攻击格，防止越权重复击打', () => {
  const initial = battleship.init();
  for (const fleet of initial.fleet) {
    assert.equal(new Set(fleet).size, 3);
    assert.ok(fleet.every(x => x >= 0 && x < 25));
  }
  let state = { ...initial, fleet: [[20,21,22],[1,7,13]] as [number[],number[]] };
  const view = battleship.view(state, 0);
  assert.ok(!('fleet' in view));
  assert.match(view.details?.[1] ?? '', /A5、B5、C5/);
  assert.equal(view.cells?.[1]?.label, 'B1');
  assert.equal(view.cells?.[7]?.label, 'C2');
  assert.strictEqual(battleship.play(state, 1, '1'), state);
  assert.strictEqual(battleship.play(state, 0, '01'), state);
  assert.strictEqual(battleship.play(state, 0, '25'), state);
  state = battleship.play(state, 0, '1');
  assert.equal(battleship.view(state, 0).cells?.[1]?.label,'✹');
  state = battleship.play(state, 1, '0');
  assert.strictEqual(battleship.play(state, 0, '1'), state);
  state = battleship.play(state, 0, '7');
  state = battleship.play(state, 1, '2');
  state = battleship.play(state, 0, '13');
  assert.equal(state.winner, 0);
  assert.ok(battleship.view(state,0).cells?.every(cell => cell.action === undefined));
});

test('翻牌记忆隐藏牌面，错配换手且允许重新选择，配对计分且继续', () => {
  const initial = memory.init();
  assert.equal(initial.deck.length, 16);
  for (let i = 0; i < 8; i++) assert.equal(initial.deck.filter(value => value === i).length,2);
  let state = { ...initial, deck: Array.from({length:16}, (_,i) => i % 8) };
  assert.ok(memory.view(state, 0).cells?.every(cell => cell.label === '?'));
  state = memory.play(state, 0, '0');
  assert.strictEqual(memory.play(state, 0, '0'), state);
  assert.strictEqual(memory.play(state, 1, '1'), state);
  state = memory.play(state, 0, '1');
  assert.equal(state.turn, 1);
  assert.equal(state.open.length, 2);
  assert.notEqual(memory.view(state, 1).cells?.[0]?.label, '?');
  state = memory.play(state, 1, '0');
  assert.equal(memory.view(state, 0).cells?.[1]?.label, '?');
  state = memory.play(state, 1, '8');
  assert.deepEqual(state.scores, [0,1]);
  assert.equal(state.turn, 1);
  for (let i = 1; i < 8; i++) {
    state = memory.play(state, 1, String(i));
    state = memory.play(state, 1, String(i + 8));
  }
  assert.equal(state.winner, 1);
  assert.strictEqual(memory.play(state, 1, '0'), state);
});
test('翻牌记忆平局正确识别', () => {
  const initial = memory.init();
  let state = { ...initial, deck: Array.from({length:16}, (_,i) => i % 8), matched: [0,8,1,9,2,10,3,11,4,12,5,13,6,14], scores: [4,3] as [number,number], turn: 1 as const };
  const first = memory.play(state, 1, '7');
  const end = memory.play(first, 1, '15');
  assert.equal(memory.view(end,0).winner, 'draw');
});

test('数字猜谜不暴露目标，严格范围及轮流猜测，正确结束', () => {
  let state = { ...numberDuel.init(), target: 73 };
  assert.equal('target' in numberDuel.view(state, 1), false);
  assert.deepEqual(numberDuel.view(state, 0).numberInput, { min:1,max:100,label:'提交猜测' });
  assert.strictEqual(numberDuel.play(state, 1, '73'), state);
  assert.strictEqual(numberDuel.play(state, 0, '1e2'), state);
  state = numberDuel.play(state, 0, '50');
  assert.equal(state.low, 51);
  assert.equal(numberDuel.view(state, 0).numberInput, undefined);
  state = numberDuel.play(state, 1, '75');
  assert.equal(state.high, 74);
  assert.strictEqual(numberDuel.play(state, 0, '75'), state);
  state = numberDuel.play(state, 0, '73');
  assert.equal(numberDuel.view(state, 0).winner, 0);
  assert.equal(numberDuel.view(state, 0).numberInput, undefined);
  assert.strictEqual(numberDuel.play(state, 1, '72'), state);
});
