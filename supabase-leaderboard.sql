-- Supabase 排行榜資料表
-- 用法：Supabase Dashboard → SQL Editor → 貼上本檔案全部內容 → Run
-- 之後遊戲（GitHub Pages / 本機）用專案的 anon key 讀寫這張表（RLS 已開放公開讀寫給 anon）

create table if not exists public.leaderboard (
  id         bigint generated always as identity primary key,
  nickname   text not null check (char_length(nickname) between 1 and 12),
  score      integer not null check (score >= 0),
  seconds    integer not null default 0 check (seconds >= 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_leaderboard_rank
  on public.leaderboard (score desc, seconds desc, created_at asc);

-- 啟用列級安全（RLS），並開放前端 anon key 公開讀取與新增（遊戲為純前端，不需登入）
alter table public.leaderboard enable row level security;

drop policy if exists "leaderboard public read" on public.leaderboard;
create policy "leaderboard public read"
  on public.leaderboard for select
  using (true);

drop policy if exists "leaderboard public insert" on public.leaderboard;
create policy "leaderboard public insert"
  on public.leaderboard for insert
  with check (true);

grant select, insert on public.leaderboard to anon;
grant select, insert on public.leaderboard to authenticated;
grant usage, select on sequence public.leaderboard_id_seq to anon;
grant usage, select on sequence public.leaderboard_id_seq to authenticated;

-- （可選）測試資料，執行後可在 Table Editor 看到：
-- insert into public.leaderboard (nickname, score, seconds) values ('小騎士', 100, 30);
