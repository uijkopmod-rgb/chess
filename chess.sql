-- รันใน Supabase Dashboard > SQL Editor (รันซ้ำได้)
create table if not exists public.chess_rooms (
  id text primary key check (id ~ '^[A-Z0-9]{6}$'),
  state jsonb not null check (pg_column_size(state) < 20000),
  updated_at timestamptz not null default now()
);

alter table public.chess_rooms enable row level security;
grant select, insert, update on public.chess_rooms to anon, authenticated;

-- ไม่มีระบบล็อกอิน: ใครมีคีย์ของเว็บก็อ่าน/แก้ห้องได้ เหมาะกับเล่นกับเพื่อน
drop policy if exists chess_read on public.chess_rooms;
drop policy if exists chess_add on public.chess_rooms;
drop policy if exists chess_edit on public.chess_rooms;
create policy chess_read on public.chess_rooms for select using (true);
create policy chess_add on public.chess_rooms for insert with check (true);
create policy chess_edit on public.chess_rooms for update using (true) with check (true);

-- กันข้อมูลเก่าเขียนทับข้อมูลใหม่
create or replace function public.chess_keep_newest() returns trigger
language plpgsql as $$
begin
  if (new.state->>'rev')::int < (old.state->>'rev')::int then
    return null;
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists chess_keep_newest on public.chess_rooms;
create trigger chess_keep_newest before update on public.chess_rooms
for each row execute function public.chess_keep_newest();
