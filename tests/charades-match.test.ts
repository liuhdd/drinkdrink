import assert from 'node:assert/strict';
import { test } from 'node:test';
import { charadesMatchDeckApi } from '../src/server/charades.ts';
import { CHARADES_MATCH_CATEGORIES, decodeCharadesMatchDeck } from '../src/shared/charades.ts';
import { answerCharadesMatch, CHARADES_TURN_MS, createCharadesMatch, startCharadesTurn, tickCharadesMatch } from '../src/shared/charades-match.ts';

test('限时题包复用实际题库，只发所选类别，给两队同等题量且不重复', async () => {
  for (const category of CHARADES_MATCH_CATEGORIES) {
    const url = new URL('https://test.example/api/charades/match-deck');
    url.searchParams.set('category', category);
    const response = charadesMatchDeckApi(new Request(url));
    assert.equal(response.status, 200);
    const questions = decodeCharadesMatchDeck(await response.json(), category);
    const match = createCharadesMatch(questions);
    assert.ok(match.decks[0].length >= 30);
    assert.equal(match.decks[0].length, match.decks[1].length);
    assert.equal(new Set(match.decks.flat().map(question => question.id)).size, match.decks[0].length * 2);
    assert.ok(questions.every(question => question.category === category));
  }
  assert.equal(charadesMatchDeckApi(new Request('https://test.example/api/charades/match-deck?category=other')).status, 400);
  assert.equal(charadesMatchDeckApi(new Request('https://test.example/api/charades/match-deck', { method: 'POST' })).status, 405);
});

test('两队各自开始计时，跳过不扣分，过时或同题重复动作不计分', async () => {
  const url = new URL('https://test.example/api/charades/match-deck');
  url.searchParams.set('category', '成语');
  const response = charadesMatchDeckApi(new Request(url));
  const initial = createCharadesMatch(decodeCharadesMatchDeck(await response.json(), '成语'));
  const a = startCharadesTurn(initial, 0, 1000);
  assert.equal(a.deadline, 1000 + CHARADES_TURN_MS);
  const first = answerCharadesMatch(a, 0, 0, 'correct', 1500);
  assert.equal(answerCharadesMatch(first, 0, 0, 'correct', 1501), first);
  const second = answerCharadesMatch(first, 0, 1, 'skip', 1502);
  assert.deepEqual(second.scores, [1, 0]);
  const handoff = answerCharadesMatch(second, 0, 2, 'correct', a.deadline);
  assert.equal(handoff.phase, 'ready');
  assert.equal(handoff.team, 1);
  assert.equal(tickCharadesMatch(handoff, a.deadline * 2), handoff);
  const b = startCharadesTurn(handoff, 1, 200_000);
  assert.equal(b.deadline, 200_000 + CHARADES_TURN_MS);
  const scored = answerCharadesMatch(b, 1, 0, 'correct', 200_001);
  assert.equal(tickCharadesMatch(scored, b.deadline - 1), scored);
  const final = tickCharadesMatch(scored, b.deadline);
  assert.equal(final.phase, 'finished');
  assert.deepEqual(final.scores, [1, 1]);
});
