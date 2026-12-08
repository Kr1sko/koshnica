-- Инфлаченко: кръг за споделяне на офертите, прочетени от приложенията на магазините.
-- Пуска се веднъж в Supabase → SQL Editor. Може и повторно. Не зависи от schema.sql (акаунтите).
--
-- Няма вход: който има кода на кръга, чете и добавя. Кодът е 12 случайни знака и не се вижда отникъде —
-- таблиците са затворени за ключа в приложението, достъпът е само през функциите долу.
-- Пазят се само оферти (продукт, цена, срок). Без имена, имейли, карти и екрани.

create table if not exists public.circles (
  code text primary key,
  created_at timestamptz not null default now()
);

-- Всеки телефон пази своето последно четене на всяко приложение; сглобяват се в приложението.
create table if not exists public.circle_reads (
  code text not null references public.circles on delete cascade,
  device uuid not null,
  pkg text not null,
  at bigint not null, -- кога е прочетено (ms)
  offers jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (code, device, pkg)
);

alter table public.circles enable row level security;
alter table public.circle_reads enable row level security;
revoke all on public.circles, public.circle_reads from anon, authenticated;

create or replace function public.circle_new() returns text
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if (select count(*) from circles) >= 300 then raise exception 'Няма място за нови кръгове'; end if;
  c := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
  insert into circles (code) values (c);
  return c;
end $$;

create or replace function public.circle_put(p_code text, p_device uuid, p_pkg text, p_at bigint, p_offers jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from circles where code = p_code) then raise exception 'Няма такъв кръг'; end if;
  if p_pkg not in ('com.fantastico.fclub', 'bg.billa.app', 'com.kaufland.Kaufland', 'com.lidl.eci.lidlplus') then
    raise exception 'Непознато приложение';
  end if;
  if p_at is null or p_at > (extract(epoch from now()) * 1000)::bigint + 86400000 then raise exception 'Грешен час'; end if;
  if coalesce(jsonb_typeof(p_offers), '') <> 'array' then raise exception 'Грешни данни'; end if;
  if jsonb_array_length(p_offers) > 4000 or length(p_offers::text) > 2000000 then raise exception 'Твърде много данни'; end if;
  delete from circle_reads where code = p_code and updated_at < now() - interval '60 days';
  if (select count(distinct device) from circle_reads where code = p_code and device <> p_device) >= 30 then
    raise exception 'Кръгът е пълен';
  end if;
  insert into circle_reads (code, device, pkg, at, offers) values (p_code, p_device, p_pkg, p_at, p_offers)
  on conflict (code, device, pkg) do update set at = excluded.at, offers = excluded.offers, updated_at = now();
end $$;

-- Четенията на другите телефони. Номерата на телефоните не се връщат: с тях се пише.
create or replace function public.circle_get(p_code text, p_device uuid) returns table (pkg text, at bigint, offers jsonb)
language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from circles where code = p_code) then raise exception 'Няма такъв кръг'; end if;
  return query select r.pkg, r.at, r.offers from circle_reads r
    where r.code = p_code and r.device <> p_device and r.updated_at > now() - interval '60 days'
    order by r.at desc;
end $$;

-- „Изтрий“ за едно приложение или (p_pkg = null) излизане от кръга.
create or replace function public.circle_drop(p_code text, p_device uuid, p_pkg text) returns void
language sql security definer set search_path = public as $$
  delete from circle_reads where code = p_code and device = p_device and (p_pkg is null or pkg = p_pkg);
$$;

revoke all on function public.circle_new(), public.circle_put(text, uuid, text, bigint, jsonb),
  public.circle_get(text, uuid), public.circle_drop(text, uuid, text) from public;
grant execute on function public.circle_new(), public.circle_put(text, uuid, text, bigint, jsonb),
  public.circle_get(text, uuid), public.circle_drop(text, uuid, text) to anon, authenticated;
