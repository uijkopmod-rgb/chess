const SUPABASE_URL='https://veqnwctwtbwxeuqolzep.supabase.co';
const SUPABASE_KEY='sb_publishable_nC0TD6PeOSZcNsc92LOzsw_jhTffIEp';
const db=window.supabase?supabase.createClient(SUPABASE_URL,SUPABASE_KEY):null;
const $=id=>document.getElementById(id);
const GLYPH={k:'♚',q:'♛',r:'♜',b:'♝',n:'♞',p:'♟'};
const make=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e};
const button=(text,fn,cls)=>{const b=make('button',cls,text);b.type='button';b.onclick=fn;return b};
const say=t=>{$('net').textContent=t||''};

let my=null, page='lobby', mode='local', sel=null, flipped=false, botTimer=null;
let game=null, gameId=null, searching=false, chatWith=null, registering=false, shown=0;
let G={moves:[],resigned:null}, view=Chess.replay([]);

async function rpc(fn,args){
  if(!db)throw new Error('โหลด Supabase ไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วรีเฟรช');
  const {data,error}=await db.rpc(fn,args);
  if(error)throw new Error(/schema cache|does not exist/.test(error.message)?'ยังไม่ได้รัน social.sql ใน Supabase':error.message);
  return data;
}
// ครอบปุ่ม: แสดงข้อความผิดพลาดแทนการเงียบ
const safe=fn=>async(...a)=>{try{await fn(...a)}catch(e){say(e.message)}};
const device=(()=>{let d;try{d=localStorage.getItem('chess-device')}catch{}
  if(!d){d=crypto.randomUUID();try{localStorage.setItem('chess-device',d)}catch{}}return d})();

function show(p){
  page=p;say('');
  for(const s of ['lobby','auth','chat','game'])$(s).hidden=s!==p;
  $('menu').hidden=p==='lobby';
}
function toMenu(){
  clearTimeout(botTimer);
  if(searching)stopSearch();
  gameId=game=chatWith=null;history.replaceState(null,'',location.pathname);
  show('lobby');safe(refresh)();
}
function needAccount(){
  if(my)return false;
  openAccount();say('สมัครบัญชีหรือเข้าสู่ระบบก่อนเล่นออนไลน์');return true;
}

