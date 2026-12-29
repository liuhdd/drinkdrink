'use client';

import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CardFlow } from './card-flow';
import { DiceTool } from './dice-tool';
import { CharadesTool } from './charades-tool';
import { GuandanTool } from './guandan-tool';

const tools = [
  { id: 'dice', name: '摇骰子', image: '/design/tools/dice.png', component: DiceTool },
  { id: 'guandan', name: '掼蛋', image: '/design/tools/guandan.svg', component: GuandanTool },
  { id: 'charades', name: '你比划我猜', image: '/design/tools/charades.png', component: CharadesTool },
] as const;
type Tool = typeof tools[number];

export function DrinkingTools() {
  const [selected, setSelected] = useState<Tool | null>(null);
  useEffect(() => { if (new URLSearchParams(window.location.search).get('tool') === 'guandan-room' || new URLSearchParams(window.location.hash.slice(1)).has('guandan-room')) setSelected(tools[1]); }, []);
  const [previous, setPrevious] = useState<Tool['id'] | null>(null);
  useEffect(() => {
    if (selected) document.getElementById(`${selected.id}-title`)?.focus();
    else if (previous) document.getElementById(`tool-${previous}`)?.focus();
  }, [selected, previous]);
  return <section data-appearance-region={selected === null ? 'tools' : undefined} className="mx-auto max-w-4xl pb-6" aria-label="喝酒工具">
    {selected === null ? <>
      <h1 id="tools-title" className="app-view mb-4 text-2xl font-extrabold tracking-[-0.03em]">喝酒工具</h1>
      <CardFlow id="tools-list" className="app-view card-flow--tools">{tools.map(tool => <Button id={`tool-${tool.id}`} key={tool.id} data-appearance-surface="card" data-appearance-hover="accent" type="button" variant="outline" className="surface-card card-control group h-auto min-w-0 flex-col items-stretch justify-start gap-0 whitespace-normal p-3 text-left sm:p-5" onClick={() => { setPrevious(tool.id); setSelected(tool); }}>
        <span className="tool-card-art relative block overflow-hidden rounded-md bg-secondary/55"><img src={tool.image} alt="" width={112} height={88} className="tool-card-image w-full object-contain" /><span className="absolute top-2 right-2 flex size-6 shrink-0 items-center justify-center rounded-full text-primary"><ArrowRight aria-hidden="true" className="size-3.5" /></span></span>
        <span className="mt-3 min-w-0 text-base font-semibold leading-6">{tool.name}</span>
      </Button>)}
      <Button asChild id="tool-party" data-appearance-surface="card" data-appearance-hover="accent" variant="outline" className="surface-card card-control group h-auto min-w-0 flex-col items-stretch justify-start gap-0 whitespace-normal p-3 text-left sm:p-5">
        <a href="/party/index.html">
          <span className="tool-card-art relative flex aspect-[112/88] items-center justify-center overflow-hidden rounded-md bg-secondary/55"><Users aria-hidden="true" className="size-12 text-primary" /><span className="absolute top-2 right-2 flex size-6 shrink-0 items-center justify-center rounded-full text-primary"><ArrowRight aria-hidden="true" className="size-3.5" /></span></span>
          <span className="mt-3 min-w-0 text-base font-semibold leading-6">面对面对战</span>
        </a>
      </Button></CardFlow>
    </> : <>
      <selected.component back={<Button id="tools-back" type="button" variant="ghost" size="icon" className="shrink-0 text-muted-foreground" aria-label="全部工具" title="全部工具" onClick={() => setSelected(null)}><ArrowLeft aria-hidden="true" /></Button>} />
    </>}
  </section>;
}
