import type { ExternalValue } from './types.ts';
import { arrayInput, required, integerInput, invalid, textInput, uuidInput } from './validation.ts';

export type CharadesCategory = '网络热梗' | '网络俚语' | '歇后语' | '成语' | '名词' | '动作' | '抽象词语';
export const CHARADES_MATCH_CATEGORIES = ['网络热梗', '成语', '动作'] as const;
export type CharadesMatchCategory = typeof CHARADES_MATCH_CATEGORIES[number];

export function isCharadesMatchCategory(value: string | null): value is CharadesMatchCategory {
  return value === '网络热梗' || value === '成语' || value === '动作';
}

export interface CharadesPrompt { id: string; text: string; category: CharadesCategory; }
export interface CharadesSnapshot { question: CharadesPrompt; revision: number; generation: string; round: number; drawn: number; total: number; }
export interface CharadesNextRequest { revision: number; generation: string; }

function categoryInput(value: ExternalValue, path: string): CharadesCategory {
  if (value !== '网络热梗' && value !== '网络俚语' && value !== '歇后语' && value !== '成语' && value !== '名词' && value !== '动作' && value !== '抽象词语') invalid(path, '有效题目类型', value);
  return value;
}

function promptInput(question: ExternalValue, path: string): CharadesPrompt {
  return { id: textInput(required(question, 'id', path), `${path}.id`, 80), text: textInput(required(question, 'text', path), `${path}.text`, 100), category: categoryInput(required(question, 'category', path), `${path}.category`) };
}

export function decodeCharadesMatchDeck(value: ExternalValue, category: CharadesMatchCategory): readonly CharadesPrompt[] {
  const questions = arrayInput(required(value, 'questions', 'response'), 'response.questions').map((item, index) => promptInput(item, `response.questions[${index}]`));
  if (questions.length < 2 || questions.some(question => question.category !== category) || new Set(questions.map(question => question.id)).size !== questions.length) {
    invalid('response.questions', '至少两道所选类型且不重复的题目', value);
  }
  return questions;
}

export function decodeCharadesSnapshot(value: ExternalValue): CharadesSnapshot {
  const question = required(value, 'question', 'response');
  const total = integerInput(required(value, 'total', 'response'), 'response.total', 1, Number.MAX_SAFE_INTEGER);
  return {
    question: promptInput(question, 'response.question'),
    revision: integerInput(required(value, 'revision', 'response'), 'response.revision', 1, Number.MAX_SAFE_INTEGER),
    generation: uuidInput(required(value, 'generation', 'response'), 'response.generation'),
    round: integerInput(required(value, 'round', 'response'), 'response.round', 1, Number.MAX_SAFE_INTEGER),
    drawn: integerInput(required(value, 'drawn', 'response'), 'response.drawn', 1, total),
    total,
  };
}

export function charadesNextRequestInput(value: ExternalValue): CharadesNextRequest {
  return { revision: integerInput(required(value, 'revision', 'request'), 'request.revision', 1, Number.MAX_SAFE_INTEGER), generation: uuidInput(required(value, 'generation', 'request'), 'request.generation') };
}