// ---------- บัญชี ----------
function avatar(u){
  const a=make('div','avatar',u&&u.avatar?null:(u?[...u.name][0].toUpperCase():'?'));
  if(u&&u.avatar){const i=make('img');i.src=u.avatar;i.alt='';a.append(i)}
  return a;
}
function userRow(u,...actions){
  const row=make('div','user'), name=make('div','name',u.name);
  if(u.admin)name.append(make('span','badge','แอดมิน'));
  row.append(avatar(u),name,...actions);return row;
}
function openAccount(){
  show('auth');
  const signed=!!my, fixing=registering===null; // null = มีบัญชีแล้วแต่ยังไม่มีชื่อ
  $('profile').hidden=!signed;$('logout').hidden=!signed&&!fixing;$('swap').hidden=signed||fixing;
  $('pass').hidden=signed||fixing;$('pass').required=!signed&&!fixing;
  $('authTitle').textContent=signed?'บัญชีของฉัน':fixing?'ตั้งชื่อ':registering?'สมัครบัญชี':'เข้าสู่ระบบบัญชี';
  $('submit').textContent=signed?'เปลี่ยนชื่อ':fixing?'ตั้งชื่อ':registering?'สมัคร':'เข้าสู่ระบบ';
  $('swap').textContent=registering?'มีบัญชีแล้ว? เข้าสู่ระบบ':'ยังไม่มีบัญชี? สมัครใหม่';
  if(signed){$('myCard').replaceChildren(userRow(my));$('name').value=my.name}
}
// Supabase ต้องใช้อีเมล จึงแปลงชื่อเป็นอีเมลภายใน (ไม่มีการส่งเมล)
// ชื่อที่ใช้เข้าสู่ระบบคือชื่อตอนสมัคร ถึงจะเปลี่ยนชื่อที่แสดงแล้ว
async function emailFor(name){
  const key=name.replace(/[ _]/g,'').toLowerCase();
  const h=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key));
  return 'u'+[...new Uint8Array(h)].slice(0,20).map(x=>x.toString(16).padStart(2,'0')).join('')+'@players.uijkopmod-rgb.github.io';
}
const AUTH_ERRORS={'Invalid login credentials':'ชื่อหรือรหัสผ่านไม่ถูกต้อง','User already registered':'ชื่อนี้มีคนใช้สมัครแล้ว'};
async function submit(){
  const name=$('name').value.trim(), password=$('pass').value;
  if(!db)throw new Error('โหลด Supabase ไม่สำเร็จ');
  if(my||registering===null){
    const r=await rpc('save_profile',{p_name:name,p_device:device});
    if(r.error)return say(r.error);
  }else if(registering){
    const bad=await rpc('check_name',{p_name:name,p_device:device});
    if(bad)return say(bad);
    const {data,error}=await db.auth.signUp({email:await emailFor(name),password});
    if(error)throw new Error(AUTH_ERRORS[error.message]||error.message);
    if(!data.session)throw new Error('ต้องปิด Confirm email ใน Supabase ก่อน (ดู README)');
    const r=await rpc('save_profile',{p_name:name,p_device:device});
    if(r.error){registering=null;openAccount();return say(r.error)}
  }else{
    const {error}=await db.auth.signInWithPassword({email:await emailFor(name),password});
    if(error)throw new Error(AUTH_ERRORS[error.message]||error.message);
  }
  $('pass').value='';
  const wasNew=!my;
  await refresh();
  if(!my){registering=null;openAccount();return say('ตั้งชื่อเพื่อใช้งาน')}
  registering=false;
  if(wasNew){const room=new URLSearchParams(location.search).get('room');if(room)await join(room);else toMenu()}
  else{openAccount();say('บันทึกแล้ว')}
}
async function logout(){
  if(searching)await stopSearch();
  await db.auth.signOut();my=null;registering=false;$('name').value='';drawHome(null);toMenu();
}
// ย่อรูปเป็น 128x128 ก่อนอัปโหลด
async function setPhoto(file){
  const img=await createImageBitmap(file).catch(()=>{throw new Error('เปิดรูปนี้ไม่ได้ ลองรูป JPG หรือ PNG')});
  const c=make('canvas');c.width=c.height=128;
  const s=Math.min(img.width,img.height), x=c.getContext('2d');
  x.fillStyle='#fff';x.fillRect(0,0,128,128);
  x.drawImage(img,(img.width-s)/2,(img.height-s)/2,s,s,0,0,128,128);
  await rpc('set_avatar',{p_avatar:c.toDataURL('image/jpeg',.8)});
  await refresh();openAccount();say('เปลี่ยนรูปแล้ว');
}

