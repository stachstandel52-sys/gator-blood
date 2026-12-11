-- Gator Blood : suivi de bankroll et coaching.
-- À coller une fois dans Supabase > SQL Editor > Run (relançable sans risque).
-- Toutes les tables sont préfixées gb_ pour cohabiter avec les autres apps du projet.
--
-- Droits :
--   * Coach (email ci-dessous) : lit tout ; écrit les joueurs, leaks, mesures, reviews, trainers.
--   * Joueur (email ajouté par le coach dans gb_players) : écrit ses rooms, dépôts/retraits
--     et relevés du soir ; lit ses leaks, reviews et trainers ; enregistre ses essais de trainer.
--   * Toute autre personne connectée ne voit rien.

create or replace function public.gb_me() returns text
language sql stable as $$ select lower(coalesce(auth.jwt() ->> 'email', '')) $$;

create or replace function public.gb_is_coach() returns boolean
language sql stable as $$ select public.gb_me() = 'stachstandel52@gmail.com' $$;

create table if not exists public.gb_players (
  email text primary key check (email = lower(email) and email like '%@%'),
  name text not null check (char_length(name) between 1 and 60),
  created_at timestamptz not null default now()
);

create or replace function public.gb_is_player() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.gb_players where email = public.gb_me())
$$;

-- Rooms sur lesquelles le joueur joue.
create table if not exists public.gb_rooms (
  id uuid primary key default gen_random_uuid(),
  player_email text not null default public.gb_me() references public.gb_players(email) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  currency text not null default 'EUR' check (currency in ('EUR','USD','GBP','CAD','CHF')),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  unique (player_email, name)
);

-- Dépôts (montant > 0) et retraits (montant < 0 côté calcul, kind = 'withdrawal').
create table if not exists public.gb_transactions (
  id uuid primary key default gen_random_uuid(),
  player_email text not null default public.gb_me() references public.gb_players(email) on delete cascade,
  room_id uuid not null references public.gb_rooms(id) on delete cascade,
  kind text not null default 'deposit' check (kind in ('deposit','withdrawal')),
  amount numeric(12,2) not null check (amount > 0),
  day date not null default current_date,
  note text check (char_length(note) <= 300),
  created_at timestamptz not null default now()
);

-- Relevé du soir : solde de chaque room, un par room et par jour.
create table if not exists public.gb_snapshots (
  id uuid primary key default gen_random_uuid(),
  player_email text not null default public.gb_me() references public.gb_players(email) on delete cascade,
  room_id uuid not null references public.gb_rooms(id) on delete cascade,
  day date not null default current_date,
  balance numeric(12,2) not null check (balance >= 0),
  note text check (char_length(note) <= 300),
  created_at timestamptz not null default now(),
  unique (room_id, day)
);

-- Leaks identifiés par le coach.
create table if not exists public.gb_leaks (
  id uuid primary key default gen_random_uuid(),
  player_email text not null references public.gb_players(email) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  description text check (char_length(description) <= 4000),
  metric text check (char_length(metric) <= 120),          -- ex. « Fold to 3bet BTN (%) »
  target numeric(10,2),                                    -- objectif chiffré
  higher_is_better boolean not null default false,
  status text not null default 'active' check (status in ('active','fixed','paused')),
  created_at timestamptz not null default now()
);

-- Mesure hebdomadaire d'un leak (stat de tracker, nombre d'erreurs, note…).
create table if not exists public.gb_leak_scores (
  id uuid primary key default gen_random_uuid(),
  leak_id uuid not null references public.gb_leaks(id) on delete cascade,
  week date not null,                                      -- lundi de la semaine
  value numeric(10,2) not null,
  sample text check (char_length(sample) <= 60),           -- ex. « 2 300 mains »
  note text check (char_length(note) <= 2000),
  created_at timestamptz not null default now(),
  unique (leak_id, week)
);

-- Reviews de mains (outil de review à venir) : contenu libre en JSON.
create table if not exists public.gb_reviews (
  id uuid primary key default gen_random_uuid(),
  player_email text not null references public.gb_players(email) on delete cascade,
  leak_id uuid references public.gb_leaks(id) on delete set null,
  title text not null check (char_length(title) between 1 and 160),
  week date,
  body text,
  data jsonb,
  created_at timestamptz not null default now()
);

