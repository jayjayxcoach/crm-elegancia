-- manifest: Elegancia — pagos del enlace internacional (Whop): la captura con recibo pay_… se entiende sola, el aviso firmado de Whop guarda cada pago una sola vez con su comisión real y lo une a su clienta (recibo en el chat, o único enlace enviado en 72 h); con dudas queda por revisar. Reembolsos y disputas dejan de sumar o avisan.
--
-- 24-dic-2026, orden de Jay: «que los nuevos pagos recibidos en el enlace internacional puedan ser registrados
-- efectivamente dentro del CRM». Primer pago: Lissy, 59 USD, comisión 2,43. Su captura no se leyó porque el filtro
-- buscaba «invitaciones de amor» con espacios y la captura decía «invitacionesdeamor.com».

-- ─── 1. Método «whop» ────────────────────────────────────────────────────────
alter table public.elegancia_cobros drop constraint if exists elegancia_cobros_metodo_check;
alter table public.elegancia_cobros add constraint elegancia_cobros_metodo_check
  check (metodo in ('payphone','whop','nequi','transferencia_ec','paypal','sin_dato'));
alter table public.elegancia_retiros drop constraint if exists elegancia_retiros_metodo_check;
alter table public.elegancia_retiros add constraint elegancia_retiros_metodo_check
  check (metodo in ('nequi','transferencia_ec','payphone','whop','paypal'));
-- Un pago de Whop = un solo cobro vivo, pase lo que pase.
create unique index if not exists elegancia_cobros_whop_uidx on public.elegancia_cobros (organization_id, ref_clave)
  where metodo = 'whop' and ref_clave like 'pay\_%' and estado not in ('anulado','posible_duplicado');

create or replace function public.fn_elegancia_metodo_de(p_texto text)
 returns text language sql immutable set search_path to 'public', 'pg_temp'
as $$
  select case
    when p_texto ~* '(\mwhop\M|enlace (de pago )?internacional|/internacional/)' or p_texto ~ 'pay_[A-Za-z0-9]{8,}' then 'whop'
    when p_texto ~* 'nequi' then 'nequi'
    when p_texto ~* 'paypal' then 'paypal'
    when p_texto ~* '(payphone|ppls\.me|tarjeta|link de pago)' then 'payphone'
    when p_texto ~* '(transferencia|dep[oó]sito|banco)' then 'transferencia_ec'
    else 'sin_dato' end
$$;

-- Whop: 0,30 fijos + 3,61 % = los 2,43 de 59 USD del primer pago. Solo mientras Whop no informe la exacta.
create or replace function public.fn_elegancia_comision(p_metodo text, p_usd_cents integer)
 returns integer language sql immutable set search_path to 'public', 'pg_temp'
as $$
  select case when p_metodo = 'payphone' then round(p_usd_cents * 0.05755)::integer
              when p_metodo = 'whop' and p_usd_cents > 0 then least(p_usd_cents, 30 + round(p_usd_cents * 0.0361)::integer)
              else 0 end
$$;

-- ─── 2. Leer la captura ──────────────────────────────────────────────────────
create or replace function public.fn_elegancia_leer_captura(p_texto text,
  out monto numeric, out moneda text, out metodo text, out referencia text)
 language plpgsql immutable set search_path to 'public', 'pg_temp'
as $$
declare
  t text := coalesce(p_texto, '');
  n text;
  v_pay text := substring(t from 'pay_[A-Za-z0-9]{8,}');       -- el recibo de Whop: la señal del enlace internacional
  v_whop boolean := v_pay is not null or t ~* '\mwhop\M';
  c_monedas constant text := 'MXN|PEN|GTQ|CRC|CLP|ARS|BRL|COP|EUR|DOP|BOB|HNL|NIO|PYG|UYU|VES|CAD|GBP';
