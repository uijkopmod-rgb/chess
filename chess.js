// กติกาหมากรุก: ตัวใหญ่ = ขาว, ตัวเล็ก = ดำ, ช่อง 0 = a8
const Chess = (() => {
  const N=[[1,2],[2,1],[-1,2],[-2,1],[1,-2],[2,-1],[-1,-2],[-2,-1]];
  const D=[[1,1],[1,-1],[-1,1],[-1,-1]], S=[[1,0],[-1,0],[0,1],[0,-1]], K=[...D,...S];
  const color = p => p ? (p===p.toUpperCase()?'w':'b') : null;
  const at = (r,c) => r>=0&&r<8&&c>=0&&c<8;
  const start = () => ({b:[...'rnbqkbnrpppppppp',...Array(32).fill(''),...'PPPPPPPPRNBQKBNR'],turn:'w',castle:'KQkq',ep:-1,half:0});

  function attacked(b,sq,by){
    const r=sq>>3,c=sq&7;
    const is=(y,x,t)=>at(y,x)&&color(b[y*8+x])===by&&t.includes(b[y*8+x].toLowerCase());
    const pr=by==='w'?r+1:r-1;
    if(is(pr,c-1,'p')||is(pr,c+1,'p'))return true;
    if(N.some(([y,x])=>is(r+y,c+x,'n'))||K.some(([y,x])=>is(r+y,c+x,'k')))return true;
    for(const [dirs,t] of [[D,'bq'],[S,'rq']])for(const [y,x] of dirs){
      let i=r+y,j=c+x;
      while(at(i,j)){if(b[i*8+j]){if(is(i,j,t))return true;break}i+=y;j+=x}
    }
    return false;
  }
  const inCheck=(s,side=s.turn)=>attacked(s.b,s.b.indexOf(side==='w'?'K':'k'),side==='w'?'b':'w');

  function pseudo(s){
    const out=[],me=s.turn,opp=me==='w'?'b':'w';
    for(let f=0;f<64;f++){
      const p=s.b[f]; if(color(p)!==me)continue;
      const r=f>>3,c=f&7,t=p.toLowerCase();
      const add=to=>out.push({from:f,to});
      if(t==='p'){
        const d=me==='w'?-1:1, y=r+d;
        const push=to=>{if(to<8||to>55)for(const pr of 'qrbn')out.push({from:f,to,promo:pr});else add(to)};
        if(!s.b[y*8+c]){push(y*8+c);if(r===(me==='w'?6:1)&&!s.b[(y+d)*8+c])add((y+d)*8+c)}
        for(const x of [c-1,c+1])if(at(y,x)&&(color(s.b[y*8+x])===opp||y*8+x===s.ep))push(y*8+x);
      }else if(t==='n'||t==='k'){
        for(const [y,x] of t==='n'?N:K)if(at(r+y,c+x)&&color(s.b[(r+y)*8+c+x])!==me)add((r+y)*8+c+x);
      }else{
        for(const [y,x] of t==='b'?D:t==='r'?S:K){
          let i=r+y,j=c+x;
          while(at(i,j)){const q=color(s.b[i*8+j]);if(q!==me)add(i*8+j);if(q)break;i+=y;j+=x}
        }
      }
      if(t==='k'){
        const home=me==='w'?60:4, R=me==='w'?'R':'r';
        const safe=q=>!attacked(s.b,q,opp);
        if(f===home&&safe(home)){
          if(s.castle.includes(me==='w'?'K':'k')&&s.b[home+3]===R&&!s.b[home+1]&&!s.b[home+2]&&safe(home+1))add(home+2);
          if(s.castle.includes(me==='w'?'Q':'q')&&s.b[home-4]===R&&!s.b[home-1]&&!s.b[home-2]&&!s.b[home-3]&&safe(home-1))add(home-2);
        }
      }
    }
    return out;
  }

  function apply(s,m){
    const b=s.b.slice(),p=b[m.from],t=p.toLowerCase(),cap=b[m.to];
    b[m.to]=m.promo?(s.turn==='w'?m.promo.toUpperCase():m.promo):p; b[m.from]='';
    if(t==='p'&&m.to===s.ep)b[m.to+(s.turn==='w'?8:-8)]='';
    if(t==='k'&&m.to-m.from===2){b[m.from+1]=b[m.from+3];b[m.from+3]=''}
    if(t==='k'&&m.from-m.to===2){b[m.from-1]=b[m.from-4];b[m.from-4]=''}
    let castle=s.castle;
    for(const [sq,f] of [[60,'KQ'],[4,'kq'],[63,'K'],[56,'Q'],[7,'k'],[0,'q']])
      if(m.from===sq||m.to===sq)castle=[...castle].filter(x=>!f.includes(x)).join('');
    return {b,turn:s.turn==='w'?'b':'w',castle,
      ep:t==='p'&&Math.abs(m.to-m.from)===16?(m.to+m.from)/2:-1,
      half:t==='p'||cap?0:s.half+1};
  }
  const moves=s=>pseudo(s).filter(m=>!inCheck(apply(s,m),s.turn));
  const name=i=>'abcdefgh'[i&7]+(8-(i>>3));
  const uci=m=>name(m.from)+name(m.to)+(m.promo||'');

  // เล่นตาเดินซ้ำทั้งหมด ถ้ามีตาผิดกติกาคืน null
  function replay(list){
    let s=start(); const seen={}; let rep=1;
    const key=s=>{const ep=s.ep>=0&&moves(s).some(m=>m.to===s.ep&&s.b[m.from].toLowerCase()==='p')?s.ep:-1;
      return s.b.map(x=>x||'.').join('')+s.turn+s.castle+ep};
    seen[key(s)]=1;
    for(const u of list){
      const m=moves(s).find(m=>uci(m)===u); if(!m)return null;
      s=apply(s,m); const k=key(s); rep=seen[k]=(seen[k]||0)+1;
    }
    return {s,rep};
  }
  function outcome({s,rep}){
    if(!moves(s).length)return inCheck(s)?(s.turn==='w'?'b':'w'):'stalemate';
    if(rep>=3)return 'repeat';
    if(s.half>=100)return 'fifty';
    const rest=s.b.map((p,i)=>({p:p.toLowerCase(),i})).filter(x=>x.p&&x.p!=='k');
    if(!rest.length||(rest.length===1&&'bn'.includes(rest[0].p))||
       (rest.every(x=>x.p==='b')&&new Set(rest.map(x=>((x.i>>3)+(x.i&7))%2)).size===1))return 'material';
    return null;
  }
  return {start,moves,apply,inCheck,replay,outcome,uci,color};
})();

// บอท: alpha-beta มองล่วงหน้า 3 ตา
const VAL={p:100,n:320,b:330,r:500,q:900,k:0};
function score(s){
  let v=0;
  s.b.forEach((p,i)=>{if(!p)return;const t=p.toLowerCase();
    const mid=t==='k'||t==='r'?0:(7-Math.abs(3.5-(i>>3))-Math.abs(3.5-(i&7)))*5;
    v+=(Chess.color(p)===s.turn?1:-1)*(VAL[t]+mid)});
  return v;
}
function search(s,d,a,b){
  const list=Chess.moves(s);
  if(!list.length)return Chess.inCheck(s)?-99999-d:0;
  if(!d)return score(s);
  list.sort((x,y)=>!!s.b[y.to]-!!s.b[x.to]);
  for(const m of list){a=Math.max(a,-search(Chess.apply(s,m),d-1,-b,-a));if(a>=b)break}
  return a;
}