-- Trainers personnalisés (à venir) et essais du joueur.
create table if not exists public.gb_trainers (
  id uuid primary key default gen_random_uuid(),
  player_email text not null references public.gb_players(email) on delete cascade,
  leak_id uuid references public.gb_leaks(id) on delete set null,
  title text not null check (char_length(title) between 1 and 160),
  kind text not null default 'spots',
  data jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.gb_trainer_attempts (
  id uuid primary key default gen_random_uuid(),
  player_email text not null default public.gb_me() references public.gb_players(email) on delete cascade,
  trainer_id uuid not null references public.gb_trainers(id) on delete cascade,
  score numeric(6,2),
  answers jsonb,
  created_at timestamptz not null default now()
);

create index if not exists gb_tx_room on public.gb_transactions(room_id, day);
create index if not exists gb_snap_room on public.gb_snapshots(room_id, day);
create index if not exists gb_scores_leak on public.gb_leak_scores(leak_id, week);

-- Sécurité ligne par ligne.
do $$ declare t text; begin
  foreach t in array array['gb_players','gb_rooms','gb_transactions','gb_snapshots','gb_leaks',
                           'gb_leak_scores','gb_reviews','gb_trainers','gb_trainer_attempts'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- Joueurs : le coach gère, le joueur voit sa ligne.
drop policy if exists gb_players_coach on public.gb_players;
create policy gb_players_coach on public.gb_players for all to authenticated
  using (public.gb_is_coach()) with check (public.gb_is_coach());
drop policy if exists gb_players_self on public.gb_players;
create policy gb_players_self on public.gb_players for select to authenticated
  using (email = public.gb_me());

-- Données saisies par le joueur : il les gère, le coach les lit.
do $$ declare t text; begin
  foreach t in array array['gb_rooms','gb_transactions','gb_snapshots'] loop
    execute format('drop policy if exists %I on public.%I', t || '_player', t);
    execute format('create policy %I on public.%I for all to authenticated
      using (player_email = public.gb_me() and public.gb_is_player())
      with check (player_email = public.gb_me() and public.gb_is_player())', t || '_player', t);
    execute format('drop policy if exists %I on public.%I', t || '_coach', t);
    execute format('create policy %I on public.%I for select to authenticated
      using (public.gb_is_coach())', t || '_coach', t);
  end loop;
end $$;

-- Coaching : le coach gère, le joueur lit ce qui le concerne.
do $$ declare t text; begin
  foreach t in array array['gb_leaks','gb_reviews','gb_trainers'] loop
    execute format('drop policy if exists %I on public.%I', t || '_coach', t);
    execute format('create policy %I on public.%I for all to authenticated
      using (public.gb_is_coach()) with check (public.gb_is_coach())', t || '_coach', t);
    execute format('drop policy if exists %I on public.%I', t || '_player', t);
    execute format('create policy %I on public.%I for select to authenticated
      using (player_email = public.gb_me())', t || '_player', t);
  end loop;
end $$;

drop policy if exists gb_leak_scores_coach on public.gb_leak_scores;
create policy gb_leak_scores_coach on public.gb_leak_scores for all to authenticated
  using (public.gb_is_coach()) with check (public.gb_is_coach());
drop policy if exists gb_leak_scores_player on public.gb_leak_scores;
create policy gb_leak_scores_player on public.gb_leak_scores for select to authenticated
  using (exists (select 1 from public.gb_leaks l where l.id = leak_id and l.player_email = public.gb_me()));

drop policy if exists gb_attempts_player on public.gb_trainer_attempts;
create policy gb_attempts_player on public.gb_trainer_attempts for all to authenticated
  using (player_email = public.gb_me() and public.gb_is_player())
  with check (player_email = public.gb_me() and public.gb_is_player());
drop policy if exists gb_attempts_coach on public.gb_trainer_attempts;
create policy gb_attempts_coach on public.gb_trainer_attempts for select to authenticated
  using (public.gb_is_coach());

-- Séances de coaching planifiées (le coach gère, le joueur voit les siennes).
create table if not exists public.gb_sessions (
  id uuid primary key default gen_random_uuid(),
  player_email text not null references public.gb_players(email) on delete cascade,
  starts_at timestamptz not null,
  duration_min int not null default 60 check (duration_min between 10 and 600),
  title text not null default 'Coaching session' check (char_length(title) between 1 and 120),
  note text check (char_length(note) <= 2000),
  link text check (char_length(link) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists gb_sessions_time on public.gb_sessions(player_email, starts_at);
alter table public.gb_sessions enable row level security;
revoke all on public.gb_sessions from anon;
grant select, insert, update, delete on public.gb_sessions to authenticated;
drop policy if exists gb_sessions_coach on public.gb_sessions;
create policy gb_sessions_coach on public.gb_sessions for all to authenticated
  using (public.gb_is_coach()) with check (public.gb_is_coach());
drop policy if exists gb_sessions_player on public.gb_sessions;
create policy gb_sessions_player on public.gb_sessions for select to authenticated
  using (player_email = public.gb_me());
