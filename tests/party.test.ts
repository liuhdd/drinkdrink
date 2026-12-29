import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID, randomBytes } from 'node:crypto';
import { applyMigrations,sqliteAdapter } from '../scripts/sqlite.ts';
import { partyApi,cleanupPartyRooms } from '../src/server/party.ts';
import { PARTY_TTL } from '../src/shared/party-protocol.ts';
const secret=()=>randomBytes(32).toString('hex');
const origin='https://example.test';
function call(db:ReturnType<typeof sqliteAdapter>,path:string,body:object|null,token:string|null){
  return partyApi(new Request(origin+'/api/party/'+path,{method:body===null?'GET':'POST',headers:{...(body===null?{}:{Origin:origin,'Content-Type':'application/json'}),...(token?{Authorization:'Bearer '+token}:{})},...(body===null?{}:{body:JSON.stringify(body)})}),db);
}
test('通用房间独立凭证、并发入座、定向信令、幂等中转和清理',async()=>{
  const sqlite=new DatabaseSync(':memory:');applyMigrations(sqlite);const db=sqliteAdapter(sqlite);
  try{
    const id=randomUUID(),code='ABCD2345EFGH',hostToken=secret(),a={id:randomUUID(),token:secret(),name:'甲',code},b={id:randomUUID(),token:secret(),name:'乙',code};
    const create={id,code,token:hostToken,name:'房主'};
    assert.equal((await call(db,'create',create,null)).status,201);
    assert.equal((await call(db,'create',create,null)).status,200);
    const [first,second]=await Promise.all([call(db,'join',a,null),call(db,'join',b,null)]);
    assert.equal(first.status,200);assert.equal(second.status,200);
    assert.equal((await call(db,'join',a,null)).status,200);
    const root='rooms/'+id+'/';
    const hostInbox=await (await call(db,root+'inbox',null,hostToken)).json();
    assert.equal(hostInbox.room.seats.length,3);
    const serialized=JSON.stringify(hostInbox);
    assert.ok(!serialized.includes(hostToken)&&!serialized.includes(a.token)&&!serialized.includes(code)&&!serialized.includes('credentials'));
    assert.equal((await call(db,root+'inbox',null,secret())).status,403);
    const signal={id:randomUUID(),to:'host',attempt:randomUUID(),kind:'offer',payload:'offer'};
    assert.equal((await call(db,root+'send',signal,a.token)).status,200);
    assert.equal((await call(db,root+'send',signal,a.token)).status,200);
    assert.equal((await call(db,root+'send',{...signal,payload:'changed'},a.token)).status,409);
    assert.equal((await call(db,root+'send',{...signal,id:randomUUID(),to:b.id},a.token)).status,403);
    const received=await (await call(db,root+'inbox',null,hostToken)).json();
    assert.equal(received.messages.length,1);assert.equal(received.messages[0].from,a.id);
    const relay={id:randomUUID(),to:a.id,attempt:signal.attempt,kind:'relay',payload:'private-view'};
    assert.equal((await call(db,root+'send',relay,hostToken)).status,200);
    assert.equal((await (await call(db,root+'inbox',null,b.token)).json()).messages.length,0);
    const privateInbox=await (await call(db,root+'inbox',null,a.token)).json();
    assert.equal(privateInbox.messages[0].payload,'private-view');
    assert.equal((await call(db,root+'ack',{seq:privateInbox.messages[0].seq},b.token)).status,200);
    assert.equal((await (await call(db,root+'inbox',null,a.token)).json()).messages.length,1);
    await call(db,root+'ack',{seq:privateInbox.messages[0].seq},a.token);
    assert.equal((await (await call(db,root+'inbox',null,a.token)).json()).messages.length,0);
    const remaining=await Promise.all(Array.from({length:6},(_,i)=>call(db,'join',{code,name:'客人'+i,id:randomUUID(),token:secret()},null)));
    assert.equal(remaining.filter(r=>r.status===200).length,5);assert.equal(remaining.filter(r=>r.status===409).length,1);
    assert.equal((await call(db,root+'close',{},a.token)).status,403);
    assert.equal((await call(db,root+'close',{},hostToken)).status,200);
    assert.equal((await call(db,root+'inbox',null,a.token)).status,410);
    await cleanupPartyRooms(db,Date.now()+PARTY_TTL);
    assert.equal(sqlite.prepare('SELECT count(*) AS n FROM party_rooms').get()?.n,0);
    assert.equal(sqlite.prepare('SELECT count(*) AS n FROM party_messages').get()?.n,0);
    assert.equal(sqlite.prepare('SELECT count(*) AS n FROM device_ledgers').get()?.n,0);
  }finally{sqlite.close();}
});
test('跨站和过量消息拒绝，不包含请求凭证',async()=>{
 const sqlite=new DatabaseSync(':memory:');applyMigrations(sqlite);const db=sqliteAdapter(sqlite);
 try{
   const data={id:randomUUID(),code:'ABCD2345EFGH',token:secret(),name:'房主'};
   const cross=await partyApi(new Request(origin+'/api/party/create',{method:'POST',headers:{Origin:'https://evil.test','Content-Type':'application/json'},body:JSON.stringify(data)}),db);
   assert.equal(cross.status,403);
   assert.ok(!(await cross.text()).includes(data.token));
   assert.equal((await call(db,'create',data,null)).status,201);
   const guest={id:randomUUID(),name:'甲',token:secret(),code:data.code};
   await call(db,'join',guest,null);
   const msg={to:'host',id:randomUUID(),attempt:randomUUID(),kind:'relay',payload:'a'.repeat(13_000)};
   const response=await call(db,'rooms/'+data.id+'/send',msg,guest.token);
   assert.equal(response.status,400);assert.ok(!(await response.text()).includes(guest.token));
 }finally{sqlite.close();}
});