begin
  if t !~* '(comprovante|comprobante|recibo|pagamento aprovado|pago aprobado)'
     or (not v_whop and t !~* '(santiago|villarreal|april|grueso|invitaciones ?de ?amor|payphone|nequi|316 ?821 ?3758)') then
    return;
  end if;
  if v_whop and t ~* '(rechazad|recusad|declinad|declined|failed|falhou|fall[oó]\M)' then return; end if;
  if v_whop then
    n := coalesce(substring(t from '([0-9][0-9.,]*)\s*USD'), substring(t from 'USD\s*\$?\s*([0-9][0-9.,]*)'));
    if n is not null then moneda := 'USD';
    else
      moneda := upper(substring(t from '[0-9]\s*(' || c_monedas || ')\M'));
      n := substring(t from '([0-9][0-9.,]*)\s*(?:' || c_monedas || ')\M');
      if n is null then
        moneda := upper(substring(t from '\m(' || c_monedas || ')\s*[0-9]'));
        n := substring(t from '\m(?:' || c_monedas || ')\s*([0-9][0-9.,]*)');
      end if;
      if n is null then n := substring(t from '\$\s*([0-9][0-9.,]*)'); moneda := 'USD'; end if;
    end if;
  else
    n := coalesce(substring(t from 'USD\s*([0-9][0-9.,]*)'), substring(t from '([0-9][0-9.,]*)\s*USD'),
                  substring(t from '\$\s*([0-9][0-9.,]*)'), substring(t from '([0-9][0-9.,]*)\s*COP'));
  end if;
  n := regexp_replace(coalesce(n, ''), '[.,]+$', '');
  if n = '' then moneda := null; return; end if;
  if n ~ '^\d{1,3}(\.\d{3})+(,\d{1,2})?$' then n := replace(replace(n, '.', ''), ',', '.');
  elsif n ~ '^\d{1,3}(,\d{3})+(\.\d{1,2})?$' then n := replace(n, ',', '');
  elsif n ~ '^\d+,\d{1,2}$' then n := replace(n, ',', '.');
  end if;
  if n !~ '^\d+(\.\d+)?$' then moneda := null; return; end if;
  monto := n::numeric;
  if monto <= 0 then monto := null; moneda := null; return; end if;
  if v_whop then
    metodo := 'whop';
    referencia := v_pay;
    return;
  end if;
  moneda := case when t ~* '(nequi|\mCOP\M|bancolombia|daviplata)' or monto >= 1000 then 'COP' else 'USD' end;
  -- «pagamento aprovado … Invitaciones de Amor … transação» sin nombrar la plataforma = la página de PayPhone
  metodo := case when t ~* 'payphone' then 'payphone' when t ~* 'nequi' then 'nequi' when t ~* 'paypal' then 'paypal'
                 when t ~* 'invitaciones ?de ?amor' and t ~* '(transa[çc][ãa]o|autoriza)' then 'payphone'
                 when t ~* '(pichincha|guayaquil|produbanco|pac[ií]fico|banco|transfer)' then 'transferencia_ec'
                 else 'sin_dato' end;
  referencia := coalesce(
    substring(t from '(?i)n[úu]mero de (?:compro[vb]ante|transa[çc][ãa]o|transacci[oóÓ]n|refer[êe]ncia)\s*:?\s*([A-Z0-9-]{5,})'),
    substring(t from '(?i)refer[êe]ncia\s*:?\s*([A-Z0-9-]{5,})'),
    substring(t from '(?i)(?:transa[çc][ãa]o|transacci[oóÓ]n)[^0-9]{0,25}([0-9]{6,})'),
    substring(t from '\mID\s*:?\s*([0-9]{6,})'),
    substring(t from '(?i)(?:autoriza[çc][ãa]o|autorizaci[oóÓ]n)\s*:?\s*([A-Z0-9-]{5,})'),
    substring(t from '(?i)compro[vb]ante[^0-9]{0,12}([A-Z]?[0-9]{6,})'));
end$$;

