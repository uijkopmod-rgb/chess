-- รันใน Supabase Dashboard > SQL Editor (รันซ้ำได้)
-- ตารางทุกตารางปิดด้วย RLS หน้าเว็บเข้าถึงได้ผ่านฟังก์ชันด้านล่างเท่านั้น

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  name_key text not null unique,
  avatar text,
  is_admin boolean not null default false,
  banned_until timestamptz
);
create table if not exists public.strikes (device text primary key, n int not null default 0, banned_until timestamptz);
create table if not exists public.friends (
  a uuid references public.profiles on delete cascade,  -- คนส่งคำขอ
  b uuid references public.profiles on delete cascade,  -- คนรับ
  accepted boolean not null default false,
  primary key (a, b), check (a <> b)
);
create table if not exists public.messages (
  id bigint generated always as identity primary key,
  sender uuid not null references public.profiles on delete cascade,
  receiver uuid not null references public.profiles on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  seen boolean not null default false,
  at timestamptz not null default now()
);
create table if not exists public.games (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  white uuid not null references public.profiles on delete cascade,
  black uuid references public.profiles on delete cascade,
  invited uuid references public.profiles on delete cascade,
  moves text[] not null default '{}',
  resigned text,
  rev int not null default 0,
  want_w boolean not null default false,
  want_b boolean not null default false,
  created timestamptz not null default now()
);
create table if not exists public.queue (
  uid uuid primary key references public.profiles on delete cascade,
  seen timestamptz not null default now(),
  game uuid references public.games on delete cascade
);

alter table public.profiles enable row level security;
alter table public.strikes  enable row level security;
alter table public.friends  enable row level security;
alter table public.messages enable row level security;
alter table public.games    enable row level security;
alter table public.queue    enable row level security;

create or replace function public.name_key(n text) returns text language sql immutable as
$$ select lower(regexp_replace(n, '[ _]', '', 'g')) $$;

-- ผู้ใช้ปัจจุบัน ต้องมีโปรไฟล์และไม่ถูกแบน
create or replace function public.me() returns uuid language plpgsql security definer set search_path = public as $$
declare p profiles;
begin
  select * into p from profiles where id = auth.uid();
  if p.id is null then raise exception 'กรุณาเข้าสู่ระบบ'; end if;
  if p.banned_until > now() then raise exception 'บัญชีนี้ถูกแบนอยู่'; end if;
  return p.id;
end $$;

create or replace function public.card(u uuid) returns json language sql stable security definer set search_path = public as
$$ select json_build_object('id', id, 'name', name, 'avatar', avatar, 'admin', is_admin) from profiles where id = u $$;

-- ตรวจชื่อ + นับครั้งที่แอบอ้างแอดมิน (คืนข้อความเตือน หรือ null ถ้าใช้ได้)
create or replace function public.check_name(p_name text, p_device text) returns text
language plpgsql security definer set search_path = public as $$
declare s strikes; k text := name_key(p_name);
begin
  if char_length(p_device) not between 8 and 64 then return 'อุปกรณ์ไม่ถูกต้อง'; end if;
  select * into s from strikes where device = p_device;
  if s.banned_until > now() then
    return 'คุณถูกแบน เหลือ ' || ceil(extract(epoch from s.banned_until - now())) || ' วินาที';
  end if;
  if p_name is null or char_length(btrim(p_name)) not between 2 and 20
     or p_name !~ '^[A-Za-z0-9ก-๙ _]+$' or char_length(k) < 2 then
    return 'ชื่อต้องยาว 2-20 ตัว ใช้ได้เฉพาะ ก-ฮ, a-z, ตัวเลข, เว้นวรรค และ _';
  end if;
  if exists (select 1 from profiles where name_key = k and id is distinct from auth.uid()) then
    if k <> 'fortunehub' then return 'ชื่อนี้มีคนใช้แล้ว'; end if;
    insert into strikes (device, n) values (p_device, 1)
      on conflict (device) do update set n = strikes.n + 1 returning * into s;
    if s.n = 1 then return 'ห้ามแอบอ้างเป็นแอดมิน'; end if;
    if s.n = 2 then return 'ครั้งที่ 3 จะโดนแบน'; end if;
    update strikes set n = 0, banned_until = now() + interval '1 minute' where device = p_device;
    return 'คุณถูกแบน 1:00 นาที';
  end if;
  return null;
end $$;

-- สร้างหรือแก้โปรไฟล์ของตัวเอง
create or replace function public.save_profile(p_name text, p_device text) returns json
language plpgsql security definer set search_path = public as $$
declare err text; k text := name_key(p_name); old profiles;
begin
  if auth.uid() is null then raise exception 'กรุณาเข้าสู่ระบบ'; end if;
  select * into old from profiles where id = auth.uid();
  if old.id is not null then perform me(); end if;
  err := check_name(p_name, p_device);
  if err is not null then return json_build_object('error', err); end if;
  if old.is_admin and k <> 'fortunehub' then return json_build_object('error', 'แอดมินเปลี่ยนชื่อไม่ได้'); end if;
  insert into profiles (id, name, name_key, is_admin)
    values (auth.uid(), btrim(p_name), k, k = 'fortunehub')
    on conflict (id) do update set name = excluded.name, name_key = excluded.name_key, is_admin = excluded.is_admin;
  return json_build_object('ok', true);
