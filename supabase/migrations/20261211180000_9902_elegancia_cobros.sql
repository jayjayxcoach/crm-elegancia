-- manifest: Elegancia — Finanzas cuenta COBROS reales: UN COBRO POR CAPTURA de pago que manda la clienta (comprobante). Cada captura leída (messages.media_derived_text) se vuelve una fila con su día, monto en su moneda, dólares, método (y con él quién recibe la plata), número de transacción y la captura adjunta. La misma transacción mandada dos veces queda como posible duplicado y no suma; lo que no tiene captura no suma. Las ventas (negocios en Pagado) se cuelgan del cobro como partes (invitación / adicional) pero el total sale de los cobros. Disparadores sin HTTP; se corrige a mano desde Finanzas.

-- ─── 1. Cobros ───────────────────────────────────────────────────────────────
create table if not exists public.elegancia_cobros (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  contact_id uuid references public.contacts(id) on delete set null,
  pagado_at timestamptz not null,
  metodo text not null default 'sin_dato'
    check (metodo in ('payphone','nequi','transferencia_ec','paypal','sin_dato')),
  monto_cents bigint not null check (monto_cents >= 0),       -- en la moneda en que pagó
  moneda text not null default 'USD' check (moneda ~ '^[A-Z]{3}$'),
  usd_cents integer not null check (usd_cents >= 0),           -- con la tasa del día del pago
  comision_cents integer not null default 0 check (comision_cents >= 0),
  pais text,
  comprobante text,
  nota text,
  -- ok: cuenta · revisar: cuenta, le falta un dato · posible_duplicado: NO cuenta hasta que Jay diga · anulado: no cuenta
  estado text not null default 'ok' check (estado in ('ok','revisar','posible_duplicado','anulado')),
  motivo text,
  origen text not null default 'auto' check (origen in ('auto','a_mano')),
  editado_a_mano boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists elegancia_cobros_org_fecha_idx on public.elegancia_cobros (organization_id, pagado_at desc);
create index if not exists elegancia_cobros_contacto_idx on public.elegancia_cobros (organization_id, contact_id);

-- ─── 2. Qué venta (negocio) cubre cada parte del cobro ───────────────────────
create table if not exists public.elegancia_cobro_ventas (
  lead_id uuid primary key references public.crm_leads(id) on delete cascade,
  cobro_id uuid not null references public.elegancia_cobros(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  usd_cents integer not null check (usd_cents >= 0),
  es_adicional boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists elegancia_cobro_ventas_cobro_idx on public.elegancia_cobro_ventas (cobro_id);

-- ─── 3. RLS: se lee dentro de la organización; se escribe por el disparador y por la ruta (service role) ──
alter table public.elegancia_cobros enable row level security;
alter table public.elegancia_cobro_ventas enable row level security;
drop policy if exists tenant_isolation_elegancia_cobros_all on public.elegancia_cobros;
create policy tenant_isolation_elegancia_cobros_all on public.elegancia_cobros
  for select to authenticated using (organization_id in (select public.fn_user_org_ids()));
drop policy if exists tenant_isolation_elegancia_cobro_ventas_all on public.elegancia_cobro_ventas;
create policy tenant_isolation_elegancia_cobro_ventas_all on public.elegancia_cobro_ventas
  for select to authenticated using (organization_id in (select public.fn_user_org_ids()));
revoke all on public.elegancia_cobros, public.elegancia_cobro_ventas from anon;
revoke insert, update, delete, truncate on public.elegancia_cobros, public.elegancia_cobro_ventas from authenticated;
grant select on public.elegancia_cobros, public.elegancia_cobro_ventas to authenticated;
grant all on public.elegancia_cobros, public.elegancia_cobro_ventas to service_role;

-- ─── 4. Ayudantes puros ──────────────────────────────────────────────────────
-- Método por lo escrito al confirmar el pago (won_reason). Lo que no se reconoce queda sin_dato (se pide revisar).
create or replace function public.fn_elegancia_metodo_de(p_texto text)
 returns text language sql immutable set search_path to 'public', 'pg_temp'
as $$
  select case
    when p_texto ~* 'nequi' then 'nequi'
    when p_texto ~* 'paypal' then 'paypal'
    when p_texto ~* '(payphone|ppls\.me|tarjeta|link de pago)' then 'payphone'
    when p_texto ~* '(transferencia|dep[oó]sito|banco)' then 'transferencia_ec'
    else 'sin_dato' end
$$;

-- País por etiqueta y, si no, por el prefijo del teléfono.
create or replace function public.fn_elegancia_pais_de(p_tags text[], p_telefono text)
 returns text language sql immutable set search_path to 'public', 'pg_temp'
as $$
  select coalesce(
    (select case t when 'ecuador' then 'Ecuador' when 'colombia' then 'Colombia' when 'panama' then 'Panamá'
                   when 'peru' then 'Perú' when 'mexico' then 'México' when 'guatemala' then 'Guatemala'
                   when 'venezuela' then 'Venezuela' when 'chile' then 'Chile' when 'usa' then 'Estados Unidos' end
       from unnest(coalesce(p_tags, '{}'::text[])) t
      where t in ('ecuador','colombia','panama','peru','mexico','guatemala','venezuela','chile','usa') limit 1),
    (select case
       when d like '593%' then 'Ecuador' when d like '57%' then 'Colombia' when d like '507%' then 'Panamá'
       when d like '51%' then 'Perú' when d like '52%' then 'México' when d like '502%' then 'Guatemala'
       when d like '503%' then 'El Salvador' when d like '504%' then 'Honduras' when d like '505%' then 'Nicaragua'
       when d like '506%' then 'Costa Rica' when d like '58%' then 'Venezuela' when d like '56%' then 'Chile'
       when d like '54%' then 'Argentina' when d like '591%' then 'Bolivia' when d like '595%' then 'Paraguay'
       when d like '598%' then 'Uruguay' when d like '34%' then 'España' when d like '1%' then 'Estados Unidos'
       end
       from (select regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g') d) x where d <> ''))
$$;

-- Comisión de la plataforma: PayPhone 2,82 USD en 49 → 5,755 % en proporción; Nequi, transferencia y otros 0.
create or replace function public.fn_elegancia_comision(p_metodo text, p_usd_cents integer)
 returns integer language sql immutable set search_path to 'public', 'pg_temp'
as $$ select case when p_metodo = 'payphone' then round(p_usd_cents * 0.05755)::integer else 0 end $$;

-- ─── 5. Columnas de la captura y estado «por confirmar» ──────────────────────
alter table public.elegancia_cobros add column if not exists comprobante_mensaje_id uuid references public.messages(id) on delete set null;
alter table public.elegancia_cobros add column if not exists ref_clave text;      -- solo los dígitos del número de transacción
alter table public.elegancia_cobros drop constraint if exists elegancia_cobros_estado_check;
alter table public.elegancia_cobros add constraint elegancia_cobros_estado_check
  check (estado in ('ok','revisar','por_confirmar','posible_duplicado','anulado'));
create unique index if not exists elegancia_cobros_captura_uidx on public.elegancia_cobros (comprobante_mensaje_id)
  where comprobante_mensaje_id is not null;
create index if not exists elegancia_cobros_ref_idx on public.elegancia_cobros (organization_id, ref_clave) where ref_clave is not null;

-- El modelo viejo (un cobro por negocio en Pagado) se retira: el cobro nace de la captura.
drop trigger if exists trg_elegancia_cobro_de_la_venta on public.crm_leads;
drop function if exists public.fn_elegancia_cobro_de_la_venta();

-- ─── 6. Leer la captura (resumen que la IA del CRM ya escribió de la imagen) ──
-- Devuelve null si no es un comprobante de pago a una cuenta del negocio.
create or replace function public.fn_elegancia_leer_captura(p_texto text,
  out monto numeric, out moneda text, out metodo text, out referencia text)
 language plpgsql immutable set search_path to 'public', 'pg_temp'
as $$
declare
  t text := coalesce(p_texto, '');
  n text;
begin
  if t !~* '(comprovante|comprobante|recibo|pagamento aprovado|pago aprobado)'
     or t !~* '(santiago|villarreal|april|grueso|invitaciones de amor|payphone|nequi|316 ?821 ?3758)' then
    return;
  end if;
  n := coalesce(substring(t from 'USD\s*([0-9][0-9.,]*)'), substring(t from '([0-9][0-9.,]*)\s*USD'),
                substring(t from '\$\s*([0-9][0-9.,]*)'), substring(t from '([0-9][0-9.,]*)\s*COP'));
  n := regexp_replace(coalesce(n, ''), '[.,]+$', '');
  if n = '' then return; end if;
  if n ~ '^\d{1,3}(\.\d{3})+(,\d{1,2})?$' then n := replace(replace(n, '.', ''), ',', '.');
  elsif n ~ '^\d{1,3}(,\d{3})+(\.\d{1,2})?$' then n := replace(n, ',', '');
  elsif n ~ '^\d+,\d{1,2}$' then n := replace(n, ',', '.');
  end if;
  if n !~ '^\d+(\.\d+)?$' then return; end if;
  monto := n::numeric;
  if monto <= 0 then monto := null; return; end if;
  moneda := case when t ~* '(nequi|\mCOP\M|bancolombia|daviplata)' or monto >= 1000 then 'COP' else 'USD' end;
  -- «pagamento aprovado … Invitaciones de Amor … transação» sin nombrar la plataforma = la página de PayPhone
  metodo := case when t ~* 'payphone' then 'payphone' when t ~* 'nequi' then 'nequi' when t ~* 'paypal' then 'paypal'
                 when t ~* 'invitaciones de amor' and t ~* '(transa[çc][ãa]o|autoriza)' then 'payphone'
                 when t ~* '(pichincha|guayaquil|produbanco|pac[ií]fico|banco|transfer)' then 'transferencia_ec'
                 else 'sin_dato' end;
  referencia := coalesce(
    substring(t from '(?i)n[úu]mero de (?:comprovante|transa[çc][ãa]o|refer[êe]ncia)\s*:?\s*([A-Z0-9-]{5,})'),
    substring(t from '(?i)refer[êe]ncia\s*:?\s*([A-Z0-9-]{5,})'),
    substring(t from '(?i)transa[çc][ãa]o[^0-9]{0,25}([0-9]{6,})'),
    substring(t from '\mID\s*:?\s*([0-9]{6,})'),
    substring(t from '(?i)autoriza[çc][ãa]o\s*:?\s*([A-Z0-9-]{5,})'),
    substring(t from '(?i)comprovante[^0-9]{0,12}([A-Z]?[0-9]{6,})'));
end$$;

-- ─── 7. Registrar una captura como cobro (idempotente: una captura = un cobro) ──
create or replace function public.fn_elegancia_registrar_captura(p_mensaje uuid)
 returns uuid language plpgsql security definer set search_path to 'public', 'pg_temp'
as $$
declare
  m       public.messages%rowtype;
  c       record;
  v_id    uuid;
  v_clave text;
  v_tasa  numeric;
  v_usd   integer;
  v_dup   uuid;
  v_estado text;
  v_motivo text;
  v_tags  text[];
  v_tel   text;
begin
  select * into m from public.messages where id = p_mensaje;
  if not found or m.direction <> 'inbound' or m.contact_id is null then return null; end if;
  select id into v_id from public.elegancia_cobros where comprobante_mensaje_id = m.id;
  if found then return v_id; end if;
  select * into c from public.fn_elegancia_leer_captura(m.media_derived_text);
  if c.monto is null then return null; end if;

  v_clave := nullif(regexp_replace(coalesce(c.referencia, ''), '\D', '', 'g'), '');
  if length(v_clave) < 6 then v_clave := null; end if;
  select por_usd into v_tasa from public.tasas_a_usd where tasas_a_usd.moneda = c.moneda;
  v_usd := round(c.monto / coalesce(nullif(v_tasa, 0), 1) * 100);

  -- ¿La misma transacción ya entró? (mismo número, o misma clienta + mismo monto en menos de 6 h)
  select x.id into v_dup from public.elegancia_cobros x
   where x.organization_id = m.organization_id and x.estado <> 'anulado'
     and ((v_clave is not null and x.ref_clave = v_clave)
          or (x.contact_id = m.contact_id and x.moneda = c.moneda and x.monto_cents = round(c.monto * 100)
              and abs(extract(epoch from (x.pagado_at - m.created_at))) < 6 * 3600))
   order by x.pagado_at limit 1;

  if v_dup is not null then
    v_estado := 'posible_duplicado';
    v_motivo := 'La misma transacción ya está en otra captura: no se cuenta dos veces.';
  elsif exists (select 1 from public.crm_leads l where l.organization_id = m.organization_id and l.contact_id = m.contact_id
                  and l.status = 'won' and coalesce(l.closed_at, l.updated_at) > m.created_at - interval '60 days') then
    v_estado := 'ok';
  else
    v_estado := 'por_confirmar';
    v_motivo := 'Captura recibida: cuenta cuando el pago se aprueba (el negocio pasa a Pagado).';
  end if;

  select l.tags into v_tags from public.crm_leads l where l.contact_id = m.contact_id and l.organization_id = m.organization_id
   order by l.created_at desc limit 1;
  select coalesce(ct.phone_whatsapp, ct.phone_number) into v_tel from public.contacts ct where ct.id = m.contact_id;

  insert into public.elegancia_cobros
    (organization_id, contact_id, pagado_at, metodo, monto_cents, moneda, usd_cents, comision_cents, pais,
     comprobante, ref_clave, comprobante_mensaje_id, nota, estado, motivo, origen)
  values
    (m.organization_id, m.contact_id, m.created_at, c.metodo, round(c.monto * 100), c.moneda, v_usd,
     public.fn_elegancia_comision(c.metodo, v_usd), public.fn_elegancia_pais_de(v_tags, v_tel),
     c.referencia, v_clave, m.id, left(m.media_derived_text, 500), v_estado, v_motivo, 'auto')
  on conflict (comprobante_mensaje_id) where comprobante_mensaje_id is not null do nothing
  returning id into v_id;
  if v_id is not null then
    -- si la venta ya estaba en Pagado, se cuelga de este cobro
    perform public.fn_elegancia_unir_venta(x.id) from (
      select l.id from public.crm_leads l
       where l.organization_id = m.organization_id and l.contact_id = m.contact_id and l.status = 'won'
         and not exists (select 1 from public.elegancia_cobro_ventas p where p.lead_id = l.id)
         and coalesce(l.closed_at, l.updated_at) between m.created_at - interval '1 day' and m.created_at + interval '3 days'
       order by coalesce(l.closed_at, l.updated_at)) x;
  end if;
  return v_id;
end$$;

-- ─── 8. Colgar una venta (negocio en Pagado) de su cobro ─────────────────────
-- La venta es la parte (invitación o adicional); el dinero es el cobro. Un pago con dos ventas = un cobro, dos partes.
create or replace function public.fn_elegancia_unir_venta(p_lead uuid)
 returns uuid language plpgsql security definer set search_path to 'public', 'pg_temp'
as $$
declare
  l       public.crm_leads%rowtype;
  v_cobro public.elegancia_cobros%rowtype;
  v_usado integer;
  v_adic  boolean;
begin
  select * into l from public.crm_leads where id = p_lead;
  if not found or l.status <> 'won' or l.contact_id is null then return null; end if;
  if exists (select 1 from public.elegancia_cobro_ventas where lead_id = l.id) then
    return (select cobro_id from public.elegancia_cobro_ventas where lead_id = l.id);
  end if;
  v_adic := 'adicional' = any(coalesce(l.tags, '{}'::text[])) or coalesce(l.title, '') like 'Adicional ·%';

  -- las capturas de esta clienta que esperaban el sí ya cuentan
  update public.elegancia_cobros set estado = 'ok', motivo = null, updated_at = now()
   where organization_id = l.organization_id and contact_id = l.contact_id and estado = 'por_confirmar'
     and not editado_a_mano and pagado_at > coalesce(l.closed_at, now()) - interval '14 days';

  -- el cobro más cercano al cierre con dinero sin repartir
  select x.* into v_cobro from public.elegancia_cobros x
   where x.organization_id = l.organization_id and x.contact_id = l.contact_id and x.estado in ('ok','revisar')
     -- la captura llega justo antes de aprobarse el pago (Kelly: su adicional de dic. NO es la captura de nov.)
     and x.pagado_at between coalesce(l.closed_at, now()) - interval '3 days' and coalesce(l.closed_at, now()) + interval '1 day'
     and x.usd_cents > coalesce((select sum(p.usd_cents) from public.elegancia_cobro_ventas p where p.cobro_id = x.id), 0)
   order by abs(extract(epoch from (x.pagado_at - coalesce(l.closed_at, now()))))
   limit 1;
  if not found then return null; end if;   -- venta sin captura: Finanzas la muestra en «Pagado sin comprobante»
  v_usado := coalesce((select sum(p.usd_cents) from public.elegancia_cobro_ventas p where p.cobro_id = v_cobro.id), 0);
  insert into public.elegancia_cobro_ventas (lead_id, cobro_id, organization_id, usd_cents, es_adicional)
  values (l.id, v_cobro.id, l.organization_id,
          least(greatest(coalesce(l.value_cents, 0), 0), v_cobro.usd_cents - v_usado), v_adic)
  on conflict (lead_id) do nothing;
  return v_cobro.id;
end$$;

-- ─── 9. Disparadores (sin HTTP; nunca frenan el mensaje ni el negocio) ───────
create or replace function public.fn_elegancia_trg_captura()
 returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $$
begin
  perform public.fn_elegancia_registrar_captura(new.id);
  return null;
exception when others then
  raise warning 'elegancia_cobros (captura): % (%)', sqlerrm, new.id;
  return null;
end$$;

create or replace function public.fn_elegancia_trg_venta()
 returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $$
begin
  if new.status = 'won' then
    perform public.fn_elegancia_unir_venta(new.id);
  elsif tg_op = 'UPDATE' and old.status = 'won' then
    delete from public.elegancia_cobro_ventas where lead_id = new.id;   -- el dinero (la captura) sigue registrado
  end if;
  return null;
exception when others then
  raise warning 'elegancia_cobros (venta): % (%)', sqlerrm, new.id;
  return null;
end$$;

revoke execute on function public.fn_elegancia_leer_captura(text), public.fn_elegancia_registrar_captura(uuid),
  public.fn_elegancia_unir_venta(uuid), public.fn_elegancia_trg_captura(), public.fn_elegancia_trg_venta()
  from public, anon, authenticated;
grant execute on function public.fn_elegancia_leer_captura(text), public.fn_elegancia_registrar_captura(uuid),
  public.fn_elegancia_unir_venta(uuid) to service_role;
revoke execute on function public.fn_elegancia_metodo_de(text), public.fn_elegancia_pais_de(text[], text),
  public.fn_elegancia_comision(text, integer) from public, anon;
grant execute on function public.fn_elegancia_metodo_de(text), public.fn_elegancia_pais_de(text[], text),
  public.fn_elegancia_comision(text, integer) to authenticated, service_role;

drop trigger if exists trg_elegancia_captura on public.messages;
create trigger trg_elegancia_captura
  after insert or update of media_derived_text on public.messages
  for each row when (new.direction = 'inbound' and new.media_derived_text is not null)
  execute function public.fn_elegancia_trg_captura();

drop trigger if exists trg_elegancia_venta on public.crm_leads;
create trigger trg_elegancia_venta
  after insert or update of status on public.crm_leads
  for each row execute function public.fn_elegancia_trg_venta();
