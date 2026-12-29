import { directLabel } from './rtc.ts';
import type { Mailbox } from './api.ts';
import { parseWire, type Wire } from './wire.ts';
import { PARTY_MESSAGE_LIMIT } from '../shared/party-protocol.ts';

export type Route = 'connecting'|'direct'|'relay'|'disconnected';
export type LinkEvents = { changed:()=>void; receive:(wire:Wire)=>void; lost:()=>void; error:(error:Error)=>void };

// 统一游戏消息入口：直连和公网中转使用相同协议。 / Same wire protocol over either transport.
export class PeerLink {
  readonly seat:string;
  readonly attempt:string;
  route:Route='connecting';
  label='连接中…';
  pc:RTCPeerConnection|null=null;
  channel:RTCDataChannel|null=null;
  private stopped=false;
  private sendTail:Promise<void>=Promise.resolve();
  private queued=0;
  private lostTimer:number|null=null;
  private readonly events:LinkEvents;
  private readonly mailbox:Mailbox|null;
  constructor(seat:string,attempt:string,mailbox:Mailbox|null,events:LinkEvents){
    this.seat=seat;this.attempt=attempt;this.mailbox=mailbox;this.events=events;
  }
  attach(pc:RTCPeerConnection):void{
    this.pc=pc;
    pc.ondatachannel=event=>this.attachChannel(event.channel);
    pc.onconnectionstatechange=()=>{
      if(this.stopped||this.route==='relay'||this.pc!==pc)return;
      if(pc.connectionState==='disconnected'){
        if(this.lostTimer===null)this.lostTimer=window.setTimeout(()=>this.lost(),6000);
      }else if(pc.connectionState==='connected'){
        if(this.lostTimer!==null){clearTimeout(this.lostTimer);this.lostTimer=null;}
        if(this.route==='disconnected'&&this.channel?.readyState==='open')this.markDirect(this.channel);
      }else if(pc.connectionState==='failed'||pc.connectionState==='closed')this.lost();
    };
  }
  attachChannel(channel:RTCDataChannel):void{
    if(channel.label!=='drinkdrink-v1'||this.stopped){channel.close();return;}
    this.channel=channel;
    const opened=()=>this.markDirect(channel);
    channel.onopen=opened;
    channel.onclose=()=>{if(this.channel===channel&&this.route!=='relay')this.lost();};
    channel.onerror=()=>{if(this.channel===channel&&this.route!=='relay')this.lost();};
    channel.onmessage=event=>{
      if(this.stopped||this.route!=='direct'||this.channel!==channel||typeof event.data!=='string')return;
      this.receive(event.data);
    };
    if(channel.readyState==='open')opened();
  }
  private markDirect(channel:RTCDataChannel):void{
    if(this.stopped||this.route==='relay'||this.channel!==channel)return;
    this.route='direct';this.label='WebRTC 直连（路径待确认）';this.events.changed();
    if(this.pc)void directLabel(this.pc).then(label=>{if(!this.stopped&&this.route==='direct'){this.label=label;this.events.changed();}}).catch(()=>{});
  }
  networkUnavailable():void{
    if(this.stopped||this.route!=='relay')return;
    this.route='disconnected';this.label='公网中断，等待恢复';this.events.changed();this.events.lost();
  }
  activateRelay():void{
    if(this.stopped||!this.mailbox)throw new Error('公网中转不可用');
    this.route='relay';this.label='公网中转';this.closeRtc();this.events.changed();
  }
  receiveRelay(raw:string):void{if(!this.stopped&&this.route==='relay')this.receive(raw);}
  private receive(raw:string):void{try{this.events.receive(parseWire(raw));}catch(error){this.events.error(error instanceof Error?error:new Error('消息无效'));}}
  send(wire:Wire):Promise<void>{
    if(this.queued>=64)return Promise.reject(new Error('发送队列已满，请稍后同步'));
    this.queued++;
    const sent=this.sendTail.then(()=>this.transmit(wire));
    this.sendTail=sent.catch(()=>{});
    return sent.finally(()=>{this.queued--;});
  }
  private async transmit(wire:Wire):Promise<void>{
    if(this.stopped)throw new Error('连接已经关闭');
    const raw=JSON.stringify(wire);if(new TextEncoder().encode(raw).length>PARTY_MESSAGE_LIMIT)throw new Error('消息超过容量');
    if(this.route==='direct'&&this.channel?.readyState==='open'){
      if(this.channel.bufferedAmount>128_000)throw new Error('局域网发送队列拥塞，请等待同步');
      this.channel.send(raw);return;
    }
    if(this.route==='relay'&&this.mailbox){await this.mailbox.send(this.seat,this.attempt,'relay',raw);return;}
    throw new Error('尚未连接');
  }
  private lost():void{
    if(this.stopped||this.route==='relay'||this.route==='disconnected')return;
    this.route='disconnected';this.label='未连接，等待恢复';this.events.changed();this.events.lost();
  }
  private closeRtc():void{
    if(this.lostTimer!==null){clearTimeout(this.lostTimer);this.lostTimer=null;}
    const channel=this.channel,pc=this.pc;this.channel=null;this.pc=null;channel?.close();pc?.close();
  }
  stop():void{this.stopped=true;this.closeRtc();this.route='disconnected';}
  connected():boolean{return this.route==='direct'||this.route==='relay';}
}
