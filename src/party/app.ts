import QRCode from 'qrcode';
import { GuestSession, HostSession, savedGuest, clearGuest, type SessionEvents } from './session.ts';
import { inviteURL, pairURL, parsePair, isPartyPath } from './pairing.ts';
import { partyCode, partyName } from '../shared/party-protocol.ts';
import { Scanner } from './scanner.ts';

function element<T extends HTMLElement>(id:string):T{
  const node=document.getElementById(id);if(!node)throw new Error('界面缺少 '+id);return node as T;
}
const text=(id:string,value:string)=>{element(id).textContent=value;};
const visible=(id:string,value:boolean)=>{element(id).hidden=!value;};
const button=(id:string)=>element<HTMLButtonElement>(id);
const input=(id:string)=>element<HTMLInputElement|HTMLTextAreaElement>(id);
let session:HostSession|GuestSession|null=null;
let busy=false, counter=0, qrValue='', lastRoomEpoch=0;
const scanner=new Scanner();
function error(message:string):void{text('error',message);visible('error',true);}
function clearError():void{visible('error',false);text('error','');}
const events:SessionEvents={
  changed:()=>render(),
  message:message=>text('result',message),
  error,
  closed:()=>{session=null;qrValue='';visible('room',false);visible('invite',false);visible('entry',true);text('status','房间已结束或退出');}
};

function setBusy(value:boolean):void{
  busy=value;for(const id of ['create-online','create-offline','join','scan-entry','offline-invite','accept-answer','start-demo','back-lobby','reconnect','leave','cancel-offer'])button(id).disabled=value;
  if(!value)render();
}
async function action(work:()=>Promise<void>):Promise<void>{
  if(busy)return;clearError();setBusy(true);
  try{await work();}catch(caught){error(caught instanceof Error?caught.message:'操作失败');}
  finally{setBusy(false);}
}
async function displayQR(value:string,title:string,help:string,replyActions:boolean):Promise<void>{
  visible('invite',true);visible('reply-actions',replyActions);text('invite-title',title);text('invite-help',help);input('invite-text').value=value;
  if(qrValue===value)return;qrValue=value;
  try{await QRCode.toCanvas(element<HTMLCanvasElement>('qr'),value,{width:300,errorCorrectionLevel:'L',margin:3});visible('qr',true);}
  catch{visible('qr',false);error('连接信息过长，改用复制配对文本，仍可离线配对。');}
}
function clearQR():void{qrValue='';visible('invite',false);visible('reply-actions',false);}
function render():void{
  if(!session)return;
  visible('entry',false);visible('room',true);
  const s=session, host=s instanceof HostSession;
  const seats=host?s.seats:s.state?.seats??[{id:s.seat,name:s.name}];
  const game=host?s.game:s.state?.game??'lobby',epoch=host?s.epoch:s.state?.epoch??0;
  if(epoch!==lastRoomEpoch){lastRoomEpoch=epoch;text('result','');}
  text('room-title',game==='lobby'?'房间大厅':game==='network-demo'?'通讯测试':'对战中');
  text('count',seats.length+' / 8');
  element('members').replaceChildren(...seats.map(seat=>{
    const row=document.createElement('li'),name=document.createElement('span'),route=document.createElement('span');
    name.textContent=seat.name+(seat.id==='host'?' · 房主':'');
    route.textContent=host?(seat.id==='host'?'本机':s.links.get(seat.id)?.label??'等待连接'):(seat.id==='host'?s.link?.label??'等待连接':seat.id===s.seat?'本机':'房间成员');
    row.append(name,route);return row;
  }));
  visible('host-actions',host);visible('guest-actions',!host);
  if(host){
    text('status',s.mailbox?'在线房间 · 局域网优先':'离线房间 · 不用公网');
    visible('offline-invite',!s.mailbox);
    button('offline-invite').disabled=busy||s.seats.length>=8||s.pending!==null;
    button('start-demo').disabled=busy||![...s.links.values()].some(link=>link.connected());
    button('back-lobby').disabled=busy||s.game==='lobby';
    element('re-pair').replaceChildren(...(!s.mailbox?s.seats.filter(seat=>seat.id!=='host'&&!s.links.get(seat.id)?.connected()).map(seat=>{
      const b=document.createElement('button');b.className='secondary';b.textContent='重新配对 '+seat.name;b.disabled=busy||s.pending!==null;
      b.onclick=()=>void action(async()=>{const code=await s.makeOfflineOffer(seat.id);await displayQR(pairURL(location.origin,code),'重新配对','让原来宾扫描后回传应答码',true);});return b;
    }):[]));
    if(s.code)void displayQR(inviteURL(location.origin,s.code),'扫码邀请朋友','房间码：'+s.code.match(/.{1,4}/g)?.join('-')+'，同一个码可供多人加入。',false);
    else if(s.pending)void displayQR(pairURL(location.origin,s.pending),'离线邀请码','让来宾扫描，然后扫描他们的应答码。',true);
    else clearQR();
  }else{
    text('status',s.link?.label??'等待房主');
    if(s.reply)void displayQR(pairURL(location.origin,s.reply),'离线应答码','请让房主在当前页面扫描此码。',false);
    else clearQR();
    button('ping').disabled=busy||!s.canCommand();visible('ping',game==='network-demo');
    button('reconnect').disabled=busy||s.link?.connected()===true;visible('reconnect',!!s.mailbox);
  }
}
function nickname():string{return partyName(input('name').value);}
function enter(s:HostSession|GuestSession):void{session=s;lastRoomEpoch=0;render();}
function codeFrom(value:string):string{
  if(value.trim().startsWith('http')){
    const url=new URL(value);if(url.origin!==location.origin||!isPartyPath(url.pathname))throw new Error('请使用当前站点的房间码');
    return partyCode(new URLSearchParams(url.hash.slice(1)).get('join'));
  }
  return partyCode(value);
}
async function joinValue(value:string):Promise<void>{
  const name=nickname(),trimmed=value.trim();
  if(trimmed.includes('#pair=')){
    const pair=parsePair(location.origin,trimmed);
    if(pair.kind!=='offer')throw new Error('请在房主页面扫描应答码');
    clearGuest();
    enter(await GuestSession.offline(pair,name,events));
  }else{
    clearGuest();enter(await GuestSession.online(name,codeFrom(trimmed),events));
  }
}
async function acceptAnswer(value:string):Promise<void>{
  if(!(session instanceof HostSession))throw new Error('请先建离线房间');
  const pair=parsePair(location.origin,value.trim());if(pair.kind!=='answer')throw new Error('请扫描来宾生成的应答码');
  await session.acceptOffline(pair);input('answer-input').value='';clearQR();render();
}
function startScan(handle:(code:string)=>void):void{
  visible('camera',true);void scanner.start(element<HTMLVideoElement>('video'),value=>{visible('camera',false);handle(value);},message=>{text('scan-status',message);error(message);});
}
button('create-online').onclick=()=>void action(async()=>{clearGuest();try{enter(await HostSession.online(nickname(),events));}catch(caught){throw new Error('公网建房失败，可选择完全离线建房：'+(caught instanceof Error?caught.message:'网络不可用'));}});
button('create-offline').onclick=()=>void action(async()=>{clearGuest();enter(HostSession.offline(nickname(),events));});
button('join').onclick=()=>void action(async()=>{await joinValue(input('invite-input').value);});
button('scan-entry').onclick=()=>startScan(value=>{input('invite-input').value=value;void action(()=>joinValue(value));});
button('scan-answer').onclick=()=>startScan(value=>{input('answer-input').value=value;void action(()=>acceptAnswer(value));});
button('accept-answer').onclick=()=>void action(()=>acceptAnswer(input('answer-input').value));
button('camera-close').onclick=()=>{scanner.stop();element<HTMLVideoElement>('video').srcObject=null;visible('camera',false);};
button('offline-invite').onclick=()=>void action(async()=>{if(!(session instanceof HostSession))return;const value=await session.makeOfflineOffer(null);await displayQR(pairURL(location.origin,value),'离线邀请码','来宾扫码后，请扫描他们的应答码。',true);});
button('cancel-offer').onclick=()=>{if(session instanceof HostSession)session.cancelOffer();};
button('start-demo').onclick=()=>void action(async()=>{if(session instanceof HostSession)await session.select('network-demo');});
button('back-lobby').onclick=()=>void action(async()=>{if(session instanceof HostSession)await session.select('lobby');});
button('ping').onclick=()=>void action(async()=>{if(session instanceof GuestSession)await session.command(JSON.stringify({type:'ping',number:++counter}));});
button('reconnect').onclick=()=>void action(async()=>{if(session instanceof GuestSession)await session.reconnect();});
button('leave').onclick=()=>void action(async()=>{if(session instanceof HostSession)await session.close();else session?.leave();});
button('copy').onclick=()=>void action(async()=>{try{await navigator.clipboard.writeText(input('invite-text').value);text('invite-help','已复制内容');}catch{input('invite-text').select();error('浏览器不支持自动复制，请长按复制。');}});
window.addEventListener('pagehide',event=>{if(!event.persisted&&session instanceof HostSession)session.stop(true);scanner.stop();});