exception when unique_violation then return json_build_object('error', 'ชื่อนี้มีคนใช้แล้ว');
end $$;

create or replace function public.set_avatar(p_avatar text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_avatar is not null and (length(p_avatar) > 60000 or p_avatar !~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$') then
    raise exception 'รูปไม่ถูกต้อง';
  end if;
  update profiles set avatar = p_avatar where id = me();
end $$;

-- ข้อมูลหน้าแรก: ตัวเอง เพื่อน คำขอ คำเชิญ
create or replace function public.home() returns json language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid(); p profiles;
begin
  select * into p from profiles where id = u;
  if p.id is null then return null; end if;
  if p.banned_until > now() then
    return json_build_object('banned', ceil(extract(epoch from p.banned_until - now())));
  end if;
  return json_build_object(
    'me', card(u),
    'friends', (select coalesce(json_agg(json_build_object('user', card(x.f),
                  'unread', (select count(*) from messages where sender = x.f and receiver = u and not seen))), '[]')
                from (select case when a = u then b else a end f from friends where accepted and u in (a, b)) x),
    'requests', (select coalesce(json_agg(card(a)), '[]') from friends where b = u and not accepted),
    'invites', (select coalesce(json_agg(json_build_object('code', code, 'from', card(white))), '[]')
                from games where invited = u and black is null and created > now() - interval '10 minutes'));
end $$;

create or replace function public.players(p_q text, p_offset int) returns json
language plpgsql security definer set search_path = public as $$
declare u uuid := me();
begin
  return (select coalesce(json_agg(json_build_object('user', card(x.id), 'relation',
      (select case when f.accepted then 'friend' when f.a = u then 'sent' else 'received' end
       from friends f where (f.a = u and f.b = x.id) or (f.b = u and f.a = x.id) limit 1))), '[]')
    from (select id from profiles where id <> u and strpos(name_key, name_key(coalesce(p_q, ''))) > 0
          order by is_admin desc, name_key limit 50 offset greatest(p_offset, 0)) x);
end $$;

-- ส่งคำขอ (ถ้าอีกฝั่งส่งมาก่อนแล้ว = รับ)
create or replace function public.add_friend(p_to uuid) returns void language plpgsql security definer set search_path = public as $$
declare u uuid := me();
begin
  update friends set accepted = true where a = p_to and b = u;
  if not found then insert into friends (a, b) values (u, p_to) on conflict do nothing; end if;
end $$;

create or replace function public.answer_friend(p_from uuid, p_yes boolean) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid := me();
begin
  if p_yes then update friends set accepted = true where a = p_from and b = u;
  else delete from friends where a = p_from and b = u and not accepted; end if;
end $$;

create or replace function public.is_friend(x uuid, y uuid) returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from friends where accepted and ((a = x and b = y) or (a = y and b = x))) $$;

create or replace function public.chat(p_with uuid, p_body text) returns json
language plpgsql security definer set search_path = public as $$
declare u uuid := me();
begin
  if not is_friend(u, p_with) then raise exception 'ต้องเป็นเพื่อนกันก่อน'; end if;
  if nullif(btrim(p_body), '') is not null then
    insert into messages (sender, receiver, body) values (u, p_with, left(btrim(p_body), 500));
  end if;
  update messages set seen = true where sender = p_with and receiver = u and not seen;
  return (select coalesce(json_agg(json_build_object('mine', sender = u, 'body', body) order by id), '[]')
          from (select * from messages where (sender = u and receiver = p_with) or (sender = p_with and receiver = u)
                order by id desc limit 100) m);
end $$;

create or replace function public.new_game(p_white uuid, p_black uuid, p_invited uuid) returns public.games
language plpgsql security definer set search_path = public as $$
declare g games;
begin
  loop
    insert into games (code, white, black, invited)
      values (upper(substr(md5(gen_random_uuid()::text), 1, 6)), p_white, p_black, p_invited)
      on conflict (code) do nothing returning * into g;
    exit when g.id is not null;
  end loop;
  return g;
end $$;

create or replace function public.create_room() returns text language plpgsql security definer set search_path = public as $$
begin return (new_game(me(), null, null)).code; end $$;

create or replace function public.invite(p_friend uuid) returns text language plpgsql security definer set search_path = public as $$
declare u uuid := me();
begin
  if not is_friend(u, p_friend) then raise exception 'ต้องเป็นเพื่อนกันก่อน'; end if;
  delete from games where white = u and invited = p_friend and black is null;
  return (new_game(u, null, p_friend)).code;
end $$;

create or replace function public.decline(p_code text) returns void language plpgsql security definer set search_path = public as $$
begin delete from games where code = p_code and invited = me() and black is null; end $$;

create or replace function public.join_room(p_code text) returns uuid language plpgsql security definer set search_path = public as $$
declare u uuid := me(); g games;
begin
  select * into g from games where code = upper(p_code) for update;
  if g.id is null then raise exception 'ไม่พบห้องนี้'; end if;
  if u = g.white or u = g.black then return g.id; end if;
  if g.black is not null or (g.invited is not null and g.invited <> u) then raise exception 'ห้องนี้เต็มแล้ว'; end if;
  update games set black = u, rev = rev + 1 where id = g.id;
  return g.id;
end $$;

-- จับคู่อัตโนมัติ: หน้าเว็บเรียกซ้ำทุก 2 วินาทีจนได้เกม
create or replace function public.find_match() returns uuid language plpgsql security definer set search_path = public as $$
declare u uuid := me(); q queue; other uuid; g games;
begin
  perform pg_advisory_xact_lock(727271);
  select * into q from queue where uid = u;
  if q.game is not null then delete from queue where uid = u; return q.game; end if;
  select uid into other from queue where uid <> u and game is null and seen > now() - interval '8 seconds'
    order by seen limit 1;
  if other is null then
    insert into queue (uid) values (u) on conflict (uid) do update set seen = now();
    return null;
  end if;
  g := new_game(other, u, null);
  update queue set game = g.id where uid = other;
  delete from queue where uid = u;
  return g.id;
end $$;

create or replace function public.stop_search() returns void language plpgsql security definer set search_path = public as $$
begin delete from queue where uid = auth.uid(); end $$;

create or replace function public.get_game(p_id uuid) returns json language plpgsql security definer set search_path = public as $$
declare u uuid := me(); g games;
begin
  select * into g from games where id = p_id and u in (white, black);
  if g.id is null then raise exception 'ไม่พบเกม'; end if;
  return json_build_object('id', g.id, 'code', g.code, 'white', card(g.white), 'black', card(g.black),
    'moves', g.moves, 'resigned', g.resigned, 'rev', g.rev, 'want_w', g.want_w, 'want_b', g.want_b);
end $$;

create or replace function public.play(p_id uuid, p_move text, p_rev int) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid := me();
begin
  if p_move !~ '^[a-h][1-8][a-h][1-8][qrbn]?$' then raise exception 'ตาเดินไม่ถูกต้อง'; end if;
  update games set moves = moves || p_move, rev = rev + 1
   where id = p_id and rev = p_rev and black is not null and resigned is null and cardinality(moves) < 600
     and u = case when cardinality(moves) % 2 = 0 then white else black end;
end $$;

create or replace function public.resign(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare u uuid := me();
begin
  update games set resigned = case when u = white then 'w' else 'b' end, rev = rev + 1
   where id = p_id and u in (white, black) and black is not null and resigned is null;
end $$;

-- เริ่มใหม่ต้องกดทั้งสองฝั่ง
create or replace function public.rematch(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare u uuid := me();
begin
  update games set want_w = want_w or u = white, want_b = want_b or u = black, rev = rev + 1
   where id = p_id and u in (white, black);
  update games set moves = '{}', resigned = null, want_w = false, want_b = false, rev = rev + 1
   where id = p_id and want_w and want_b;
end $$;

-- แอดมินแบน/ปลดแบนผู้เล่น (นาที = 0 คือปลดแบน)
create or replace function public.admin_ban(p_user uuid, p_minutes int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (select is_admin from profiles where id = me()) then raise exception 'เฉพาะแอดมิน'; end if;
  update profiles set banned_until = now() + make_interval(mins => p_minutes) where id = p_user and not is_admin;
end $$;

-- สิทธิ์เรียกใช้
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.proname in ('name_key','me','card','check_name','save_profile','set_avatar','home','players','add_friend',
      'answer_friend','is_friend','chat','new_game','create_room','invite','decline','join_room','find_match',
      'stop_search','get_game','play','resign','rematch','admin_ban')
  loop execute format('revoke execute on function %s from public, anon, authenticated', f.sig); end loop;
end $$;
grant execute on function public.check_name(text,text) to anon, authenticated;
grant execute on function public.save_profile(text,text), public.set_avatar(text), public.home(), public.players(text,int),
  public.add_friend(uuid), public.answer_friend(uuid,boolean), public.chat(uuid,text), public.create_room(),
  public.invite(uuid), public.decline(text), public.join_room(text), public.find_match(), public.stop_search(),
  public.get_game(uuid), public.play(uuid,text,int), public.resign(uuid), public.rematch(uuid),
  public.admin_ban(uuid,int) to authenticated;

-- ตารางห้องแบบเก่า (เปิดให้ทุกคนแก้ได้) ไม่ใช้แล้ว ถ้าต้องการลบ ให้เอา -- ออก
-- drop table if exists public.chess_rooms;
