-- 화이트아웃 서바이벌 — 클라우드 세이브 / 6자리 코드 세이브
--
-- · 로그인(구글)한 사람: frost_survival.saves 에 슬롯별로 저장하고 다른 기기에서 불러옵니다.
--   행 보안(RLS)으로 '내 행'만 읽고 씁니다 (로그인 아이디는 auth.uid() 대신 bmr.uid()).
-- · 로그인하지 않은 사람: 6자리 숫자 코드로 저장/불러오기.
--   코드 세이브는 표에 직접 접근할 수 없고, 아래 두 함수(security definer)로만 다룹니다.
--   → 코드를 아는 사람만 그 세이브를 열 수 있고, 목록을 훑을 수는 없습니다.
--   코드는 60일이 지나면 새 저장 시 자동으로 정리됩니다.
--
-- 만드는 법: npm run db:migrate  (또는 main 에 push 하면 DB 자동 반영)

create table if not exists frost_survival.saves (
  id bigint generated always as identity primary key,
  owner uuid default bmr.uid(),            -- 로그인 저장이면 사용자 아이디, 코드 저장이면 null
  slot text,                               -- 로그인 저장의 슬롯 이름 (예: auto, chapter1)
  code text,                               -- 코드 저장의 6자리 숫자
  nick text,                               -- 저장한 사람이 적은 이름(선택)
  chapter int not null default 1 check (chapter between 1 and 3),
  play_time int not null default 0,
  data jsonb not null default '{}'::jsonb, -- { v, chapter, playTime, at, data: {...} }
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint saves_kind check (
    (owner is not null and slot is not null and code is null)
    or (owner is null and code is not null and slot is null)
  ),
  constraint saves_code_format check (code is null or code ~ '^[0-9]{6}$')
);

create unique index if not exists saves_owner_slot_key on frost_survival.saves (owner, slot);
create unique index if not exists saves_code_key on frost_survival.saves (code);
create index if not exists saves_updated_idx on frost_survival.saves (updated_at desc);

alter table frost_survival.saves enable row level security;

-- 로그인한 사람: 내 세이브만 읽고 쓰고 지웁니다 (코드 세이브 행은 owner 가 null 이라 여기 걸리지 않습니다)
drop policy if exists "내 세이브 읽기" on frost_survival.saves;
create policy "내 세이브 읽기" on frost_survival.saves
  for select to authenticated using (owner = (select bmr.uid()));

drop policy if exists "내 세이브 쓰기" on frost_survival.saves;
create policy "내 세이브 쓰기" on frost_survival.saves
  for insert to authenticated with check (owner = (select bmr.uid()));

drop policy if exists "내 세이브 고치기" on frost_survival.saves;
create policy "내 세이브 고치기" on frost_survival.saves
  for update to authenticated using (owner = (select bmr.uid())) with check (owner = (select bmr.uid()));

drop policy if exists "내 세이브 지우기" on frost_survival.saves;
create policy "내 세이브 지우기" on frost_survival.saves
  for delete to authenticated using (owner = (select bmr.uid()));

grant select, insert, update, delete on frost_survival.saves to authenticated;

-- 코드 저장 (로그인 없이). 같은 코드로 다시 저장하면 덮어씁니다.
create or replace function frost_survival.save_code_put(
  p_code text,
  p_chapter int,
  p_play_time int,
  p_data jsonb,
  p_nick text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text := regexp_replace(coalesce(p_code, ''), '[^0-9]', '', 'g');
begin
  if length(v_code) <> 6 then
    raise exception '코드는 숫자 6자리여야 합니다' using errcode = '22023';
  end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception '저장 내용이 비어 있습니다' using errcode = '22023';
  end if;
  if octet_length(p_data::text) > 65536 then
    raise exception '저장 내용이 너무 큽니다' using errcode = '22023';
  end if;

  insert into frost_survival.saves (owner, slot, code, nick, chapter, play_time, data, updated_at)
  values (
    null, null, v_code, left(coalesce(p_nick, ''), 12),
    greatest(1, least(3, coalesce(p_chapter, 1))),
    greatest(0, coalesce(p_play_time, 0)),
    p_data, now()
  )
  on conflict (code) do update
    set chapter = excluded.chapter,
        play_time = excluded.play_time,
        data = excluded.data,
        nick = excluded.nick,
        updated_at = now();

  -- 오래된 코드 세이브는 이때 함께 정리합니다 (60일)
  delete from frost_survival.saves
   where code is not null and updated_at < now() - interval '60 days';

  return jsonb_build_object('ok', true, 'code', v_code);
end;
$$;

-- 코드로 불러오기 (코드를 정확히 아는 사람만)
create or replace function frost_survival.save_code_get(p_code text)
returns table (chapter int, play_time int, data jsonb, nick text, updated_at timestamptz)
language sql
security definer
stable
set search_path = ''
as $$
  select s.chapter, s.play_time, s.data, s.nick, s.updated_at
    from frost_survival.saves s
   where s.code = regexp_replace(coalesce(p_code, ''), '[^0-9]', '', 'g')
   limit 1;
$$;

grant execute on function frost_survival.save_code_put(text, int, int, jsonb, text) to anon, authenticated;
grant execute on function frost_survival.save_code_get(text) to anon, authenticated;