-- ─── 3. Los pagos que informa Whop (uno por pay_…) ───────────────────────────
create table if not exists public.elegancia_pagos_whop (
  pay_id text primary key check (pay_id ~ '^pay_[A-Za-z0-9_]{4,60}$'),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  monto_cents bigint check (monto_cents >= 0),
  moneda text check (moneda ~ '^[A-Z]{3}$'),
  usd_cents integer check (usd_cents >= 0),
  comision_cents integer check (comision_cents >= 0),
  comision_exacta boolean not null default false,
  correo text,
  nombre text,
  pais text,
  plan_id text,
  pagado_at timestamptz,
  contact_id uuid references public.contacts(id) on delete set null,
  conversation_id uuid references public.conversations(id) on delete set null,
  -- recibo: el pay_… llegó en un mensaje del chat · enlace: la única clienta con ese enlace en 72 h · a_mano: lo dijo Jay
  unido_por text check (unido_por in ('recibo','enlace','a_mano')),
  cobro_id uuid references public.elegancia_cobros(id) on delete set null,
  ajustes jsonb not null default '{}'::jsonb,        -- reembolsos (rf_…) y disputas (dspt_…) por su id
  ajuste_avisado text,
  entrega_at timestamptz,                            -- jay-server ya lo pasó al flujo de pago → final
  alerta_at timestamptz,                             -- ya se avisó al grupo que no se sabe de quién es
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.elegancia_pagos_whop is 'Pagos del enlace internacional informados por Whop (aviso firmado). Lo escribe la función whop-pagos.';
create index if not exists elegancia_pagos_whop_contacto_idx on public.elegancia_pagos_whop (organization_id, contact_id);
create index if not exists elegancia_pagos_whop_pendientes_idx on public.elegancia_pagos_whop (created_at) where entrega_at is null;
alter table public.elegancia_pagos_whop enable row level security;
revoke all on public.elegancia_pagos_whop from anon, authenticated;
grant all on public.elegancia_pagos_whop to service_role;

-- Cuánto se devolvió y cómo va la disputa: null si no hay nada.
create or replace function public.fn_elegancia_whop_ajuste_texto(p public.elegancia_pagos_whop)
 returns text language sql stable set search_path to 'public', 'pg_temp'
as $$
  select nullif(concat_ws(' · ',
    (select case when sum((v->>'cents')::bigint) >= p.usd_cents then 'Reembolsado completo en Whop'
                 else 'Whop devolvió ' || to_char(sum((v->>'cents')::bigint) / 100.0, 'FM999990.00') || ' USD' end
       from jsonb_each(p.ajustes) a(k, v)
      where v->>'tipo' = 'reembolso' and coalesce(v->>'estado', '') !~* '(fail|cancel|reject)'
     having sum((v->>'cents')::bigint) > 0),
    (select case when bool_or(v->>'estado' ~* 'lost') then 'Disputa perdida en Whop'
                 when bool_and(v->>'estado' ~* '(won|closed)') then 'Disputa ganada en Whop'
                 else 'La clienta disputó el pago en su banco' end
       from jsonb_each(p.ajustes) a(k, v) where v->>'tipo' = 'disputa' having count(*) > 0)), '')
$$;

-- ─── 4. El cobro de un pago de Whop: lo crea o lo pone al día (siempre el mismo) ──
create or replace function public.fn_elegancia_whop_cobro(p_pay text)
 returns uuid language plpgsql security definer set search_path to 'public', 'pg_temp'
as $$
declare
  p       public.elegancia_pagos_whop%rowtype;
  c       public.elegancia_cobros%rowtype;
  s       public.elegancia_cobros%rowtype;
  v_id    uuid;
  v_ajuste text;
  v_estado text;
  v_motivo text;
  v_msg   uuid;
  v_pais  text;
begin
  select * into p from public.elegancia_pagos_whop where pay_id = p_pay for update;
  if not found or p.usd_cents is null or p.pagado_at is null then return null; end if;   -- llegó antes el reembolso que el pago
  v_ajuste := public.fn_elegancia_whop_ajuste_texto(p);
  v_estado := case when v_ajuste ~ '(Reembolsado completo|Disputa perdida)' then 'anulado'
                   when v_ajuste is not null and v_ajuste <> 'Disputa ganada en Whop' then 'revisar'
                   when p.contact_id is null then 'revisar' else 'ok' end;
  v_motivo := coalesce(case when v_ajuste <> 'Disputa ganada en Whop' then v_ajuste end,
                       case when p.contact_id is null then
                         'Pago del enlace internacional sin saber de qué clienta es: pagó ' || coalesce(p.nombre, 'sin nombre')
                         || coalesce(' (' || p.correo || ')', '') || '. Recibo ' || p.pay_id end);

  v_pais := coalesce(p.pais, (select public.fn_elegancia_pais_de(
      (select l.tags from public.crm_leads l where l.contact_id = ct.id and l.organization_id = p.organization_id
        order by l.created_at desc limit 1), coalesce(ct.phone_whatsapp, ct.phone_number))
    from public.contacts ct where ct.id = p.contact_id));

  select * into c from public.elegancia_cobros x
   where x.organization_id = p.organization_id and (x.id = p.cobro_id or x.ref_clave = p.pay_id)
     and x.estado <> 'posible_duplicado'
   order by (x.id = p.cobro_id) desc nulls last, (x.estado <> 'anulado') desc, x.created_at limit 1;

  -- la captura de esta clienta que llegó antes y no traía bien el recibo: es este mismo pago
  if p.contact_id is not null then
    select * into s from public.elegancia_cobros x
     where x.organization_id = p.organization_id and x.contact_id = p.contact_id and x.id is distinct from c.id
       and x.estado in ('ok','revisar','por_confirmar') and x.metodo in ('whop','sin_dato') and not x.editado_a_mano
       and (x.ref_clave is null or (x.ref_clave like 'pay\_%' and not exists (
              select 1 from public.elegancia_pagos_whop o where o.pay_id = x.ref_clave)))
       and abs(x.usd_cents - p.usd_cents) <= greatest(100, p.usd_cents * 0.08)
       and abs(extract(epoch from (x.pagado_at - p.pagado_at))) < 6 * 3600
     order by abs(extract(epoch from (x.pagado_at - p.pagado_at))) limit 1;
  end if;
  if c.id is null and s.id is not null then c := s; s := null; end if;

  if c.id is null then
    insert into public.elegancia_cobros
      (organization_id, contact_id, pagado_at, metodo, monto_cents, moneda, usd_cents, comision_cents, pais,
       comprobante, ref_clave, nota, estado, motivo, origen)
    values
      (p.organization_id, p.contact_id, p.pagado_at, 'whop', p.monto_cents, p.moneda, p.usd_cents, p.comision_cents, v_pais,
       p.pay_id, p.pay_id, 'Informado por Whop' || case when p.comision_exacta then '' else ' (comisión estimada)' end,
       v_estado, v_motivo, 'auto')
    returning * into c;
  elsif c.editado_a_mano then
    -- lo corregido a mano no se pisa; solo se anota el recibo, y un reembolso o disputa sí cuenta
    update public.elegancia_cobros set ref_clave = p.pay_id,
           estado = case when v_ajuste is not null then v_estado else estado end,
           motivo = case when v_ajuste is not null then v_motivo else motivo end, updated_at = now()
     where id = c.id;
  else
    update public.elegancia_cobros set
           contact_id = coalesce(p.contact_id, contact_id), pagado_at = p.pagado_at, metodo = 'whop',
           monto_cents = p.monto_cents, moneda = p.moneda, usd_cents = p.usd_cents, comision_cents = p.comision_cents,
           pais = coalesce(v_pais, pais), comprobante = p.pay_id, ref_clave = p.pay_id, estado = v_estado, motivo = v_motivo,
           updated_at = now()
     where id = c.id;
  end if;
  v_id := c.id;

  if s.id is not null then
    v_msg := s.comprobante_mensaje_id;
    update public.elegancia_cobros set comprobante_mensaje_id = null, estado = 'anulado', updated_at = now(),
           motivo = 'Es el mismo pago de Whop ' || p.pay_id || ': la captura quedó en ese cobro.' where id = s.id;
    update public.elegancia_cobros set comprobante_mensaje_id = v_msg where id = v_id and comprobante_mensaje_id is null;
    update public.elegancia_cobro_ventas set cobro_id = v_id where cobro_id = s.id;
  end if;

  -- la captura que ya estaba en el chat con este recibo
  update public.elegancia_cobros set comprobante_mensaje_id = (
      select m.id from public.messages m
       where m.organization_id = p.organization_id and m.contact_id = p.contact_id and m.direction = 'inbound'
         and m.created_at > p.pagado_at - interval '1 day' and strpos(coalesce(m.media_derived_text, ''), p.pay_id) > 0
         and not exists (select 1 from public.elegancia_cobros y where y.comprobante_mensaje_id = m.id)
       order by m.created_at limit 1)
   where id = v_id and comprobante_mensaje_id is null and p.contact_id is not null;

  update public.elegancia_pagos_whop set cobro_id = v_id, updated_at = now() where pay_id = p.pay_id and cobro_id is distinct from v_id;

  if p.contact_id is not null and v_estado <> 'anulado' then
    perform public.fn_elegancia_unir_venta(x.id) from (
      select l.id from public.crm_leads l
       where l.organization_id = p.organization_id and l.contact_id = p.contact_id and l.status = 'won'
         and not exists (select 1 from public.elegancia_cobro_ventas v where v.lead_id = l.id)
         and coalesce(l.closed_at, l.updated_at) between p.pagado_at - interval '1 day' and p.pagado_at + interval '3 days'
       order by coalesce(l.closed_at, l.updated_at)) x;
  end if;
  return v_id;
end$$;

-- ─── 5. ¿De quién es? ────────────────────────────────────────────────────────
-- Las clientas a las que se les mandó /internacional/<ese valor>/ en las 72 h antes de pagar (sin grupos ni el chat de Jay).
create or replace function public.fn_elegancia_whop_candidatas(p_pay text)
 returns table (contact_id uuid, conversation_id uuid, nombre text)
 language sql stable security definer set search_path to 'public', 'pg_temp'
as $$
  select distinct on (m.contact_id) m.contact_id, m.conversation_id, ct.name::text
    from public.elegancia_pagos_whop p
    join public.messages m on m.organization_id = p.organization_id and m.direction = 'outbound'
     and m.sent_at between p.pagado_at - interval '72 hours' and p.pagado_at + interval '1 minute'
     and m.status <> 'failed' and m.contact_id is not null
     and exists (select 1 from regexp_matches(m.body, '/internacional/([0-9]{1,5})(?:-[a-z]+)?(?:[/?\s]|$)', 'gi') e
                  -- en dólares, el valor exacto; si pagó en su moneda, el cambio de Whop puede mover unos centavos
                  where abs(e[1]::integer * 100 - p.usd_cents) <= case when p.moneda = 'USD' then 0 else p.usd_cents * 0.04 end)
    join public.conversations c on c.id = m.conversation_id and not c.is_group
     and c.id <> '73894f22-b1be-4899-ae58-50d0cacd4711'
    left join public.contacts ct on ct.id = m.contact_id
   where p.pay_id = p_pay
   order by m.contact_id, m.sent_at desc
$$;

create or replace function public.fn_elegancia_whop_resolver(p_pay text)
 returns boolean language plpgsql security definer set search_path to 'public', 'pg_temp'
as $$
declare
  p public.elegancia_pagos_whop%rowtype;
  v_contacto uuid; v_conv uuid; v_por text;
  v_n integer;
begin
  select * into p from public.elegancia_pagos_whop where pay_id = p_pay for update;
  if not found or p.pagado_at is null then return false; end if;
  if p.contact_id is not null then return true; end if;
  -- a) el recibo pay_… en un mensaje de la clienta (la página /internacional/gracias/ lo escribe) o en su captura
  select m.contact_id, m.conversation_id into v_contacto, v_conv
    from public.messages m join public.conversations c on c.id = m.conversation_id and not c.is_group
   where m.organization_id = p.organization_id and m.direction = 'inbound' and m.contact_id is not null
     and m.sent_at > p.pagado_at - interval '1 day'
     and (strpos(coalesce(m.body, ''), p.pay_id) > 0 or strpos(coalesce(m.media_derived_text, ''), p.pay_id) > 0)
   order by m.sent_at limit 1;
  if found then v_por := 'recibo';
  -- b) pasados 5 min sin recibo: la única clienta con ese enlace. Con dos o más, no se adivina.
  elsif p.created_at < now() - interval '5 minutes' then
    select count(*) into v_n from public.fn_elegancia_whop_candidatas(p_pay);
    if v_n = 1 then
      select x.contact_id, x.conversation_id into v_contacto, v_conv from public.fn_elegancia_whop_candidatas(p_pay) x;
      v_por := 'enlace';
    end if;
  end if;
  if v_contacto is null then return false; end if;
  update public.elegancia_pagos_whop set contact_id = v_contacto, conversation_id = v_conv, unido_por = v_por, updated_at = now()
   where pay_id = p_pay;
  perform public.fn_elegancia_whop_cobro(p_pay);
  return true;
