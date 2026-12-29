// 只采集本机 ICE 候选，不配置外部 STUN/TURN。 / Gather host candidates without external ICE servers.
export type Description = {type:'offer'|'answer';sdp:string};
export function description(value:unknown,kind:'offer'|'answer'):Description {
  if(typeof value!=='object'||value===null||!('type' in value)||value.type!==kind||!('sdp' in value)||typeof value.sdp!=='string'||value.sdp.length>10_000||!value.sdp.startsWith('v=0'))throw new Error('连接描述无效');
  // 不接受音视频、外部服务器候选或其他数据通道之外的媒体。 / Only accept data-channel descriptions.
  const lines=value.sdp.split(/\r?\n/);
  if(lines.some(line=>line.startsWith('m=')&&!line.startsWith('m=application '))||lines.filter(line=>line.startsWith('m=application ')).length!==1)throw new Error('只允许游戏数据连接');
  if(lines.some(line=>line.startsWith('a=candidate:')&&!/\btyp host(?:\s|$)/.test(line)))throw new Error('离线协商只接受本机候选');
  return {type:kind,sdp:value.sdp};
}
export function newPeer():RTCPeerConnection { return new RTCPeerConnection({iceServers:[]}); }
export function gathered(pc:RTCPeerConnection):Promise<Description>{
  return new Promise((resolve,reject)=>{
    const finish=()=>{
      clearTimeout(timer);pc.removeEventListener('icegatheringstatechange',check);
      const local=pc.localDescription;
      if(!local||!local.sdp.includes('a=candidate:')){reject(new Error('未找到可用本地连接候选'));return;}
      try {resolve(description(local,local.type==='offer'?'offer':'answer'));}catch(error){reject(error);}
    };
    const check=()=>{if(pc.iceGatheringState==='complete')finish();};
    const timer=setTimeout(()=>{pc.removeEventListener('icegatheringstatechange',check);reject(new Error('本地连接候选收集超时'));},6000);
    pc.addEventListener('icegatheringstatechange',check);check();
  });
}
export async function offer(pc:RTCPeerConnection):Promise<Description>{
  await pc.setLocalDescription(await pc.createOffer());return gathered(pc);
}
export async function answer(pc:RTCPeerConnection,remote:Description):Promise<Description>{
  await pc.setRemoteDescription(remote);await pc.setLocalDescription(await pc.createAnswer());return gathered(pc);
}
type Stats = {id:string;type:string;state?:string;nominated?:boolean;selectedCandidatePairId?:string;localCandidateId?:string;remoteCandidateId?:string;candidateType?:string;address?:string};
function isPrivate(address:string|undefined):boolean{
  if(!address)return false;
  if(address.endsWith('.local')||address==='::1'||/^(fc|fd|fe80:)/i.test(address))return true;
  const parts=address.split('.').map(Number);
  return parts.length===4&&(parts[0]===10||parts[0]===127||parts[0]===192&&parts[1]===168||parts[0]===172&&parts[1]!==undefined&&parts[1]>=16&&parts[1]<=31||parts[0]===169&&parts[1]===254);
}
export async function directLabel(pc:RTCPeerConnection):Promise<string>{
  const report=await pc.getStats();const stats:Stats[]=[];
  report.forEach(value=>stats.push(value as Stats));
  const pairId=stats.find(s=>s.type==='transport'&&s.selectedCandidatePairId)?.selectedCandidatePairId;
  const pair=stats.find(s=>s.id===pairId)||stats.find(s=>s.type==='candidate-pair'&&s.nominated&&s.state==='succeeded');
  if(!pair)return 'WebRTC 直连（路径待确认）';
  const local=stats.find(s=>s.id===pair.localCandidateId),remote=stats.find(s=>s.id===pair.remoteCandidateId);
  if(local?.candidateType==='host'&&remote?.candidateType==='host'){
    return isPrivate(local.address)&&isPrivate(remote.address)?'局域网直连':'WebRTC 直连（本地候选）';
  }
  return 'WebRTC 直连（网段未验证）';
}