async function ready():Promise<void>{
  if(!('serviceWorker'in navigator)){text('offline-ready','当前浏览器不支持离线缓存');return;}
  try{
    await navigator.serviceWorker.register('/party/sw.js',{scope:'/party/'});
    await navigator.serviceWorker.ready;
    const verify=()=>{
      const worker=navigator.serviceWorker.controller;
      if(!worker){text('offline-ready','请等待离线资源准备');return;}
      const channel=new MessageChannel(),timer=setTimeout(()=>text('offline-ready','离线缓存尚未核实'),3000);
      channel.port1.onmessage=e=>{clearTimeout(timer);text('offline-ready',e.data===true?'✓ 离线就绪':'离线缓存不完整，请联网刷新');};
      worker.postMessage('check-cache',[channel.port2]);
    };
    navigator.serviceWorker.addEventListener('controllerchange',verify);verify();
  }catch{ text('offline-ready','离线资源准备失败，请联网刷新'); }
}
void ready();
function readFragment():boolean{
  const fragment=new URLSearchParams(location.hash.slice(1));
  if(!fragment.has('join')&&!fragment.has('pair'))return false;
  if(session){error('请先退出当前房间，再打开新的邀请');history.replaceState(null,'',location.pathname);return true;}
  try{
    if(fragment.has('join')){input('invite-input').value=partyCode(fragment.get('join'));text('status','已收到房间邀请，请填写昵称');}
    else{
      const pair=parsePair(location.origin,location.href);if(pair.kind!=='offer')throw new Error('请在房主页面扫描应答码');
      input('invite-input').value=pairURL(location.origin,pair);text('status','已收到离线邀请，请填写昵称');
    }
    history.replaceState(null,'',location.pathname);
  }catch(caught){error(caught instanceof Error?caught.message:'邀请码无效');}
  return true;
}
window.addEventListener('hashchange',()=>{readFragment();});
if(!readFragment()){
  const saved=savedGuest();if(saved){input('name').value=saved.name;enter(GuestSession.resume(saved,events));}
}
