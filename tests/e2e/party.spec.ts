import { test,expect,type Browser,type BrowserContext,type Page } from '@playwright/test';
import { networkInterfaces } from 'node:os';
import { readFileSync } from 'node:fs';

const url='http://127.0.0.1:4186/party/index.html';
async function open(browser:Browser,contexts:BrowserContext[]):Promise<Page>{
  const context=await browser.newContext({viewport:{width:390,height:844}});
  contexts.push(context);
  const page=await context.newPage();await page.goto(url);
  await expect(page.locator('#offline-ready')).toContainText('离线就绪',{timeout:15_000});
  return page;
}
async function enter(page:Page,name:string,button:string):Promise<void>{
  await page.locator('#name').fill(name);await page.locator(button).click();
}
async function invite(page:Page):Promise<string>{
  await expect(page.locator('#invite-text')).not.toHaveValue('',{timeout:15_000});
  return page.locator('#invite-text').inputValue();
}
async function hostCandidates(page:Page):Promise<boolean>{
  return page.evaluate(async()=>{
    const pc=new RTCPeerConnection({iceServers:[]});
    try{
      pc.createDataChannel('preflight');
      await pc.setLocalDescription(await pc.createOffer());
      if(pc.iceGatheringState!=='complete')await new Promise<void>(resolve=>{
        const timer=setTimeout(resolve,7000);
        pc.addEventListener('icegatheringstatechange',()=>{if(pc.iceGatheringState==='complete'){clearTimeout(timer);resolve();}});
      });
      return !!pc.localDescription?.sdp.includes('a=candidate:');
    }finally{pc.close();}
  });
}
function loopbackOnly():boolean{
  try{return !Object.values(networkInterfaces()).flat().some(iface=>iface&&!iface.internal);}
  catch(error){
    // A restricted Linux executor may deny getifaddrs while still exposing /proc/net/dev.
    if(process.platform!=='linux'||!(error instanceof Error)||!error.message.includes('uv_interface_addresses'))throw error;
    const names=readFileSync('/proc/net/dev','utf8').split('\n').filter(line=>line.includes(':')).map(line=>line.split(':')[0]?.trim());
    return names.length===1&&names[0]==='lo';
  }
}
async function requireLocalCandidates(page:Page):Promise<void>{
  const available=await hostCandidates(page);
  // 仅在执行环境只有回环且独立原生 API 也无法产生候选时跳过；真实 LAN 上无候选仍然失败。
  // Skip only when the environment has no network interface and native API independently has no ICE candidates.
  test.skip(loopbackOnly()&&!available,'执行环境只有回环，浏览器原生 ICE 未产生任何候选；需真实局域网验收');
  expect(available).toBeTruthy();
}
async function direct(page:Page):Promise<void>{
  await expect(page.locator('#status')).toContainText(/直连/, {timeout:25_000});
}
async function echo(host:Page,guest:Page):Promise<void>{
  await expect(host.locator('#start-demo')).toBeEnabled({timeout:25_000});
  await host.locator('#start-demo').click();
  await expect(guest.locator('#ping')).toBeEnabled({timeout:15_000});
  await guest.locator('#ping').click();
  await expect(guest.locator('#result')).toContainText('房主回传',{timeout:15_000});
}
test('单向扫码后 WebRTC 直连、同座重连、公网信令失联仍交换游戏消息',async({browser},testInfo)=>{
  test.setTimeout(80_000);
  const contexts:BrowserContext[]=[];
  try{
    const host=await open(browser,contexts),guest=await open(browser,contexts),other=await open(browser,contexts);
    await requireLocalCandidates(host);
    const errors:string[]=[];for(const p of [host,guest,other])p.on('pageerror',e=>errors.push(e.message));
    await enter(host,'房主','#create-online');
    const link=await invite(host);
    await guest.goto(link);await expect(guest.locator('#invite-input')).not.toHaveValue('');await enter(guest,'甲','#join');
    await direct(guest);
    await other.goto(link);await expect(other.locator('#invite-input')).not.toHaveValue('');await enter(other,'乙','#join');await direct(other);
    await expect(host.locator('#count')).toHaveText('3 / 8');
    await echo(host,guest);
    await expect(other.locator('#result')).not.toContainText('房主回传');
    await guest.reload();await direct(guest);
    await expect(guest.locator('#count')).toHaveText('3 / 8');
    await expect(host.locator('#count')).toHaveText('3 / 8');
    for(const context of contexts)await context.route('**/api/party/**',route=>route.abort());
    await guest.locator('#ping').click();
    await expect(guest.locator('#result')).toContainText('房主回传');
    await host.locator('#back-lobby').click();await expect(guest.locator('#room-title')).toHaveText('房间大厅');
    await echo(host,guest);
    await host.screenshot({path:testInfo.outputPath('online-host.png'),fullPage:true});
    await guest.screenshot({path:testInfo.outputPath('online-guest.png'),fullPage:true});
    await host.locator('#leave').click();
    await expect(guest.locator('#status')).toHaveText('房间已结束或退出',{timeout:15_000});
    expect(errors).toEqual([]);
  }finally{for(const context of contexts)await context.close();}
});
test('预缓存页面，HTTP 离线时双向配对码建立 WebRTC，离线原座位可重新配对',async({browser},testInfo)=>{
  test.setTimeout(90_000);
  const contexts:BrowserContext[]=[];
  try{
    const host=await open(browser,contexts),guest=await open(browser,contexts);
    await requireLocalCandidates(host);
    const api:string[]=[];for(const p of [host,guest])p.on('request',r=>{if(r.url().includes('/api/party/'))api.push(r.url());});
    for(const c of contexts)await c.setOffline(true);
    await host.reload();await guest.reload();
    await expect(host.locator('#offline-ready')).toContainText('离线就绪');await expect(guest.locator('#offline-ready')).toContainText('离线就绪');
    await enter(host,'房主','#create-offline');await host.locator('#offline-invite').click();
    const offer=await invite(host);await guest.goto(offer);await expect(guest.locator('#invite-input')).not.toHaveValue('');await enter(guest,'甲','#join');
    const answer=await invite(guest);
    await host.locator('#answer-input').fill(answer);await host.locator('#accept-answer').click();
    await direct(guest);await echo(host,guest);
    await host.screenshot({path:testInfo.outputPath('offline-host.png'),fullPage:true});
    await guest.screenshot({path:testInfo.outputPath('offline-guest.png'),fullPage:true});
    await guest.reload();
    await expect(host.locator('#re-pair button')).toBeVisible({timeout:25_000});
    await host.locator('#re-pair button').click();await guest.goto(await invite(host));await expect(guest.locator('#invite-input')).not.toHaveValue('');await enter(guest,'甲','#join');
    await host.locator('#answer-input').fill(await invite(guest));await host.locator('#accept-answer').click();
    await direct(guest);await expect(host.locator('#count')).toHaveText('2 / 8');
    await expect(guest.locator('#ping')).toBeEnabled();await guest.locator('#ping').click();await expect(guest.locator('#result')).toContainText('房主回传');
    expect(api).toEqual([]);
    await host.locator('#leave').click();await expect(guest.locator('#status')).toHaveText('房间已结束或退出');
  }finally{for(const context of contexts)await context.close();}
});
test('浏览器不可建立 WebRTC 时通过真实 HTTP/SQLite 服务降级，保持原座位和定向消息',async({browser})=>{
  test.setTimeout(70_000);
  const contexts:BrowserContext[]=[];
  try{
    const host=await open(browser,contexts),guest=await open(browser,contexts);
    // 模拟宿主浏览器完全不提供 WebRTC；fallback 本身使用真实 HTTP 和 SQLite，非假传输。
    await guest.addInitScript(()=>{Object.defineProperty(window,'RTCPeerConnection',{value:undefined,configurable:true});});
    await guest.reload();
    await enter(host,'房主','#create-online');await guest.goto(await invite(host));await expect(guest.locator('#invite-input')).not.toHaveValue('');await enter(guest,'甲','#join');
    await expect(guest.locator('#status')).toHaveText('公网中转',{timeout:25_000});
    await echo(host,guest);
    await guest.reload();
    await expect(guest.locator('#status')).toHaveText('公网中转',{timeout:25_000});
    await expect(guest.locator('#count')).toHaveText('2 / 8');
    await expect(guest.locator('#ping')).toBeEnabled();await guest.locator('#ping').click();await expect(guest.locator('#result')).toContainText('房主回传');
    await host.locator('#leave').click();await expect(guest.locator('#status')).toHaveText('房间已结束或退出');
  }finally{for(const context of contexts)await context.close();}
});

