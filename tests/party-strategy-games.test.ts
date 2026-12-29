import assert from 'node:assert/strict';
import {test} from 'node:test';
import {nim,boxes} from '../src/party/games/strategy.ts';
test('Nim validates turn, pile size and ends on last stone',()=>{
 let s=nim.init();assert.equal(nim.play(s,1,'0:1'),s);assert.equal(nim.play(s,0,'5:3'),s);
 s=nim.play(s,0,'0:3');assert.equal(nim.play(s,1,'0:1'),s);s=nim.play(s,1,'1:3');s=nim.play(s,0,'1:2');s=nim.play(s,1,'2:3');s=nim.play(s,0,'2:3');s=nim.play(s,1,'2:1');assert.equal(s.winner,1);assert.equal(nim.play(s,0,'2:1'),s);
});
test('dots and boxes retains turn for completed box and resolves all nine',()=>{
 let s=boxes.init();assert.equal(boxes.play(s,1,'0'),s);assert.equal(boxes.play(s,0,'-1'),s);
 for(const i of [0,3,12,13])s=boxes.play(s,s.turn,String(i));assert.equal(s.boxes[0],1);assert.equal(s.turn,1);assert.equal(boxes.play(s,1,'0'),s);
 for(let i=0;i<24;i++)if(s.edges[i]===null)s=boxes.play(s,s.turn,String(i));assert.ok(s.boxes.every(v=>v!==null));assert.notEqual(s.winner,undefined);
});