end$$;

-- ─── 6. Entradas de la función whop-pagos ────────────────────────────────────
-- Pago aprobado. Repetido = el mismo registro (Whop entrega «al menos una vez»).
create or replace function public.fn_elegancia_whop_pago(p jsonb)
 returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $$
declare
  c_org constant uuid := '6f7cea7b-8afc-4323-a093-7db0f445c5c4';
  v_pay text := p->>'pay_id';
  v_mon text := upper(coalesce(p->>'moneda', 'USD'));
  v_monto bigint := (p->>'monto_cents')::bigint;
  v_usd integer := (p->>'usd_cents')::integer;
  v_com integer := (p->>'comision_cents')::integer;
  v_tasa numeric;
  v_nuevo boolean;
  r public.elegancia_pagos_whop%rowtype;
begin
  if v_monto is null or v_monto <= 0 or p->>'pagado_at' is null then raise exception 'pago incompleto'; end if;
  if v_usd is null then
    select t.por_usd into v_tasa from public.tasas_a_usd t where t.moneda = v_mon;
    if v_tasa is null then raise exception 'sin tasa para %', v_mon; end if;
    v_usd := round(v_monto / v_tasa);
  end if;
  insert into public.elegancia_pagos_whop (pay_id, organization_id) values (v_pay, c_org) on conflict (pay_id) do nothing;
  select * into r from public.elegancia_pagos_whop where pay_id = v_pay for update;
  v_nuevo := r.pagado_at is null;
  if v_nuevo or (v_com is not null and not r.comision_exacta) then
    update public.elegancia_pagos_whop set
           monto_cents = v_monto, moneda = v_mon, usd_cents = v_usd,
           comision_cents = coalesce(v_com, public.fn_elegancia_comision('whop', v_usd)), comision_exacta = v_com is not null,
           correo = coalesce(left(p->>'correo', 200), correo), nombre = coalesce(left(p->>'nombre', 120), nombre),
           pais = coalesce(left(p->>'pais', 60), pais), plan_id = coalesce(left(p->>'plan_id', 60), plan_id),
           pagado_at = (p->>'pagado_at')::timestamptz, updated_at = now()
     where pay_id = v_pay;
  end if;
  perform public.fn_elegancia_whop_cobro(v_pay);
  perform public.fn_elegancia_whop_resolver(v_pay);
  select * into r from public.elegancia_pagos_whop where pay_id = v_pay;
  return jsonb_build_object('nuevo', v_nuevo, 'cobro_id', r.cobro_id, 'unido_por', r.unido_por);
