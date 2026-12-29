import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DuelMatch,parseDuelCommand} from '../src/party/games/match.ts';
import {duelGames} from '../src/party/games/index.ts';
import {parseWire} from '../src/party/wire.ts';
import {PARTY_MESSAGE_LIMIT} from '../src/shared/party-protocol.ts';
const guest='12345678-1234-4123-8123-123456789abc',watcher='22222222-2222-4222-8222-222222222222';
const seats=[{id:'host',name:'房主'},{id:guest,name:'来宾'},{id:watcher,name:'观战'}];
test('十款游戏均注册，双方初始视图走真实 wire 解析及容量约束，观战不获得任何玩法视图',()=>{
 assert.equal(duelGames.length,10);assert.equal(new Set(duelGames.map(g=>g.id)).size,10);
 for(const g of duelGames){
  const m=new DuelMatch(g.id,guest);
  for(const seat of ['host',guest,watcher]){
   const snapshot={type:'snapshot',state:{game:g.id,epoch:2,seats,nextSeq:1,duel:m.view(seat,true)}};
   const raw=JSON.stringify(snapshot);assert.ok(Buffer.byteLength(raw)<PARTY_MESSAGE_LIMIT,g.id);
   assert.deepEqual(parseWire(raw),JSON.parse(raw),g.id);
  }
  assert.equal(m.view(watcher,true).view,null);
 }
});
test('房主权威校验座位、连接状态、旧版本及回合，重连取当前视图',()=>{
 const m=new DuelMatch('tic-tac-toe',guest);
 assert.equal(m.play(watcher,0,'place:0',true),false);
 assert.equal(m.play('host',0,'place:0',false),false);
 assert.equal(m.play(guest,0,'place:0',true),false);
 assert.equal(m.play('host',0,'place:0',true),true);
 assert.equal(m.play(guest,0,'place:1',true),false);
 assert.equal(m.play(guest,1,'place:1',true),true);
 assert.equal(m.play(guest,1,'place:2',true),false);
 assert.equal(m.view(guest,true).revision,2);
 assert.equal(m.view(guest,true).view?.cells?.[0]?.label,'×');
 assert.equal(m.view(guest,true).view?.cells?.[1]?.label,'○');
 assert.equal(parseDuelCommand('{"revision":2,"action":"place:2"}')?.revision,2);
 assert.equal(parseDuelCommand('{"revision":"2","action":"place:2"}'),null);
});

test('猜拳双方几乎同时点击仍能结算，跨轮旧输入不会被重放',()=>{
 const m=new DuelMatch('rock-paper-scissors',guest);
 assert.equal(m.play('host',0,'rock',true),true);
 assert.equal(m.play(guest,0,'scissors',true),true);
 assert.equal(m.view(guest,true).revision,2);
 assert.equal(m.play(guest,1,'paper',true),false);
 assert.equal(m.play(guest,2,'paper',true),true);
 assert.equal(m.play('host',2,'scissors',true),true);
 assert.equal(m.view('host',true).view?.winner,0);
});
