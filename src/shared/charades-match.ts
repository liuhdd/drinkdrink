import type { CharadesPrompt } from './charades.ts';

export const CHARADES_TURN_MS = 60_000;
export type CharadesTeam = 0 | 1;
export interface CharadesMatch {
  readonly decks: readonly [readonly CharadesPrompt[], readonly CharadesPrompt[]];
  readonly scores: readonly [number, number];
  readonly team: CharadesTeam;
  readonly index: number;
  readonly phase: 'ready' | 'playing' | 'finished';
  readonly deadline: number;
}

export function createCharadesMatch(questions: readonly CharadesPrompt[]): CharadesMatch {
  const size = Math.floor(questions.length / 2);
  if (size === 0) throw new RangeError('两队各需要至少一道题');
  return { decks: [questions.slice(0, size), questions.slice(size, size * 2)], scores: [0, 0], team: 0, index: 0, phase: 'ready', deadline: 0 };
}

export function startCharadesTurn(match: CharadesMatch, team: CharadesTeam, now: number): CharadesMatch {
  if (match.phase !== 'ready' || match.team !== team) return match;
  return { ...match, phase: 'playing', deadline: now + CHARADES_TURN_MS };
}

function finishCharadesTurn(match: CharadesMatch): CharadesMatch {
  return match.team === 0
    ? { ...match, phase: 'ready', team: 1, index: 0, deadline: 0 }
    : { ...match, phase: 'finished', deadline: 0 };
}

export function tickCharadesMatch(match: CharadesMatch, now: number): CharadesMatch {
  return match.phase === 'playing' && now >= match.deadline ? finishCharadesTurn(match) : match;
}

export function answerCharadesMatch(match: CharadesMatch, team: CharadesTeam, index: number, answer: 'correct' | 'skip', now: number): CharadesMatch {
  if (match.phase !== 'playing' || match.team !== team || match.index !== index) return match;
  if (now >= match.deadline) return finishCharadesTurn(match);
  const points = answer === 'correct' ? 1 : 0;
  const scores = [match.scores[0] + (team === 0 ? points : 0), match.scores[1] + (team === 1 ? points : 0)] as const;
  const next = { ...match, scores, index: index + 1 };
  return next.index >= next.decks[team].length ? finishCharadesTurn(next) : next;
}