// ---------- เพื่อน / ผู้เล่น / แชท ----------
let homeSeen='';
function drawHome(h){
  const json=JSON.stringify(h);if(json===homeSeen)return;homeSeen=json;
  $('social').hidden=!h||!h.me;
  $('account').textContent=h&&h.me?h.me.name:'บัญชี';
  $('invites').replaceChildren();$('friends').replaceChildren();
  if(!h||!h.me)return;
  $('invites').append(...h.invites.map(i=>{
    const c=make('div','card invite');
    c.append(userRow(i.from),make('p',null,'ชวนคุณเล่น'),
      button('เล่น',safe(()=>join(i.code)),'primary'),button('ปฏิเสธ',safe(async()=>{await rpc('decline',{p_code:i.code});await refresh()})));
    return c;
  }));
  const answer=(u,yes)=>safe(async()=>{await rpc('answer_friend',{p_from:u.id,p_yes:yes});await refresh();await loadPlayers()});
  $('friends').append(
    ...h.requests.map(u=>userRow(u,button('รับ',answer(u,true),'primary'),button('ไม่รับ',answer(u,false)))),
    ...h.friends.map(f=>userRow(f.user,
      button('แชท'+(f.unread?' ('+f.unread+')':''),safe(()=>openChat(f.user))),
      button('ชวนเล่น',safe(async()=>{await join(await rpc('invite',{p_friend:f.user.id}));say('ส่งคำเชิญแล้ว รอ '+f.user.name)}),'primary'))));
  if(!$('friends').children.length)$('friends').append(make('p','dim','ยังไม่มีเพื่อน กด "แอดเพื่อน" จากรายชื่อด้านล่าง'));
}
async function refresh(){
  if(!db||!(await db.auth.getSession()).data.session){my=null;return drawHome(null)}
  const h=await rpc('home');
  if(h&&h.banned){my=null;drawHome(null);return say('บัญชีนี้ถูกแบน เหลือ '+h.banned+' วินาที')}
  const first=!my&&h;my=h&&h.me;drawHome(h);
  if(first)await loadPlayers();
  return h;
}
let query=0;
async function loadPlayers(more){
  if(!my)return;
  const turn=++query, offset=more?shown:0;
  const list=await rpc('players',{p_q:$('search').value,p_offset:offset});
  if(turn!==query)return;
  const rows=list.map(({user:u,relation})=>{
    const acts=[];
    if(relation==='friend')acts.push(make('span','dim','เพื่อนแล้ว'));
    else if(relation==='sent')acts.push(make('span','dim','รอตอบรับ'));
    else acts.push(button(relation?'รับเพื่อน':'แอดเพื่อน',safe(async()=>{await rpc('add_friend',{p_to:u.id});await refresh();await loadPlayers()})));
    if(my.admin&&!u.admin)acts.push(
      button('แบน',safe(async()=>{if(confirm('แบน '+u.name+' 1 ชั่วโมง?')){await rpc('admin_ban',{p_user:u.id,p_minutes:60});say('แบนแล้ว')}})),
      button('ปลด',safe(async()=>{await rpc('admin_ban',{p_user:u.id,p_minutes:0});say('ปลดแบนแล้ว')})));
    return userRow(u,...acts);
  });
  if(more)$('players').append(...rows);else $('players').replaceChildren(...rows);
  shown=offset+list.length;$('more').hidden=list.length<50;
}
let chatSeen='';
async function loadChat(body){
  const u=chatWith;if(!u)return;
  const list=await rpc('chat',{p_with:u.id,p_body:body||null});
  const json=u.id+JSON.stringify(list);if(chatWith!==u||json===chatSeen)return;chatSeen=json;
  $('messages').replaceChildren(...list.map(m=>make('div','msg'+(m.mine?' mine':''),m.body)));
  $('messages').scrollTop=$('messages').scrollHeight;
}
async function openChat(u){
  chatWith=u;chatSeen='';show('chat');$('chatName').replaceChildren(userRow(u));$('messages').replaceChildren();await loadChat();
}

// ---------- จับคู่ / ห้อง ----------
function setSearching(on){searching=on;$('find').textContent=on?'กำลังค้นหา… กดเพื่อยกเลิก':'ค้นหาคู่ต่อสู้'}
async function stopSearch(){setSearching(false);await safe(()=>rpc('stop_search'))()}
async function findStep(){
  const id=await rpc('find_match');
  if(!searching)return;
  if(id){setSearching(false);await openGame(id)}
}
async function join(code){await openGame(await rpc('join_room',{p_code:code}))}
async function openGame(id){
  if(searching)await stopSearch();
  clearTimeout(botTimer);mode='online';gameId=id;game=null;sel=null;chatWith=null;
  G={moves:[],resigned:null};view=Chess.replay([]);show('game');render();
  await loadGame();
}
async function loadGame(){
  const id=gameId;if(!id)return;
  const g=await rpc('get_game',{p_id:id});
  if(gameId!==id||(game&&g.rev<game.rev))return;
  const changed=JSON.stringify(g)!==JSON.stringify(game);
  if(!changed)return;
  const v=Chess.replay(g.moves);
  if(!v)return say('พบตาเดินผิดกติกาในเกมนี้');
  if(!game)flipped=g.black?.id===my.id;
  game=g;G=g;view=v;sel=null;
  history.replaceState(null,'','?room='+g.code);
  render();
}