test('单向邀请链接可重复加入，自动选择可用路径，多人私有消息和换游戏独立于账本',async({browser},testInfo)=>{
  test.setTimeout(70_000);
  const contexts:BrowserContext[]=[];
  try{
    const host=await open(browser,contexts),guest=await open(browser,contexts),other=await open(browser,contexts);
    const ledgerWrites:string[]=[];
    for(const page of [host,guest,other])page.on('request',r=>{if(r.url().includes('/api/ledger')&&r.method()!=='GET')ledgerWrites.push(r.method());});
    await enter(host,'房主','#create-online');const url=await invite(host);
    await guest.goto(url);await expect(guest.locator('#invite-input')).not.toHaveValue('');await enter(guest,'甲','#join');
    await expect(guest.locator('#status')).toContainText(/直连|公网中转/,{timeout:25_000});
    await other.goto(url);await expect(other.locator('#invite-input')).not.toHaveValue('');await enter(other,'乙','#join');
    await expect(other.locator('#status')).toContainText(/直连|公网中转/,{timeout:25_000});
    await expect(host.locator('#count')).toHaveText('3 / 8');
    await echo(host,guest);await expect(other.locator('#result')).not.toContainText('房主回传');
    await other.locator('#ping').click();await expect(other.locator('#result')).toContainText('房主回传');
    await guest.reload();await expect(guest.locator('#status')).toContainText(/直连|公网中转/,{timeout:25_000});
    await expect(guest.locator('#count')).toHaveText('3 / 8');
    await host.locator('#back-lobby').click();await expect(guest.locator('#room-title')).toHaveText('房间大厅');
    await echo(host,guest);
    await host.screenshot({path:testInfo.outputPath('host.png'),fullPage:true});
    await guest.screenshot({path:testInfo.outputPath('guest.png'),fullPage:true});
    expect(ledgerWrites).toEqual([]);
    await host.locator('#leave').click();await expect(guest.locator('#status')).toHaveText('房间已结束或退出');await expect(other.locator('#status')).toHaveText('房间已结束或退出');
  }finally{for(const context of contexts)await context.close();}
});
test('主站首次访问预缓存联机页，断开 HTTP 后仍能打开页面并进入离线房间',async({browser})=>{
 const context=await browser.newContext({viewport:{width:390,height:844}});
 try{
  const page=await context.newPage();await page.goto('http://127.0.0.1:4186/');
  await expect(page.locator('#workspace')).toBeVisible();
  await page.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration('/party/'))?.active);
  await context.setOffline(true);const api:string[]=[];page.on('request',r=>{if(r.url().includes('/api/party/'))api.push(r.url());});
  await page.goto(url);await expect(page.locator('#offline-ready')).toContainText('离线就绪');
  await enter(page,'房主','#create-offline');await expect(page.locator('#status')).toContainText('离线房间');
  await expect(page.locator('#count')).toHaveText('1 / 8');
  await page.locator('#leave').click();await expect(page.locator('#status')).toHaveText('房间已结束或退出');expect(api).toEqual([]);
 }finally{await context.close();}
});
