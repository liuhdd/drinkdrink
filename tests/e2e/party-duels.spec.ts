import {test,expect,type Page,type BrowserContext} from '@playwright/test';
const url='http://127.0.0.1:4186/party/index.html';
type Action={player:0|1;action:string};
const names:Record<string,string>={'tic-tac-toe':'井字棋',gomoku:'五子棋','connect-four':'四子棋',reversi:'黑白棋','rock-paper-scissors':'猜拳',battleship:'海战',memory:'翻牌记忆','number-duel':'数字猜谜',nim:'取石子','dots-boxes':'点格成方'};
const done=/你赢了|对手获胜|对手赢了|平局/;
async function pick(page:Page,action:string):Promise<void>{
 const b=page.locator('#duel button[data-action='+JSON.stringify(action)+']');await expect(b).toBeEnabled({timeout:15_000});await b.click();
}
async function move(pages:[Page,Page],move:Action):Promise<void>{
 const page=pages[move.player],before=Number(await page.locator('#duel').getAttribute('data-revision'));
 await pick(page,move.action);
 for(const p of pages)await expect(p.locator('#duel')).toHaveAttribute('data-revision',String(before+1),{timeout:15_000});
}
function alternating(actions:string[]):Action[]{return actions.map((action,i)=>({player:i%2 as 0|1,action}));}
function sanitize(value:unknown):unknown {
 if(typeof value==='string'){
  if(value.startsWith('{')){try{return sanitize(JSON.parse(value));}catch{/* ordinary text */}}
  return value.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,'[id]').replace(/[0-9a-f]{64}/gi,'[redacted]');
 }
 if(Array.isArray(value))return value.map(sanitize);
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,k==='token'?'[redacted]':sanitize(v)]));
 return value;
}
test.describe.configure({mode:'parallel'});
for(const [id,title] of Object.entries(names))test(title+'：双独立浏览器真实组局、完整结算',async({browser},info)=>{
 test.setTimeout(240_000);
 const contexts:BrowserContext[]=[];
 try{
  for(let i=0;i<2;i++)contexts.push(await browser.newContext({viewport:{width:390,height:844}}));
  const host=await contexts[0]!.newPage(),guest=await contexts[1]!.newPage(),pages:[Page,Page]=[host,guest];
  // Force the existing public fallback so the test validates actual HTTP/SQLite even on loopback-only CI.
  await guest.addInitScript(()=>Object.defineProperty(window,'RTCPeerConnection',{value:undefined,configurable:true}));
  const errors:string[]=[];for(const page of pages)page.on('pageerror',e=>errors.push(e.message));
  let requestEvidence:unknown, responseEvidence:unknown;
  if(id==='tic-tac-toe'){
   guest.on('response',async res=>{
    try{if(res.url().includes('/api/party/')&&res.url().endsWith('/send')){
     const req=res.request().postDataJSON() as {kind?:string;payload?:string};
     if(req.kind==='relay'&&req.payload&&JSON.parse(req.payload).type==='command'&&JSON.parse(JSON.parse(req.payload).payload).revision===1)requestEvidence=sanitize({method:'POST',path:'/api/party/rooms/[id]/send',request:req,status:res.status(),response:await res.json()});
    }else if(res.url().endsWith('/inbox')){const data=await res.json() as {messages:{kind:string;payload:string}[]};const signal=data.messages.find(m=>m.kind==='relay'&&JSON.parse(m.payload).type==='snapshot'&&JSON.parse(m.payload).state.duel?.revision===2);if(signal)responseEvidence=sanitize({method:'GET',path:'/api/party/rooms/[id]/inbox',status:res.status(),response:{messages:[signal]}});}}catch{/* unrelated poll/closed request */}
   });
  }
  await host.goto(url);await guest.goto(url);
  await host.locator('#name').fill('房主');await host.locator('#create-online').click();
  await expect(host.locator('#invite-text')).not.toHaveValue('');
  await guest.goto(await host.locator('#invite-text').inputValue());
  await guest.locator('#name').fill('来宾');await guest.locator('#join').click();
  await expect(guest.locator('#status')).toHaveText('公网中转',{timeout:25_000});
  const card=host.locator('#game-cards [data-game='+JSON.stringify(id)+']');await expect(card).toBeEnabled({timeout:25_000});
  if(id==='tic-tac-toe')await host.locator('#game-picker').screenshot({path:info.outputPath('catalog.png')});
  await card.click();for(const page of pages){await expect(page.locator('#duel-title')).toHaveText(title);await expect(page.locator('#duel')).toHaveAttribute('data-revision','0');}
  await host.locator('#room').screenshot({path:info.outputPath('start.png')});
  if(id==='tic-tac-toe'){
   await move(pages,{player:0,action:'place:0'});await move(pages,{player:1,action:'place:3'});
   await guest.reload();await expect(guest.locator('#status')).toHaveText('公网中转',{timeout:25_000});await expect(guest.locator('#duel')).toHaveAttribute('data-revision','2');await expect(host.locator('#duel')).toHaveAttribute('data-revision','2');
   for(const m of [{player:0,action:'place:1'},{player:1,action:'place:4'},{player:0,action:'place:2'}] as Action[])await move(pages,m);
  }else if(id==='gomoku'){
   for(const m of alternating(['place:0','place:9','place:1','place:10','place:2','place:11','place:3','place:12','place:4']))await move(pages,m);
  }else if(id==='connect-four'){
   for(const m of alternating(['drop:0','drop:1','drop:0','drop:1','drop:0','drop:1','drop:0']))await move(pages,m);
  }else if(id==='rock-paper-scissors'){
   for(let round=0;round<2;round++){
    const before=Number(await host.locator('#duel').getAttribute('data-revision'));
    await Promise.all([pick(host,'rock'),pick(guest,'scissors')]);
    for(const p of pages)await expect(p.locator('#duel')).toHaveAttribute('data-revision',String(before+2),{timeout:15_000});
   }
  }else if(id==='nim'){
   for(const m of alternating(['0:3','1:3','1:2','2:3','2:3','2:1']))await move(pages,m);
  }else if(id==='battleship'){
   // Each own fleet remains private in its respective browser. Test chooses coordinates by reading each seat's actual view.
   const fleet=await guest.locator('#duel-details').innerText();const cells=[...fleet.matchAll(/[A-E][1-5]/g)].map(m=>(Number(m[0][1])-1)*5+m[0].charCodeAt(0)-65);
   expect(cells).toHaveLength(3);
   for(let i=0;i<3;i++){await move(pages,{player:0,action:String(cells[i])});if(i<2)await move(pages,{player:1,action:String(i)});}
  }else if(id==='number-duel'){
   for(let i=0;i<8;i++){
    if(done.test(await host.locator('#duel-status').innerText()))break;
    const page=pages[i%2 as 0|1],field=page.locator('#duel-input');await expect(field).toBeVisible();
    const before=Number(await page.locator('#duel').getAttribute('data-revision'));const n=Math.floor((Number(await field.getAttribute('min'))+Number(await field.getAttribute('max')))/2);
    await field.fill(String(n));await page.locator('#duel-submit').click();for(const p of pages)await expect(p.locator('#duel')).toHaveAttribute('data-revision',String(before+1),{timeout:15_000});
   }
  }else{
   const memory=new Map<number,string>();
   for(let i=0;i<100;i++){
    if(done.test(await host.locator('#duel-status').innerText()))break;
    const enabled=host.locator('#duel button[data-action]:enabled');
    const player=await enabled.count()>0?0:1;const page=pages[player];
    const buttons=await page.locator('#duel-board button').evaluateAll(bs=>bs.map((b,j)=>({j,label:b.textContent??'',enabled:!(b as HTMLButtonElement).disabled,action:(b as HTMLElement).dataset.action??''})));
    let action:string|undefined;
    if(id==='memory'){
      for(const cell of buttons)if(cell.label!=='?')memory.set(cell.j,cell.label);
      const avail=buttons.filter(b=>b.enabled), open=buttons.filter(b=>!b.enabled&&b.label!=='?'&&!b.action);
      const first=avail.find(b=>open.some(o=>memory.get(b.j)===o.label));
      const pair=avail.find(b=>avail.some(c=>c.j!==b.j&&memory.has(b.j)&&memory.get(c.j)===memory.get(b.j)));
      action=(first??pair??avail.find(b=>!memory.has(b.j))??avail[0])?.action;
    }else action=buttons.find(b=>b.enabled)?.action;
    expect(action).toBeTruthy();await move(pages,{player,action:action!});
   }
  }
  for(const p of pages)await expect(p.locator('#duel-status')).toHaveText(done,{timeout:15_000});
  await host.locator('#room').screenshot({path:info.outputPath('host-result.png')});
  await guest.locator('#room').screenshot({path:info.outputPath('guest-result.png')});
  if(id==='tic-tac-toe'){
   expect(requestEvidence).toBeTruthy();expect(responseEvidence).toBeTruthy();
   const evidence=await contexts[0]!.newPage();await evidence.setViewportSize({width:1000,height:1000});
   await evidence.setContent('<meta charset="utf-8"><style>body{font:16px system-ui;padding:28px;background:#fff5e8;color:#402e23}pre{white-space:pre-wrap;word-break:break-all;background:white;border:1px solid #dfcab8;padding:18px;border-radius:10px;font-size:13px}</style><h1>真实 HTTP 验证 · 井字棋</h1><p>Playwright 捕获的请求与响应，凭证和随机 ID 已脱敏。信箱通道使用实际 HTTP / SQLite。</p><h2>来宾提交落子：请求与响应</h2><pre id="req"></pre><h2>来宾读取最新私有快照：响应节选（相关消息，棋盘仅保留格子标签）</h2><pre id="res"></pre>');
   await evidence.locator('#req').evaluate((el,value)=>el.textContent=JSON.stringify(value,null,2),requestEvidence);
   await evidence.locator('#res').evaluate((el,value)=>{const v=value as {response:{messages:{payload:{state:{duel:{view:{cells:unknown[]}}}}}[]}}; const cells=v.response.messages[0]?.payload.state.duel.view.cells;if(cells)v.response.messages[0]!.payload.state.duel.view.cells=cells.map(c=>(c as {label:string}).label);el.textContent=JSON.stringify(v,null,2);},responseEvidence);
   await evidence.screenshot({path:info.outputPath('api.png'),fullPage:true});
   await host.locator('#rematch').click();for(const page of pages)await expect(page.locator('#duel')).toHaveAttribute('data-revision','0');
   await host.locator('#back-lobby').click();await expect(guest.locator('#room-title')).toHaveText('房间大厅');
   await host.locator('#game-cards [data-game="gomoku"]').click();await expect(guest.locator('#duel-title')).toHaveText('五子棋');
  }
  await host.locator('#leave').click();await expect(guest.locator('#status')).toHaveText('房间已结束或退出',{timeout:15_000});
  expect(errors).toEqual([]);
 }finally{for(const context of contexts)await context.close();}
});