import QRCode from 'qrcode';
import jsQR from 'jsqr';
import {pairURL,parsePair,type OfferCode,type AnswerCode} from '../src/party/pairing.ts';
// 测试真实 QR 编码/解码与协议，不把合成 SDP 当作真实联机成功。 / Test real QR codec, not an actual peer connection.
test('离线邀请与应答二维码可独立解码并严格绑定房间与配对',async()=>{
  const sdp='v=0\r\no=- 123456789 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\nc=IN IP4 0.0.0.0\r\na=ice-ufrag:abcd\r\na=ice-pwd:synthetic-test-credential\r\na=candidate:1 1 udp 2122260223 192.168.1.8 34567 typ host\r\na=end-of-candidates\r\na=sctp-port:5000\r\n';
  const base={v:1 as const,room:randomUUID(),seat:randomUUID(),attempt:randomUUID()};
  const offered:OfferCode={...base,kind:'offer',hostName:'测试房主',description:{type:'offer',sdp}};
  const answered:AnswerCode={...base,kind:'answer',name:'测试来宾',description:{type:'answer',sdp}};
  for(const value of [offered,answered]){
    const url=pairURL(origin,value), qr=QRCode.create(url,{errorCorrectionLevel:'L'}),size=qr.modules.size,mult=4,dimension=(size+8)*mult;
    const pixels=new Uint8ClampedArray(dimension*dimension*4).fill(255);
    for(let r=0;r<size;r++)for(let c=0;c<size;c++)if(qr.modules.get(r,c)){
      for(let y=0;y<mult;y++)for(let x=0;x<mult;x++){
        const i=((r*mult+y+4*mult)*dimension+c*mult+x+4*mult)*4;pixels[i]=0;pixels[i+1]=0;pixels[i+2]=0;
      }
    }
    const decoded=jsQR(pixels,dimension,dimension);
    assert.equal(decoded?.data,url);assert.deepEqual(parsePair(origin,decoded!.data),value);
    assert.throws(()=>parsePair('https://other.test',url));
  }
  const audio={...offered,description:{type:'offer' as const,sdp:sdp+'m=audio 9 UDP/TLS/RTP/SAVPF 111\r\n'}};
  assert.throws(()=>parsePair(origin,pairURL(origin,audio)));
  const relay={...offered,description:{type:'offer' as const,sdp:sdp.replace('typ host','typ relay')}};
  assert.throws(()=>parsePair(origin,pairURL(origin,relay)));
});
