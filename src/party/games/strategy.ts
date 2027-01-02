import {defineGame,other,type Player,type GameSpec,type Cell} from './contract.ts';
type NimState={piles:number[];turn:Player;winner?:Player|undefined};
export const nim:GameSpec<NimState>={id:'nim',title:'取石子',description:'每次从一堆拿 1–3 颗，拿到最后一颗获胜。',init:()=>({piles:[3,5,7],turn:0}),play:(s,p,a)=>{
  if(s.winner!==undefined||s.turn!==p)return s;
  const m=/^([0-2]):([1-3])$/.exec(a);if(!m)return s;
  const pile=Number(m[1]),n=Number(m[2]);if(s.piles[pile]!<n)return s;
  const piles=s.piles.map((v,i)=>i===pile?v-n:v);return {piles,turn:other(p),winner:piles.every(v=>v===0)?p:undefined};
},view:(s,p)=>({title:'取石子',hint:'从同一堆取 1–3 颗，拿走最后一颗就赢。',status:s.winner!==undefined?(s.winner===p?'你赢了！':'对手获胜'):s.turn===p?'轮到你取石子':'等待对手',winner:s.winner,columns:3,cells:s.piles.map((n,i)=>({label:`${'●'.repeat(n)}\n第${i+1}堆 · ${n}`,tone:'muted'})),actions:s.winner===undefined&&s.turn===p?s.piles.flatMap((n,i)=>Array.from({length:Math.min(3,n)},(_,j)=>({label:`第${i+1}堆取${j+1}颗`,action:`${i}:${j+1}`}))):[]})};
// 3×3 boxes with 24 orthogonal edges; completing a box earns another move.
type BoxesState={edges:(Player|null)[];boxes:(Player|null)[];turn:Player;winner?:Player|'draw'|undefined};
const W=3, N=7;
const edgeAt=(r:number,c:number)=>r%2===0&&c%2===1?(r/2)*W+(c-1)/2:r%2===1&&c%2===0?12+((r-1)/2)*4+c/2:-1;
const boxEdges=(i:number)=>{const r=Math.floor(i/W)*2+1,c=(i%W)*2+1;return [edgeAt(r-1,c),edgeAt(r+1,c),edgeAt(r,c-1),edgeAt(r,c+1)];};
const score=(s:BoxesState,p:Player)=>s.boxes.filter(v=>v===p).length;
export const boxes:GameSpec<BoxesState>={id:'dots-boxes',title:'点格成方',description:'连接相邻圆点，围成方格得分并继续，方格最多者胜。',init:()=>({edges:Array(24).fill(null),boxes:Array(9).fill(null),turn:0}),play:(s,p,a)=>{
  if(s.winner!==undefined||s.turn!==p||!/^\d{1,2}$/.test(a))return s;
  const idx=Number(a);if(idx>=24||s.edges[idx]!==null)return s;
  const edges=s.edges.slice();edges[idx]=p;let earned=0;
  const boxes=s.boxes.map((owner,i)=>{if(owner===null&&boxEdges(i).every(e=>edges[e]!==null)){earned++;return p;}return owner;});
  const next:BoxesState={edges,boxes,turn:earned?p:other(p)};
  if(boxes.every(v=>v!==null)){const a=score(next,0),b=score(next,1);next.winner=a===b?'draw':a>b?0:1;}return next;
},view:(s,p)=>{
  const cells:Cell[]=Array.from({length:N*N},(_,i)=>{const r=Math.floor(i/N),c=i%N;if(r%2===0&&c%2===0)return {label:'•',tone:'muted'};
    const edge=edgeAt(r,c);if(edge>=0){const owner=s.edges[edge];return {label:owner===null?'＋':r%2===0?'━':'┃',tone:owner===null?'muted':owner===0?'one':'two',action:owner===null&&s.turn===p&&s.winner===undefined?String(edge):undefined,aria:`连线 ${r+1}行${c+1}列`};}
    const owner=s.boxes[((r-1)/2)*W+(c-1)/2];return {label:owner===null?'':owner===0?'◆':'●',tone:owner===null?'muted':owner===0?'one':'two'};});
  return {title:'点格成方',hint:'点 ＋ 连接边；围成一格得一分，并再走一步。橙色为房主，蓝色为来宾。',status:s.winner!==undefined?(s.winner==='draw'?'平局':s.winner===p?'你赢了！':'对手获胜'):s.turn===p?'轮到你连线':'等待对手',winner:s.winner,columns:N,cells,details:[`房主 ${score(s,0)} : ${score(s,1)} 来宾`]};
}};
export const strategyGames=[defineGame(nim),defineGame(boxes)];