end$$;

-- Reembolso o disputa: p = {pay_id, id, tipo, cents, estado}
create or replace function public.fn_elegancia_whop_ajuste(p jsonb)
 returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $$
declare
  c_org constant uuid := '6f7cea7b-8afc-4323-a093-7db0f445c5c4';
  v_pay text := p->>'pay_id';
begin
  if coalesce(p->>'id', '') = '' or p->>'tipo' not in ('reembolso','disputa') then raise exception 'ajuste incompleto'; end if;
  insert into public.elegancia_pagos_whop (pay_id, organization_id) values (v_pay, c_org) on conflict (pay_id) do nothing;
  update public.elegancia_pagos_whop set updated_at = now(), ajustes = ajustes || jsonb_build_object(p->>'id',
           jsonb_build_object('tipo', p->>'tipo', 'cents', coalesce((p->>'cents')::bigint, 0), 'estado', p->>'estado'))
   where pay_id = v_pay;
  perform public.fn_elegancia_whop_cobro(v_pay);
  return jsonb_build_object('ok', true);
end$$;

-- Lo que jay-server tiene que hacer: entregar (pago → Pagado → final), avisar al grupo (sin clienta) o avisar un reembolso.
create or replace function public.fn_elegancia_whop_pendientes()
 returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $$
