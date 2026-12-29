import type { ExternalValue, LedgerDatabase } from '../shared/types.ts';
import { PARTY_LIMIT, PARTY_TTL, PARTY_MAILBOX_LIMIT, partyCode, partyToken, partyName, partySeatId, partyKind, partyPayload, parsePartyRoom, parsePartySignal, type PartyRoom, type PartySignal } from '../shared/party-protocol.ts';
import { arrayInput, integerInput, required, uuidInput } from '../shared/validation.ts';
import { field } from '../shared/values.ts';
import { isProblem } from '../shared/errors.ts';
import { roomDatabase } from './guandan-room-database.ts';

type StoredParty = PartyRoom & { credentials: { id: string; hash: string }[] };
type PartyRow = { room: StoredParty; version: number; inviteHash: string };
function fail(status: number, code: string, message: string): never {
  throw Object.assign(new Error(message), { name: 'PartyError', status, code });
}
function json(value: object, status: number): Response {
  return Response.json(value, {status,headers:{'Cache-Control':'private, no-store',Vary:'Authorization'}});
}
async function hash(value: string): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(byte=>byte.toString(16).padStart(2,'0')).join('');
}
function stored(input: ExternalValue): StoredParty {
  const parsed = parsePartyRoom(input);
  const credentials = arrayInput(required(input,'credentials','stored room'),'credentials').map(credential=>({
    id:partySeatId(required(credential,'id','credential')),hash:partyToken(required(credential,'hash','credential'))
  }));
  if (credentials.length !== parsed.seats.length || credentials.some((item,index)=>item.id!==parsed.seats[index]?.id)) throw new Error('corrupt room credentials');
  return {...parsed,credentials};
}
function snapshot(room: StoredParty): PartyRoom {
  return {id:room.id,expiresAt:room.expiresAt,closed:room.closed,seats:room.seats};
}
function parseRow(row: ExternalValue): PartyRow {
  const data = field(row,'data');
  if (typeof data !== 'string') throw new Error('corrupt room');
  return {room:stored(JSON.parse(data) as ExternalValue),version:integerInput(field(row,'version'),'version',1,Number.MAX_SAFE_INTEGER),inviteHash:partyToken(field(row,'invite_hash'))};
}
async function byId(db: LedgerDatabase,id:string): Promise<PartyRow> {
  const row = await db.prepare('SELECT data, version, invite_hash FROM party_rooms WHERE room_id = ?').bind(id).first();
  if (row == null) fail(404,'NOT_FOUND','房间不存在或已失效');
  const parsed=parseRow(row);
  if (parsed.room.expiresAt<=Date.now() || parsed.room.closed) fail(410,'CLOSED','房间已结束或到期');
  return parsed;
}
async function auth(db: LedgerDatabase,id:string,request:Request): Promise<{row:PartyRow;seat:string}> {
  const token=partyToken(request.headers.get('Authorization')?.replace(/^Bearer /,'') ?? null);
  const row=await byId(db,id), digest=await hash(token);
  const seat=row.room.credentials.find(item=>item.hash===digest)?.id;
  if(!seat) fail(403,'AUTH','座位凭证无效');
  return {row,seat};
}
async function body(request:Request): Promise<ExternalValue> {
  if(!request.headers.get('content-type')?.startsWith('application/json')) fail(400,'INPUT','请求格式不正确');
  if(Number(request.headers.get('content-length') ?? 0)>32_000) fail(413,'INPUT','请求过大');
  const reader=request.body?.getReader(); if(!reader) fail(400,'INPUT','请求为空');
  const chunks: string[]=[]; let size=0; const decoder=new TextDecoder();
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>32_000){await reader.cancel();fail(413,'INPUT','请求过大');}chunks.push(decoder.decode(value,{stream:true}));}
  chunks.push(decoder.decode());
  try{return JSON.parse(chunks.join('')) as ExternalValue;}catch{fail(400,'INPUT','无效 JSON');}
}
async function create(db:LedgerDatabase,input:ExternalValue):Promise<Response>{
  const id=uuidInput(required(input,'id','create'),'id'), name=partyName(required(input,'name','create'));
  const code=partyCode(required(input,'code','create')), token=partyToken(required(input,'token','create'));
  const inviteHash=await hash(code), digest=await hash(token), expiresAt=Date.now()+PARTY_TTL;
  const room:StoredParty={id,expiresAt,closed:false,seats:[{id:'host',name}],credentials:[{id:'host',hash:digest}]};
  const result=await db.prepare('INSERT INTO party_rooms (room_id,invite_hash,data,version,expires_at) VALUES (?,?,?,1,?) ON CONFLICT DO NOTHING').bind(id,inviteHash,JSON.stringify(room),expiresAt).run();
  if(result.meta.changes) return json(snapshot(room),201);
  const existing=await byId(db,id);
  if(existing.inviteHash!==inviteHash || existing.room.credentials[0]?.hash!==digest || existing.room.seats[0]?.name!==name) fail(409,'CONFLICT','房间标识冲突，请重新建房');
  return json(snapshot(existing.room),200);
}
async function join(db:LedgerDatabase,input:ExternalValue):Promise<Response>{
  const code=partyCode(required(input,'code','join')), seat=uuidInput(required(input,'id','join'),'seat');
  const token=partyToken(required(input,'token','join')), name=partyName(required(input,'name','join'));
  const digest=await hash(token), inviteHash=await hash(code);
  for(let attempt=0;attempt<6;attempt++){
    const raw=await db.prepare('SELECT data, version, invite_hash FROM party_rooms WHERE invite_hash = ?').bind(inviteHash).first();
    if(raw==null) fail(404,'NOT_FOUND','房间码无效或房间已失效');
    const row=parseRow(raw), room=row.room;
    if(room.closed || room.expiresAt<=Date.now()) fail(410,'CLOSED','房间已结束');
    const existing=room.seats.find(s=>s.id===seat);
    if(existing){
      if(existing.name!==name || room.credentials.find(s=>s.id===seat)?.hash!==digest) fail(409,'CONFLICT','座位标识冲突');
      return json(snapshot(room),200);
    }
    if(room.seats.length>=PARTY_LIMIT) fail(409,'FULL','房间已满');
    if(room.seats.some(s=>s.name===name)) fail(409,'NAME','昵称已被使用');
    if(room.credentials.some(s=>s.hash===digest)) fail(409,'CONFLICT','座位凭证冲突');
    const next:StoredParty={...room,seats:[...room.seats,{id:seat,name}],credentials:[...room.credentials,{id:seat,hash:digest}]};
    const result=await db.prepare('UPDATE party_rooms SET data=?, version=version+1 WHERE room_id=? AND version=?').bind(JSON.stringify(next),room.id,row.version).run();
    if(result.meta.changes) return json(snapshot(next),200);
  }
  fail(409,'CONFLICT','房间正在更新，请重试');
}
async function send(db:LedgerDatabase,room:StoredParty,from:string,input:ExternalValue):Promise<Response>{
  const to=partySeatId(required(input,'to','message')), id=uuidInput(required(input,'id','message'),'message id');
  const attempt=uuidInput(required(input,'attempt','message'),'attempt'),kind=partyKind(required(input,'kind','message')),payload=partyPayload(required(input,'payload','message'));
  if(to===from || !room.seats.some(s=>s.id===to) || (from!=='host'&&to!=='host')) fail(403,'AUTH','不允许发送到该座位');
  if((kind==='offer'||kind==='fallback'||kind==='leave')&&from==='host'||(kind==='answer'||kind==='fallback-ready')&&from!=='host') fail(400,'INPUT','信令方向无效');
  const result=await db.prepare('INSERT INTO party_messages (room_id,sender_id,recipient_id,message_id,attempt,kind,payload,created_at) SELECT ?,?,?,?,?,?,?,? WHERE (SELECT count(*) FROM party_messages WHERE room_id=? AND recipient_id=?) < ? ON CONFLICT DO NOTHING')
    .bind(room.id,from,to,id,attempt,kind,payload,Date.now(),room.id,to,PARTY_MAILBOX_LIMIT).run();
  if(result.meta.changes)return json({accepted:true},200);
  const existing=await db.prepare('SELECT recipient_id,attempt,kind,payload FROM party_messages WHERE room_id=? AND sender_id=? AND message_id=?').bind(room.id,from,id).first();
  if(existing!=null && field(existing,'recipient_id')===to && field(existing,'attempt')===attempt && field(existing,'kind')===kind && field(existing,'payload')===payload) return json({accepted:true},200);
  fail(409,'MAILBOX','消息队列已满或标识冲突，请重新同步');
}
function signalRow(row:ExternalValue):PartySignal{
  return parsePartySignal({seq:field(row,'seq'),id:field(row,'message_id'),from:field(row,'sender_id'),to:field(row,'recipient_id'),attempt:field(row,'attempt'),kind:field(row,'kind'),payload:field(row,'payload')});
}
async function inbox(db:LedgerDatabase,room:StoredParty,seat:string):Promise<Response>{
  const result=await db.prepare('SELECT seq,message_id,sender_id,recipient_id,attempt,kind,payload FROM party_messages WHERE room_id=? AND recipient_id=? ORDER BY seq LIMIT 32').bind(room.id,seat).all();
  return json({room:snapshot(room),messages:result.results.map(signalRow)},200);
}
async function close(db:LedgerDatabase,room:StoredParty,seat:string):Promise<Response>{
  if(seat!=='host')fail(403,'AUTH','只有房主可以结束房间');
  // 关闭必须与入座 CAS 竞争。 / Close competes with the join CAS.
  for(let i=0;i<6;i++){
    const row=await byId(db,room.id);
    const result=await db.prepare('UPDATE party_rooms SET data=?,version=version+1,expires_at=? WHERE room_id=? AND version=?')
      .bind(JSON.stringify({...row.room,closed:true}),Date.now(),room.id,row.version).run();
    if(result.meta.changes)return json({closed:true},200);
  }
  fail(409,'CONFLICT','房间正在更新，请重试');
}
export async function cleanupPartyRooms(db:LedgerDatabase,now:number):Promise<void>{
  const safe=roomDatabase(db);
  await safe.prepare('DELETE FROM party_messages WHERE created_at < ? OR room_id IN (SELECT room_id FROM party_rooms WHERE expires_at <= ?)').bind(now-600_000,now).run();
  await safe.prepare('DELETE FROM party_rooms WHERE expires_at <= ?').bind(now).run();
}
export async function partyApi(request:Request,rawDb:LedgerDatabase):Promise<Response>{
  const url=new URL(request.url), db=roomDatabase(rawDb);
  try{
    if(request.headers.get('sec-fetch-site')==='cross-site'||(request.method==='POST'&&request.headers.get('origin')!==url.origin))fail(403,'ORIGIN','请从本站访问房间');
    if(request.method==='POST'&&url.pathname==='/api/party/create')return await create(db,await body(request));
    if(request.method==='POST'&&url.pathname==='/api/party/join')return await join(db,await body(request));
    const match=/^\/api\/party\/rooms\/([a-f0-9-]+)\/(inbox|send|ack|close)$/.exec(url.pathname);
    if(!match)fail(404,'NOT_FOUND','房间接口不存在');
    const id=uuidInput(match[1],'room id'),{row,seat}=await auth(db,id,request);
    if(match[2]==='inbox'&&request.method==='GET')return await inbox(db,row.room,seat);
    if(match[2]==='send'&&request.method==='POST')return await send(db,row.room,seat,await body(request));
    if(match[2]==='ack'&&request.method==='POST'){
      const seq=integerInput(required(await body(request),'seq','ack'),'seq',1,Number.MAX_SAFE_INTEGER);
      await db.prepare('DELETE FROM party_messages WHERE room_id=? AND recipient_id=? AND seq<=?').bind(id,seat,seq).run();
      return json({acknowledged:true},200);
    }
    if(match[2]==='close'&&request.method==='POST')return await close(db,row.room,seat);
    fail(405,'METHOD','不支持该请求方法');
  }catch(error){
    if(error instanceof Error&&error.name==='PartyError'&&'status' in error&&'code' in error&&typeof error.status==='number'&&typeof error.code==='string')return json({error:{code:error.code,message:error.message}},error.status);
    if(isProblem(error instanceof Error?error:undefined))return json({error:{code:'INPUT',message:'房间参数无效'}},400);
    console.error({operation:'party API',code:'INTERNAL'});
    return json({error:{code:'INTERNAL',message:'房间服务暂时不可用'}},500);
  }
}
