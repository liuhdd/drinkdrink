import {DuelMatch,parseDuelCommand,type DuelSnapshot} from './games/match.ts';
import {duelGame} from './games/index.ts';
import { createOnline, inviteCode, joinOnline, Mailbox, PartyApiError, token } from './api.ts';
import { PeerLink } from './link.ts';
import { newPeer, offer, answer, description } from './rtc.ts';
import type { OfferCode, AnswerCode } from './pairing.ts';
import { PARTY_LIMIT, partyName, type PartyRoom, type PartySeat, type PartySignal } from '../shared/party-protocol.ts';
import type { Snapshot, Wire } from './wire.ts';

export type SessionEvents={changed:()=>void;message:(text:string)=>void;error:(text:string)=>void;closed:()=>void};
export type GuestSaved={roomId:string;seatId:string;token:string;name:string;code:string};
const SAVE='drinkdrink-party-guest-v1';
const DRAFT='drinkdrink-party-join-draft-v1';
export function savedGuest():GuestSaved|null{
  try{const value=JSON.parse(sessionStorage.getItem(SAVE)||'null') as GuestSaved|null;return value&&typeof value.roomId==='string'&&typeof value.seatId==='string'&&typeof value.token==='string'&&typeof value.name==='string'&&typeof value.code==='string'?value:null;}catch{return null;}
}
export function clearGuest():void{sessionStorage.removeItem(SAVE);}