declare v jsonb;
begin
  perform public.fn_elegancia_whop_resolver(x.pay_id) from public.elegancia_pagos_whop x
   where x.contact_id is null and x.pagado_at is not null and x.created_at > now() - interval '14 days';
  select coalesce(jsonb_agg(to_jsonb(q) order by q.pagado_at), '[]'::jsonb) into v from (
    select case when public.fn_elegancia_whop_ajuste_texto(x) is distinct from x.ajuste_avisado
                     and public.fn_elegancia_whop_ajuste_texto(x) is not null then 'ajuste'
                when x.contact_id is not null and x.entrega_at is null then 'entregar'
                else 'sin_clienta' end as que,
           x.pay_id, x.usd_cents, x.monto_cents, x.moneda, x.comision_cents, x.comision_exacta, x.nombre, x.pais, x.pagado_at,
           x.conversation_id, x.unido_por, ct.name::text as clienta, public.fn_elegancia_whop_ajuste_texto(x) as ajuste,
           (select max(m.sent_at) from public.messages m where m.contact_id = x.contact_id and m.direction = 'inbound'
               and m.sent_at > x.pagado_at) as escribio_at,
           (select jsonb_agg(c.nombre) from public.fn_elegancia_whop_candidatas(x.pay_id) c where x.contact_id is null) as candidatas
      from public.elegancia_pagos_whop x left join public.contacts ct on ct.id = x.contact_id
     where x.pagado_at is not null and (
           (x.contact_id is not null and x.entrega_at is null and public.fn_elegancia_whop_ajuste_texto(x) is null)
        or (x.contact_id is null and x.alerta_at is null and x.created_at < now() - interval '10 minutes')
        or (public.fn_elegancia_whop_ajuste_texto(x) is not null
            and public.fn_elegancia_whop_ajuste_texto(x) is distinct from x.ajuste_avisado))) q;
  return v;
