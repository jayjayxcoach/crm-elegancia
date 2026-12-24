-- Un comprobante en español («No. Transacción 94955059», el PDF de PayPhone) quedaba
-- sin número: el lector solo reconocía «transação». Sin número, la captura repetida
-- salía en «Para revisar» sin poder comprobarse.
-- 1) El lector reconoce transacción / autorización / comprobante en español.
-- 2) Misma clienta + mismo número + mismo monto = captura repetida: queda anulada
--    sola. Lo que no es idéntico (otra clienta, otro monto, sin número) sigue en revisión.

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
    substring(t from '(?i)n[úu]mero de (?:compro[vb]ante|transa[çc][ãa]o|transacci[oóÓ]n|refer[êe]ncia)\s*:?\s*([A-Z0-9-]{5,})'),
    substring(t from '(?i)refer[êe]ncia\s*:?\s*([A-Z0-9-]{5,})'),
    substring(t from '(?i)(?:transa[çc][ãa]o|transacci[oóÓ]n)[^0-9]{0,25}([0-9]{6,})'),
    substring(t from '\mID\s*:?\s*([0-9]{6,})'),
    substring(t from '(?i)(?:autoriza[çc][ãa]o|autorizaci[oóÓ]n)\s*:?\s*([A-Z0-9-]{5,})'),
    substring(t from '(?i)compro[vb]ante[^0-9]{0,12}([A-Z]?[0-9]{6,})'));
end$$;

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
