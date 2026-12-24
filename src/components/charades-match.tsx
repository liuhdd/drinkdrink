'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Clock3, Loader2, SkipForward, Trophy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { loadCharadesMatchDeck } from '@/client/charades';
import { CHARADES_MATCH_CATEGORIES, type CharadesMatchCategory } from '@/shared/charades';
import { answerCharadesMatch, CHARADES_TURN_MS, createCharadesMatch, startCharadesTurn, tickCharadesMatch, type CharadesMatch } from '@/shared/charades-match';

const categoryLabels = { 网络热梗: '热梗', 成语: '成语', 动作: '动作' } satisfies Record<CharadesMatchCategory, string>;
const teamNames = ['A 队', 'B 队'] as const;

export function CharadesMatchPanel({ onExit }: { onExit: () => void }) {
  const [category, setCategory] = useState<CharadesMatchCategory>('网络热梗');
  const [match, setMatch] = useState<CharadesMatch | null>(null);
  const [seconds, setSeconds] = useState(CHARADES_TURN_MS / 1000);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef<AbortController | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const phase = match?.phase;
  const deadline = match?.deadline;
  useEffect(() => {
    heading.current?.focus();
    return () => pending.current?.abort();
  }, []);
  useEffect(() => {
    if (phase !== 'playing' || deadline === undefined) return;
    const update = () => {
      const now = performance.now();
      setSeconds(Math.max(0, Math.ceil((deadline - now) / 1000)));
      if (now >= deadline) setMatch(previous => previous ? tickCharadesMatch(previous, now) : previous);
    };
    const timer = window.setInterval(update, 100);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [phase, deadline]);

  async function prepare() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true);
    setError(null);
    try {
      const questions = await loadCharadesMatchDeck(category, controller.signal);
      if (!controller.signal.aborted) setMatch(createCharadesMatch(questions));
    } catch (caught) {
      if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  function startTurn() {
    if (match?.phase !== 'ready') return;
    const { team } = match;
    const now = performance.now();
    setSeconds(CHARADES_TURN_MS / 1000);
    setMatch(previous => previous ? startCharadesTurn(previous, team, now) : previous);
  }

  function answer(result: 'correct' | 'skip') {
    if (match?.phase !== 'playing') return;
    const { team, index } = match;
    const now = performance.now();
    setMatch(previous => previous ? answerCharadesMatch(previous, team, index, result, now) : previous);
  }

  const question = match?.phase === 'playing' ? match.decks[match.team][match.index] : undefined;
  const winner = match && match.scores[0] !== match.scores[1] ? teamNames[match.scores[0] > match.scores[1] ? 0 : 1] : null;

  return <div id="charades-match" className="space-y-4 px-4 py-5 sm:px-7 sm:py-7">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 ref={heading} tabIndex={-1} className="flex items-center gap-2 font-semibold"><Clock3 aria-hidden="true" className="size-5 text-primary" />限时对抗</h3>
      <Button id="charades-match-exit" type="button" variant="ghost" onClick={onExit}>{match && match.phase !== 'finished' ? '退出对抗' : '返回自由猜词'}</Button>
    </div>
    {match === null ? <>
      <p className="text-sm text-muted-foreground">两队轮流玩，每队 60 秒。猜对得 1 分，跳过不扣分。</p>
      <fieldset disabled={loading}>
        <legend className="mb-2 text-sm font-medium">选择题包</legend>
        <div className="flex flex-wrap gap-2">
          {CHARADES_MATCH_CATEGORIES.map(value => <Button key={value} id={`charades-pack-${CHARADES_MATCH_CATEGORIES.indexOf(value)}`} type="button" aria-pressed={category === value} variant={category === value ? 'default' : 'outline'} onClick={() => { setCategory(value); setError(null); }}>{categoryLabels[value]}</Button>)}
        </div>
      </fieldset>
      {error && <p role="alert" className="break-words text-sm text-destructive">{error}</p>}
      <Button id="charades-match-prepare" type="button" className="h-12 w-full" disabled={loading} onClick={() => void prepare()}>{loading ? <><Loader2 className="animate-spin" aria-hidden="true" />正在加载题包…</> : error ? '重试加载题包' : '准备对抗'}</Button>
    </> : <>
      <div className="grid grid-cols-2 gap-2 text-center">
        {teamNames.map((name, index) => <div key={name} data-appearance-surface="secondary" className="rounded-xl bg-secondary/70 px-2 py-3">
          <p className="text-sm text-muted-foreground">{name}</p>
          <p id={`charades-match-score-${index}`} className="text-2xl font-bold tabular-nums">{match.scores[index]}</p>
        </div>)}
      </div>
      {match.phase === 'ready' ? <>
        <div className="rounded-xl bg-primary/10 p-4 text-center" role="status">
          <p className="font-semibold">{teamNames[match.team]}准备</p>
          <p className="mt-1 text-sm text-muted-foreground">{match.team === 0 ? '准备好后再开始计时。' : '把手机交给 B 队，准备好再开始。'}</p>
        </div>
        <Button id="charades-match-turn" type="button" className="h-12 w-full" onClick={startTurn}>开始{teamNames[match.team]}</Button>
      </> : match.phase === 'finished' ? <>
        <div id="charades-match-result" role="status" className="flex items-center justify-center gap-2 rounded-xl bg-primary/10 p-5 font-semibold">
          <Trophy aria-hidden="true" className="size-5 text-primary" />{winner ? `${winner}获胜` : '打成平手'}
        </div>
        <Button id="charades-match-rematch" type="button" className="h-12 w-full" onClick={() => setMatch(null)}>再来一局</Button>
      </> : <>
        <div className="flex items-center justify-between gap-2 text-sm">
          <span>{teamNames[match.team]}答题 · {categoryLabels[category]}</span>
          <time id="charades-match-timer" dateTime={`PT${seconds}S`} className="font-mono font-semibold tabular-nums" aria-label="剩余时间">{seconds} 秒</time>
        </div>
        <div data-appearance-surface="secondary" className="flex min-h-36 items-center justify-center rounded-xl bg-secondary/70 p-4 sm:min-h-52 sm:p-8">
          <p id="charades-match-question" data-question-id={question?.id} aria-live="polite" className="w-full break-words text-center text-3xl font-semibold leading-relaxed sm:text-5xl">{question?.text}</p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Button id="charades-match-skip" type="button" variant="outline" className="h-12" onClick={() => answer('skip')}><SkipForward aria-hidden="true" />跳过</Button>
          <Button id="charades-match-correct" type="button" className="h-12" onClick={() => answer('correct')}><Check aria-hidden="true" />猜对</Button>
        </div>
      </>}
    </>}
  </div>;
}