end$$;

create or replace function public.fn_elegancia_whop_marcar(p_pay text, p_que text)
 returns void language sql security definer set search_path to 'public', 'pg_temp'
as $$
  update public.elegancia_pagos_whop x set updated_at = now(),
         entrega_at = case when p_que = 'entregar' then now() else entrega_at end,
         alerta_at = case when p_que = 'sin_clienta' then now() else alerta_at end,
         ajuste_avisado = case when p_que = 'ajuste' then public.fn_elegancia_whop_ajuste_texto(x) else ajuste_avisado end
   where pay_id = p_pay and p_que in ('entregar','sin_clienta','ajuste')
$$;

-- Los pagos de Whop vigentes de la clienta de este chat (respaldo del pago: nada devuelto ni en disputa).
create or replace function public.fn_elegancia_whop_de_chat(p_conv uuid)
 returns jsonb language sql stable security definer set search_path to 'public', 'pg_temp'
as $$
  select coalesce(jsonb_agg(jsonb_build_object('pay_id', x.pay_id, 'usd_cents', x.usd_cents, 'pagado_at', x.pagado_at,
                                               'unido_por', x.unido_por) order by x.pagado_at desc), '[]'::jsonb)
    from public.conversations c join public.elegancia_pagos_whop x
      on x.organization_id = c.organization_id and x.contact_id = c.contact_id
   where c.id = p_conv and x.pagado_at is not null
     and coalesce(public.fn_elegancia_whop_ajuste_texto(x), 'Disputa ganada en Whop') = 'Disputa ganada en Whop'
$$;

-- Jay dice de quién es un pago que quedó por revisar.
create or replace function public.fn_elegancia_whop_unir(p_pay text, p_conv uuid)
 returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $$
declare v_contacto uuid;
begin
  select c.contact_id into v_contacto from public.conversations c join public.elegancia_pagos_whop x
      on x.organization_id = c.organization_id and x.pay_id = p_pay
   where c.id = p_conv and not c.is_group and x.contact_id is null;
  if v_contacto is null then return jsonb_build_object('error', 'ese chat no existe o el pago ya tiene clienta'); end if;
  update public.elegancia_pagos_whop set contact_id = v_contacto, conversation_id = p_conv, unido_por = 'a_mano', updated_at = now()
   where pay_id = p_pay;
  return jsonb_build_object('cobro_id', public.fn_elegancia_whop_cobro(p_pay));
end$$;

-- ─── 7. La captura que llega por el chat ─────────────────────────────────────
create or replace function public.fn_elegancia_registrar_captura(p_mensaje uuid)
 returns uuid language plpgsql security definer set search_path to 'public', 'pg_temp'