export class HostSession {
  readonly role='host';
  readonly id:string;
  readonly code:string|null;
  readonly name:string;
  readonly mailbox:Mailbox|null;
  seats:PartySeat[];
  links=new Map<string,PeerLink>();
  private retired=new Map<string,Set<string>>();
  game='lobby';epoch=1;
  match:DuelMatch|null=null;
  private matchReady():boolean{return !!this.match&&this.links.get(this.match.opponent)?.connected()===true;}
  duelView():DuelSnapshot|null{return this.match?.view('host',this.matchReady())??null;}
  private matchConnectionChanged():void{if(this.match)void this.announce();}
  private nextSeq=new Map<string,number>();
  private viewSeq=0;
  pending:OfferCode|null=null;
  private pendingLink:PeerLink|null=null;
  private stopped=false;
  private readonly events:SessionEvents;
  constructor(id:string,name:string,code:string|null,mailbox:Mailbox|null,seats:PartySeat[],events:SessionEvents){
    this.id=id;this.name=name;this.code=code;this.mailbox=mailbox;this.seats=seats;this.events=events;
  }
  static async online(name:string,events:SessionEvents):Promise<HostSession>{
    const id=crypto.randomUUID(),code=inviteCode(),secret=token();
    const room=await createOnline(id,name,code,secret);
    const mailbox=new Mailbox({roomId:id,seatId:'host',token:secret});
    const host=new HostSession(id,name,code,mailbox,room.seats,events);
    mailbox.start(room=>host.syncRoom(room),signal=>host.signal(signal),error=>host.networkError(error),error=>host.events.error('信令处理失败：'+error.message));
    return host;
  }
  static offline(name:string,events:SessionEvents):HostSession{return new HostSession(crypto.randomUUID(),name,null,null,[{id:'host',name}],events);}
  private networkError(error:Error):void{
    if(error instanceof PartyApiError&&[403,404,410].includes(error.status)){this.events.error(error.message);this.stop(false);return;}
    // 信令离线不得中断已建立的局域网。 / Signaling loss must not interrupt an established direct link.
    for(const link of this.links.values())link.networkUnavailable();
    this.events.error('公网信令暂不可用；已建立的直连可继续。');
  }
  private syncRoom(room:PartyRoom):void{
    if(JSON.stringify(room.seats)!==JSON.stringify(this.seats)){
      this.seats=room.seats;this.events.changed();void this.announce();
    }
  }
  private createLink(seat:string,attempt:string):PeerLink{
    let link:PeerLink;
    link=new PeerLink(seat,attempt,this.mailbox,{
      changed:()=>{this.events.changed();if(this.links.get(seat)===link){if(this.match)this.matchConnectionChanged();else if(link.connected())void this.sendSnapshot(link);}},
      receive:wire=>this.receive(seat,link,wire),lost:()=>{this.events.changed();this.matchConnectionChanged();},error:err=>this.events.error(err.message)
    });
    return link;
  }
  private replaceLink(seat:string,attempt:string):PeerLink{
    const previous=this.links.get(seat);
    if(previous){
      let retired=this.retired.get(seat);if(!retired){retired=new Set();this.retired.set(seat,retired);}
      retired.add(previous.attempt);if(retired.size>32){const first=retired.values().next().value;if(first)retired.delete(first);}
      previous.stop();
    }
    const link=this.createLink(seat,attempt);this.links.set(seat,link);this.events.changed();this.matchConnectionChanged();return link;
  }
  async signal(signal:PartySignal):Promise<void>{
    if(!this.mailbox||this.stopped||signal.to!=='host'||!this.seats.some(s=>s.id===signal.from))return;
    if(this.retired.get(signal.from)?.has(signal.attempt))return;
    if(signal.kind==='offer'){
      const previous=this.links.get(signal.from);if(previous?.attempt===signal.attempt&&previous.route==='relay')return;
      const link=this.replaceLink(signal.from,signal.attempt);
      const pc=newPeer();link.attach(pc);
      const remote=description(JSON.parse(signal.payload),'offer');
      const local=await answer(pc,remote);
      if(this.links.get(signal.from)!==link)return;
      await this.mailbox.send(signal.from,signal.attempt,'answer',JSON.stringify(local));
    }else if(signal.kind==='fallback'){
      const current=this.links.get(signal.from);
      const link=current?.attempt===signal.attempt?current:this.replaceLink(signal.from,signal.attempt);
      await this.mailbox.send(signal.from,signal.attempt,'fallback-ready','');
      link.activateRelay();
    }else if(signal.kind==='relay'){
      const link=this.links.get(signal.from);if(link?.attempt===signal.attempt)link.receiveRelay(signal.payload);
    }else if(signal.kind==='leave'){
      const link=this.links.get(signal.from);if(link?.attempt===signal.attempt){link.stop();this.events.changed();this.matchConnectionChanged();}
    }
  }
  async makeOfflineOffer(seat:string|null):Promise<OfferCode>{
    if(this.mailbox)throw new Error('请在离线房间生成配对码');
    if(seat===null&&this.seats.length>=PARTY_LIMIT)throw new Error('房间已满');
    if(seat!==null&&(seat==='host'||!this.seats.some(s=>s.id===seat)||this.links.get(seat)?.connected()))throw new Error('请选择已断开的座位');
    this.pendingLink?.stop();this.pending=null;
    const id=seat??crypto.randomUUID(),attempt=crypto.randomUUID();
    const link=this.createLink(id,attempt);
    this.pendingLink=link;const pc=newPeer();link.attach(pc);link.attachChannel(pc.createDataChannel('drinkdrink-v1'));
    try{
      const local=await offer(pc);
      if(this.pendingLink!==link)throw new Error('配对已取消');
      this.pending={v:1,kind:'offer',room:this.id,seat:id,attempt,hostName:this.name,description:local};
      this.events.changed();return this.pending;
    }catch(error){link.stop();if(this.pendingLink===link)this.pendingLink=null;throw error;}
  }
  async acceptOffline(code:AnswerCode):Promise<void>{
    const pending=this.pending,link=this.pendingLink;
    if(!pending||!link||code.room!==this.id||code.seat!==pending.seat||code.attempt!==pending.attempt)throw new Error('应答码不属于当前邀请');
    const existing=this.seats.find(s=>s.id===code.seat);
    if(existing&&existing.name!==code.name||this.seats.some(s=>s.id!==code.seat&&s.name===code.name))throw new Error('昵称重复或不是原座位');
    if(!existing&&this.seats.length>=PARTY_LIMIT)throw new Error('房间已满');
    if(!link.pc)throw new Error('邀请已经失效');
    await link.pc.setRemoteDescription(code.description);
    if(!existing)this.seats=[...this.seats,{id:code.seat,name:code.name}];
    this.links.get(code.seat)?.stop();this.links.set(code.seat,link);
    this.pending=null;this.pendingLink=null;
    this.events.changed();await this.announce();
  }
  cancelOffer():void{this.pendingLink?.stop();this.pendingLink=null;this.pending=null;this.events.changed();}
  private async sendSnapshot(link:PeerLink):Promise<void>{
    if(!link.connected())return;
    try{await link.send({type:'snapshot',state:{game:this.game,epoch:this.epoch,seats:this.seats,nextSeq:this.nextSeq.get(link.seat)??1,...(this.match?{duel:this.match.view(link.seat,this.matchReady())}:{})}});}
    catch(error){this.events.error(error instanceof Error?error.message:'快照发送失败');}
  }
  private async announce():Promise<void>{await Promise.all([...this.links.values()].map(link=>this.sendSnapshot(link)));}
  async select(game:string,opponent?:string):Promise<void>{
    if(game==='lobby'||game==='network-demo')this.match=null;
    else {if(!duelGame(game)||!opponent||!this.seats.some(s=>s.id===opponent)||!this.links.get(opponent)?.connected())throw new Error('请选择一位已连接的对手');this.match=new DuelMatch(game,opponent);}
    this.epoch++;this.game=game;this.nextSeq.clear();this.viewSeq=0;this.events.changed();await this.announce();
  }
  async hostPlay(revision:number,action:string):Promise<void>{
    if(!this.match?.play('host',revision,action,this.matchReady()))throw new Error('当前操作无效，请根据最新棋局操作');
    this.events.changed();await this.announce();
  }
  private receive(seat:string,link:PeerLink,wire:Wire):void{
    if(this.links.get(seat)!==link||wire.type!=='command'||wire.epoch!==this.epoch||this.game==='lobby')return;
    const next=this.nextSeq.get(seat)??1;
    if(wire.seq!==next){void this.sendSnapshot(link);return;}
    this.nextSeq.set(seat,next+1);
    // 通信演示并非游戏规则。 / The echo is a transport demo, not a game implementation.
    if(this.game==='network-demo'){
      this.events.message('收到 '+(this.seats.find(s=>s.id===seat)?.name??'来宾')+'：'+wire.payload);
      void this.sendView(seat,wire.payload);
    }
    if(this.match){const command=parseDuelCommand(wire.payload);if(command&&this.match.play(seat,command.revision,command.action,this.matchReady())){this.events.changed();void this.announce();return;}}
    void this.sendSnapshot(link);
  }
  async sendView(seat:string,payload:string):Promise<void>{
    const link=this.links.get(seat);if(!link?.connected())return;
    try{await link.send({type:'view',epoch:this.epoch,seq:++this.viewSeq,payload});}
    catch(error){this.events.error(error instanceof Error?error.message:'发送失败');}
  }
  async close():Promise<void>{
    if(this.stopped)return;
    await Promise.all([...this.links.values()].map(link=>link.connected()?link.send({type:'close'}).catch(()=>{}):Promise.resolve()));
    if(this.mailbox)await this.mailbox.close().catch(()=>{this.events.error('公网房间关闭未确认，将自动到期');});
    this.stop(false);
  }
  stop(unload:boolean):void{
    if(this.stopped)return;this.stopped=true;
    if(unload)this.mailbox?.bestEffortClose();
    this.mailbox?.stop();this.pendingLink?.stop();for(const link of this.links.values())link.stop();this.events.closed();
  }
}