// ---------- กระดาน ----------
const myColor=()=>mode==='online'?(game?.white.id===my?.id?'w':'b'):mode==='bot'?'w':view.s.turn;
const result=()=>G.resigned?(G.resigned==='w'?'b':'w'):Chess.outcome(view);
function offline(m){
  if(searching)stopSearch();
  mode=m;gameId=game=chatWith=null;flipped=false;show('game');setLocal([],null);
}
function setLocal(moves,resigned){
  clearTimeout(botTimer);G={moves,resigned};view=Chess.replay(moves);sel=null;render();
  if(mode==='bot'&&view.s.turn==='b'&&!result())botTimer=setTimeout(botMove,250);
}
function botMove(){
  if(mode!=='bot'||page!=='game'||view.s.turn!=='b'||result())return;
  let best=-Infinity,pick;
  for(const m of Chess.moves(view.s)){
    const v=-search(Chess.apply(view.s,m),2,-1e9,1e9)+Math.random()*8;
    if(v>best){best=v;pick=m}
  }
  setLocal([...G.moves,Chess.uci(pick)],null);
}
const COUNT={q:1,r:2,b:2,n:2,p:8};
function player(el,c){
  const foe=c==='w'?'b':'w';
  const taken=Object.entries(COUNT).map(([t,n])=>{
    const left=view.s.b.filter(p=>p===(foe==='w'?t.toUpperCase():t)).length;
    return (GLYPH[t]+'\uFE0E').repeat(Math.max(0,n-left));
  }).join('');
  const side=c==='w'?'ฝ่ายขาว':'ฝ่ายดำ';
  let u=null,name=side;
  if(mode==='online'){u=c==='w'?game?.white:game?.black;name=u?u.name+(u.id===my?.id?' (คุณ)':'')+' · '+side:'รอผู้เล่น…'}
  if(mode==='bot')name+=c==='w'?' (คุณ)':' (บอท)';
  el.classList.toggle('turn',!result()&&view.s.turn===c);
  const info=make('div');info.append(make('div','name',name),make('div','taken',taken));
  el.replaceChildren(mode==='online'?avatar(u):make('div','avatar '+c,'♚\uFE0E'),info);
}
function render(){
  const s=view.s, over=result(), online=mode==='online';
  const legal=sel===null?[]:Chess.moves(s).filter(m=>m.from===sel);
  const last=G.moves.at(-1), sq=n=>(8-n[1])*8+'abcdefgh'.indexOf(n[0]);
  const lastSq=last?[sq(last.slice(0,2)),sq(last.slice(2,4))]:[];
  const check=Chess.inCheck(s);
  player($('top'),flipped?'w':'b');player($('bottom'),flipped?'b':'w');
  $('board').replaceChildren(...Array.from({length:64},(_,k)=>{
    const i=flipped?63-k:k, p=s.b[i], el=make('button','sq '+(((i>>3)+(i&7))%2?'d':'l'));
    if(lastSq.includes(i))el.classList.add('last');
    if(i===sel)el.classList.add('sel');
    if(check&&p===(s.turn==='w'?'K':'k'))el.classList.add('chk');
    if(p)el.append(make('span',Chess.color(p),GLYPH[p.toLowerCase()]+'\uFE0E'));
    if(legal.some(m=>m.to===i)){el.classList.add('go');if(p)el.classList.add('cap');el.append(make('i'))}
    if(k>=56)el.dataset.file='abcdefgh'[i&7];
    if(k%8===0)el.dataset.rank=8-(i>>3);
    el.setAttribute('aria-label','abcdefgh'[i&7]+(8-(i>>3))+' '+p);
    el.onclick=()=>click(i);
    return el;
  }));
  const side=c=>c==='w'?'ขาว':'ดำ';
  const draws={stalemate:'เสมอ (อับ)',repeat:'เสมอ (ซ้ำ 3 ครั้ง)',fifty:'เสมอ (กฎ 50 ตา)',material:'เสมอ (ตัวไม่พอรุกจน)'};
  let t=over?(draws[over]||side(over)+'ชนะ!'):'ตาของฝ่าย'+side(s.turn)+(check?' (ถูกรุก!)':'');
  if(online&&!game?.black)t='รอคู่ต่อสู้ · ไอดีห้อง '+(game?.code||'…');
  const c=online?myColor():null, asked=c&&game?.['want_'+c], offered=c&&game?.['want_'+(c==='w'?'b':'w')];
  if(offered&&!asked)t+=' · อีกฝั่งขอเริ่มใหม่';
  $('status').textContent=t;
  $('log').replaceChildren(...G.moves.flatMap((m,i)=>i%2?[]:[make('li',null,(i/2+1)+'. '+m+' '+(G.moves[i+1]||''))]));
  $('log').scrollTop=$('log').scrollHeight;
  $('share').hidden=!online;
  $('again').textContent=asked?'รออีกฝั่ง…':'เริ่มใหม่';
  $('again').disabled=online&&(!game?.black||asked);
  $('resign').disabled=!!over||!G.moves.length||(online&&!game?.black);
}
function click(i){
  const s=view.s;
  if(result()||(mode==='online'&&(!game?.black||myColor()!==s.turn))||(mode==='bot'&&s.turn!=='w'))return;
  const found=sel===null?[]:Chess.moves(s).filter(m=>m.from===sel&&m.to===i);
  if(!found.length){sel=Chess.color(s.b[i])===s.turn?i:null;return render()}
  const before=G;
  const play=safe(async m=>{
    if(G!==before)return;
    if(mode!=='online')return setLocal([...G.moves,Chess.uci(m)],null);
    sel=null;
    await rpc('play',{p_id:gameId,p_move:Chess.uci(m),p_rev:before.rev});
    await loadGame();
  });
  if(found.length===1)return play(found[0]);
  $('promo').querySelector('div').replaceChildren(...found.map(m=>button(GLYPH[m.promo]+'\uFE0E',()=>{$('promo').close();play(m)})));
  $('promo').showModal();
}