as $$
declare
  m       public.messages%rowtype;
  c       record;
  v_id    uuid;
  v_pay   text;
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

  -- 24-dic-2026: la captura de un pago que Whop ya informó se cuelga del mismo cobro, aunque no se lea el monto
  v_pay := substring(m.media_derived_text from 'pay_[A-Za-z0-9]{8,}');
  if v_pay is not null then
    perform public.fn_elegancia_whop_resolver(v_pay);
    perform public.fn_elegancia_whop_cobro(v_pay);   -- si ya tenía clienta, aquí se le cuelga la captura
    select id into v_id from public.elegancia_cobros where comprobante_mensaje_id = m.id;
    if found then return v_id; end if;
  end if;

  select * into c from public.fn_elegancia_leer_captura(m.media_derived_text);
  if c.monto is null then return null; end if;
  if c.metodo = 'whop' then
    v_clave := c.referencia;                     -- el pay_… completo
  else
    v_clave := nullif(regexp_replace(coalesce(c.referencia, ''), '\D', '', 'g'), '');
    if length(v_clave) < 6 then v_clave := null; end if;
  end if;
  select por_usd into v_tasa from public.tasas_a_usd where tasas_a_usd.moneda = c.moneda;
  if v_tasa is null and c.metodo = 'whop' then return null; end if;   -- lo trae Whop con sus dólares exactos
  v_usd := round(c.monto / coalesce(nullif(v_tasa, 0), 1) * 100);

  -- el recibo se leyó mal o no se ve, pero esta clienta tiene un pago de Whop de ese valor sin captura: es esa
  if c.metodo in ('whop','sin_dato') and not exists (select 1 from public.elegancia_pagos_whop w where w.pay_id = v_clave) then
    update public.elegancia_cobros set comprobante_mensaje_id = m.id, updated_at = now()
     where id = (select x.id from public.elegancia_cobros x join public.elegancia_pagos_whop w on w.cobro_id = x.id
                  where x.organization_id = m.organization_id and x.contact_id = m.contact_id and x.estado in ('ok','revisar')
                    and x.comprobante_mensaje_id is null and abs(x.usd_cents - v_usd) <= greatest(100, x.usd_cents * 0.08)
                    and abs(extract(epoch from (x.pagado_at - m.created_at))) < 6 * 3600
                  order by abs(extract(epoch from (x.pagado_at - m.created_at))) limit 1)
    returning id into v_id;
    if v_id is not null then return v_id; end if;
  end if;

  -- ¿La misma transacción ya entró? (mismo número, o misma clienta + mismo monto en menos de 6 h)
  select x.id into v_dup from public.elegancia_cobros x
   where x.organization_id = m.organization_id and x.estado <> 'anulado'
     and ((v_clave is not null and x.ref_clave = v_clave)
          or (x.contact_id = m.contact_id and x.moneda = c.moneda and x.monto_cents = round(c.monto * 100)
              and abs(extract(epoch from (x.pagado_at - m.created_at))) < 6 * 3600))
   order by x.pagado_at limit 1;

  if v_dup is not null and v_clave is not null and exists (
       select 1 from public.elegancia_cobros x
        where x.organization_id = m.organization_id and x.estado <> 'anulado' and x.contact_id = m.contact_id
          and x.ref_clave = v_clave and x.moneda = c.moneda and x.monto_cents = round(c.monto * 100)) then
    -- misma clienta, mismo número y mismo monto: es la misma captura repetida, no hay nada que revisar
    v_estado := 'anulado';
    v_motivo := 'Misma transacción (' || v_clave || ') mandada dos veces: el pago real es la otra captura.';
  elsif v_dup is not null then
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

-- ─── 8. Permisos: solo el servidor ───────────────────────────────────────────
revoke execute on function public.fn_elegancia_whop_ajuste_texto(public.elegancia_pagos_whop), public.fn_elegancia_whop_cobro(text),
  public.fn_elegancia_whop_candidatas(text), public.fn_elegancia_whop_resolver(text), public.fn_elegancia_whop_pago(jsonb),
  public.fn_elegancia_whop_ajuste(jsonb), public.fn_elegancia_whop_pendientes(), public.fn_elegancia_whop_marcar(text, text),
  public.fn_elegancia_whop_de_chat(uuid), public.fn_elegancia_whop_unir(text, uuid) from public, anon, authenticated;
grant execute on function public.fn_elegancia_whop_ajuste_texto(public.elegancia_pagos_whop), public.fn_elegancia_whop_cobro(text),
  public.fn_elegancia_whop_candidatas(text), public.fn_elegancia_whop_resolver(text), public.fn_elegancia_whop_pago(jsonb),
  public.fn_elegancia_whop_ajuste(jsonb), public.fn_elegancia_whop_pendientes(), public.fn_elegancia_whop_marcar(text, text),
  public.fn_elegancia_whop_de_chat(uuid), public.fn_elegancia_whop_unir(text, uuid) to service_role;