export class GuestSession {
  readonly role='guest';
  readonly id:string;readonly seat:string;readonly name:string;
  readonly mailbox:Mailbox|null;
  state:Snapshot|null=null;
  link:PeerLink|null=null;
  reply:AnswerCode|null=null;
  private timeout:number|null=null;
  private retry:number|null=null;
  private stopped=false;
  private awaiting=false;
  private switching=false;
  private pending=false;
  private synced=false;
  private lastViewSeq=0;
  private readonly events:SessionEvents;
  constructor(id:string,seat:string,name:string,mailbox:Mailbox|null,events:SessionEvents){this.id=id;this.seat=seat;this.name=name;this.mailbox=mailbox;this.events=events;}
  static async online(name:string,code:string,events:SessionEvents):Promise<GuestSession>{
    let draft:{seat:string;secret:string;name:string;code:string}|null=null;
    try{draft=JSON.parse(sessionStorage.getItem(DRAFT)||'null') as {seat:string;secret:string;name:string;code:string}|null;}catch{/* Invalid drafts are replaced. */}
    if(!draft||draft.name!==name||draft.code!==code)draft={seat:crypto.randomUUID(),secret:token(),name,code};
    const {seat,secret}=draft;sessionStorage.setItem(DRAFT,JSON.stringify(draft));
    const room=await joinOnline(seat,name,code,secret);sessionStorage.removeItem(DRAFT);
    const saved={roomId:room.id,seatId:seat,token:secret,name,code};sessionStorage.setItem(SAVE,JSON.stringify(saved));
    return GuestSession.resume(saved,events);
  }
  static resume(saved:GuestSaved,events:SessionEvents):GuestSession{
    const mailbox=new Mailbox({roomId:saved.roomId,seatId:saved.seatId,token:saved.token});
    const guest=new GuestSession(saved.roomId,saved.seatId,saved.name,mailbox,events);
    mailbox.start(()=>{},signal=>guest.signal(signal),error=>guest.networkError(error),error=>guest.events.error('信令处理失败：'+error.message));
    void guest.reconnect();return guest;
  }
  static async offline(code:OfferCode,name:string,events:SessionEvents):Promise<GuestSession>{
    const guest=new GuestSession(code.room,code.seat,name,null,events);
    const link=guest.makeLink(code.attempt);const pc=newPeer();link.attach(pc);
    try{
      const local=await answer(pc,code.description);
      guest.reply={v:1,kind:'answer',room:code.room,seat:code.seat,attempt:code.attempt,name,description:local};
      guest.timeout=window.setTimeout(()=>{if(!link.connected()){link.stop();guest.events.changed();guest.events.error('离线应答未建立连接，请重新生成配对码。');}},90_000);
      guest.events.changed();return guest;
    }catch(error){guest.stop();throw error;}
  }
  private makeLink(attempt:string):PeerLink{
    this.link?.stop();this.pending=false;this.synced=false;this.switching=false;
    let link:PeerLink;
    link=new PeerLink('host',attempt,this.mailbox,{
      changed:()=>{if(this.link!==link)return;if(link.connected()&&!this.switching){this.awaiting=false;this.reply=null;this.clearTimeout();}this.events.changed();},
      receive:wire=>{if(this.link===link)this.receive(wire);},
      lost:()=>{if(this.link===link){this.pending=false;this.events.changed();if(this.mailbox){if(this.awaiting&&!this.switching)void this.fallback(link);else if(!this.switching)this.scheduleReconnect();}else this.events.error('离线连接已断开，需与房主重新配对原座位');}},
      error:error=>this.events.error(error.message)
    });this.link=link;this.events.changed();return link;
  }
  async reconnect():Promise<void>{
    if(this.stopped||!this.mailbox||this.awaiting||this.link?.connected())return;
    this.awaiting=true;
    const link=this.makeLink(crypto.randomUUID());
    try{
      const pc=newPeer();link.attach(pc);link.attachChannel(pc.createDataChannel('drinkdrink-v1'));
      const local=await offer(pc);
      if(this.link!==link||this.switching)return;
      await this.mailbox.send('host',link.attempt,'offer',JSON.stringify(local));
      this.timeout=window.setTimeout(()=>void this.fallback(link),8500);
    }catch(error){this.events.error(error instanceof Error?error.message:'本地候选不可用');await this.fallback(link);}
  }
  private async fallback(link:PeerLink):Promise<void>{
    if(this.stopped||this.link!==link||link.connected()||!this.mailbox||this.switching)return;
    this.switching=true;this.clearTimeout();
    try{
      this.events.message('直连未建立，尝试公网中转…');
      await this.mailbox.send('host',link.attempt,'fallback','');
      this.timeout=window.setTimeout(()=>{this.switching=false;this.awaiting=false;link.stop();this.events.changed();this.events.error('等待公网中转超时');this.scheduleReconnect();},6500);
    }catch{this.switching=false;this.awaiting=false;link.stop();this.events.changed();this.events.error('公网不可用，等待网络恢复或重新离线配对');this.scheduleReconnect();}
  }
  private async signal(signal:PartySignal):Promise<void>{
    if(!this.link||signal.from!=='host'||signal.attempt!==this.link.attempt)return;
    const link=this.link;
    if(signal.kind==='answer'&&link.pc&&link.route!=='relay')await link.pc.setRemoteDescription(description(JSON.parse(signal.payload),'answer'));
    else if(signal.kind==='fallback-ready'&&this.switching){this.switching=false;this.awaiting=false;link.activateRelay();}
    else if(signal.kind==='relay')link.receiveRelay(signal.payload);
  }
  private networkError(error:Error):void{
    if(error instanceof PartyApiError&&[403,404,410].includes(error.status)){this.events.error(error.message);this.stop();return;}
    this.events.error(this.link?.route==='direct'?'公网信令离线，已建立的直连仍可用':'公网服务暂不可用，等待连接恢复');
    this.link?.networkUnavailable();
  }
  private scheduleReconnect():void{
    if(this.stopped||this.retry!==null||!this.mailbox)return;
    this.retry=window.setTimeout(()=>{this.retry=null;if(!this.link?.connected()){this.awaiting=false;void this.reconnect();}},2500);
  }
  private clearTimeout():void{if(this.timeout!==null){clearTimeout(this.timeout);this.timeout=null;}}
  private receive(wire:Wire):void{
    if(wire.type==='close'){this.stop();return;}
    if(wire.type==='snapshot'){
      if(!wire.state.seats.some(s=>s.id===this.seat))return;
      if(this.state&&wire.state.epoch<this.state.epoch)return;
      if(this.state?.epoch===wire.state.epoch&&(wire.state.nextSeq<this.state.nextSeq||(wire.state.duel?.revision??0)<(this.state.duel?.revision??0)))return;
      if(this.state?.epoch!==wire.state.epoch)this.lastViewSeq=0;
      const acknowledged=this.state?.epoch!==wire.state.epoch||!this.state||wire.state.nextSeq>this.state.nextSeq;
      this.state=wire.state;this.synced=true;if(acknowledged)this.pending=false;this.events.changed();
    }else if(wire.type==='view'&&this.state?.epoch===wire.epoch&&wire.seq>this.lastViewSeq){
      this.lastViewSeq=wire.seq;this.events.message('房主回传：'+wire.payload);
    }
  }
  async command(payload:string):Promise<void>{
    if(!this.synced||this.switching||this.pending||!this.link?.connected()||!this.state||this.state.game==='lobby')throw new Error('等待房间同步');
    this.pending=true;this.events.changed();
    try{await this.link.send({type:'command',epoch:this.state.epoch,seq:this.state.nextSeq,payload});}
    catch(error){this.pending=false;this.events.changed();throw error;}
  }
  canCommand():boolean{return this.synced&&!this.switching&&!this.pending&&!!this.link?.connected()&&!!this.state&&this.state.game!=='lobby';}
  leave():void{
    if(this.mailbox&&this.link)void this.mailbox.send('host',this.link.attempt,'leave','').catch(()=>{});
    this.stop();
  }
  stop():void{
    if(this.stopped)return;this.stopped=true;this.clearTimeout();if(this.retry!==null)clearTimeout(this.retry);
    this.link?.stop();this.mailbox?.stop();clearGuest();this.events.closed();
  }
}