// ---------- ปุ่ม ----------
$('account').onclick=()=>{if(searching)stopSearch();gameId=game=chatWith=null;if(registering!==null)registering=false;openAccount()};
$('menu').onclick=toMenu;
$('form').onsubmit=e=>{e.preventDefault();safe(submit)()};
$('swap').onclick=()=>{registering=!registering;openAccount()};
$('logout').onclick=safe(logout);
$('photo').onchange=safe(async e=>{const f=e.target.files[0];e.target.value='';if(f)await setPhoto(f)});
$('search').oninput=safe(()=>loadPlayers());
$('more').onclick=safe(()=>loadPlayers(true));
$('send').onsubmit=e=>{e.preventDefault();const t=$('text').value.trim();if(!t)return;$('text').value='';safe(()=>loadChat(t))()};
$('find').onclick=safe(async()=>{
  if(needAccount())return;
  if(searching)return stopSearch();
  setSearching(true);
  try{await findStep()}catch(e){setSearching(false);throw e}
});
$('create').onclick=safe(async()=>{if(!needAccount())await join(await rpc('create_room'))});
$('join').onclick=safe(async()=>{
  if(needAccount())return;
  const c=$('code').value.trim().toUpperCase();
  if(!/^[A-Z0-9]{6}$/.test(c))return say('ใส่ไอดีห้อง 6 ตัว');
  await join(c);
});
$('bot').onclick=()=>offline('bot');
$('local').onclick=()=>offline('local');
$('flip').onclick=()=>{flipped=!flipped;render()};
$('again').onclick=safe(async()=>{
  if(mode!=='online')return setLocal([],null);
  await rpc('rematch',{p_id:gameId});await loadGame();
});
$('resign').onclick=safe(async()=>{
  if(!confirm('ยอมแพ้?'))return;
  if(mode!=='online')return setLocal(G.moves,mode==='bot'?'w':view.s.turn);
  await rpc('resign',{p_id:gameId});await loadGame();
});
$('share').onclick=async()=>{try{await navigator.clipboard.writeText(location.href);$('share').textContent='คัดลอกแล้ว ✓'}catch{prompt('คัดลอกลิงก์นี้',location.href)}};

// ดึงข้อมูลใหม่เป็นรอบ ๆ
function every(ms,fn){const run=async()=>{await safe(fn)();setTimeout(run,ms)};setTimeout(run,ms)}
every(1500,async()=>{if(page==='game'&&mode==='online')await loadGame()});
every(2000,async()=>{if(searching)await findStep();if(page==='chat')await loadChat()});
every(4000,async()=>{if(my)await refresh()});

safe(async()=>{
  const h=await refresh();
  if(h===null){registering=null;openAccount();return say('ตั้งชื่อเพื่อใช้งาน')} // มีบัญชีแต่ยังไม่มีชื่อ
  if(h?.banned)return;
  const room=new URLSearchParams(location.search).get('room');
  if(room&&!needAccount())await join(room);
})();
