-- Кошница: акаунти, кошници и споделяне.
-- Пуска се веднъж в Supabase → SQL Editor → New query → постави целия файл → Run.
-- Може да се пусне и повторно: всичко е „if not exists“ / „or replace“.
--
-- Модел:
--   * всеки акаунт има профил (име + настройки: град, карти, вериги) и своя кошница („Моята кошница“);
--   * собственикът споделя кошницата си с код за покана; който въведе кода, става член и може да добавя/мени;
--   * всеки вижда само кошниците, в които е член (защита на ниво ред, RLS).

-- ---------------------------------------------------------------- таблици

create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null default '',
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.lists (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null default 'Моята кошница',
  created_at timestamptz not null default now()
);

create table if not exists public.list_members (
  list_id uuid not null references public.lists on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  role text not null check (role in ('owner', 'editor')),
  joined_at timestamptz not null default now(),
  primary key (list_id, user_id)
);
create index if not exists list_members_user on public.list_members (user_id);

-- Продукт от кошницата; data е обектът BasketItem от приложението (app/lib/types.ts).
create table if not exists public.items (
  id text primary key,
  list_id uuid not null references public.lists on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);
create index if not exists items_list on public.items (list_id);

create table if not exists public.invites (
  code text primary key,
  list_id uuid not null references public.lists on delete cascade,
  created_by uuid not null default auth.uid() references auth.users on delete cascade,
  expires_at timestamptz not null default now() + interval '7 days'
);

-- ---------------------------------------------------------------- помощни функции

-- Член ли съм на кошницата. security definer, за да не се връща правилото в себе си.
create or replace function public.is_member(l uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.list_members where list_id = l and user_id = auth.uid());
$$;

create or replace function public.touch() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;

drop trigger if exists items_touch on public.items;
create trigger items_touch before insert or update on public.items
  for each row execute function public.touch();

-- Собственикът става член на кошницата си.
create or replace function public.on_list_created() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.list_members (list_id, user_id, role) values (new.id, new.owner, 'owner')
  on conflict do nothing;
  return new;
end $$;

drop trigger if exists list_owner on public.lists;
create trigger list_owner after insert on public.lists
  for each row execute function public.on_list_created();

-- Нов акаунт: профил с име от имейла + своя кошница.
create or replace function public.on_user_created() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, name) values (new.id, split_part(coalesce(new.email, ''), '@', 1))
  on conflict do nothing;
  insert into public.lists (owner, name) values (new.id, 'Моята кошница');
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.on_user_created();

-- Покана: 6 знака без лесни за бъркане (0/O, 1/I/L). Важи 7 дни.
create or replace function public.create_invite(p_list uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  abc constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  c text;
begin
  if auth.uid() is null or not public.is_member(p_list) then
    raise exception 'Нямаш достъп до тази кошница';
  end if;
  delete from public.invites where expires_at < now();
  loop
    c := '';
    for i in 1..6 loop
      c := c || substr(abc, 1 + floor(random() * length(abc))::int, 1);
    end loop;
    exit when not exists (select 1 from public.invites where code = c);
  end loop;
  insert into public.invites (code, list_id, created_by) values (c, p_list, auth.uid());
  return c;
end $$;

-- Влизане в споделена кошница с код.
create or replace function public.join_list(p_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  l uuid;
begin
  if auth.uid() is null then
    raise exception 'Влез в акаунта си';
  end if;
  select list_id into l from public.invites
   where code = upper(trim(p_code)) and expires_at > now();
  if l is null then
    raise exception 'Невалиден или изтекъл код';
  end if;
  insert into public.list_members (list_id, user_id, role) values (l, auth.uid(), 'editor')
  on conflict do nothing;
  return l;
end $$;

revoke all on function public.create_invite(uuid) from public, anon;
revoke all on function public.join_list(text) from public, anon;
grant execute on function public.create_invite(uuid) to authenticated;
grant execute on function public.join_list(text) to authenticated;

-- ---------------------------------------------------------------- правила (RLS)

alter table public.profiles enable row level security;
alter table public.lists enable row level security;
alter table public.list_members enable row level security;
alter table public.items enable row level security;
alter table public.invites enable row level security;

-- Профил: своя, плюс имената на хората, с които споделяш кошница.
drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated using (
  id = auth.uid() or exists (
    select 1 from public.list_members a
    join public.list_members b on a.list_id = b.list_id
    where a.user_id = auth.uid() and b.user_id = profiles.id
  )
);
drop policy if exists profiles_write on public.profiles;
create policy profiles_write on public.profiles for insert to authenticated with check (id = auth.uid());
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- Кошници: вижда ги всеки член; създава, преименува и трие само собственикът.
drop policy if exists lists_read on public.lists;
create policy lists_read on public.lists for select to authenticated using (public.is_member(id));
drop policy if exists lists_insert on public.lists;
create policy lists_insert on public.lists for insert to authenticated with check (owner = auth.uid());
drop policy if exists lists_update on public.lists;
create policy lists_update on public.lists for update to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid());
drop policy if exists lists_delete on public.lists;
create policy lists_delete on public.lists for delete to authenticated using (owner = auth.uid());

-- Членове: виждат се помежду си. Добавяне — само с покана (join_list).
-- Махане: сам напускаш, или собственикът маха някого (но не и себе си).
drop policy if exists members_read on public.list_members;
create policy members_read on public.list_members for select to authenticated using (public.is_member(list_id));
drop policy if exists members_delete on public.list_members;
create policy members_delete on public.list_members for delete to authenticated using (
  (user_id = auth.uid() and role <> 'owner')
  or (role <> 'owner' and exists (select 1 from public.lists where id = list_id and owner = auth.uid()))
);

-- Продукти: всеки член чете и пише.
drop policy if exists items_all on public.items;
create policy items_all on public.items for all to authenticated
  using (public.is_member(list_id)) with check (public.is_member(list_id));

-- Покани: виждаш само своите (присъединяването е през join_list).
drop policy if exists invites_read on public.invites;
create policy invites_read on public.invites for select to authenticated using (created_by = auth.uid());
drop policy if exists invites_delete on public.invites;
create policy invites_delete on public.invites for delete to authenticated using (created_by = auth.uid());

-- ---------------------------------------------------------------- живо обновяване

-- Когато единият добави продукт, другият го вижда веднага.
do $$
begin
  alter publication supabase_realtime add table public.items;
exception when duplicate_object then null;
end $$;
