-- manifest: Elegancia — un negocio que ya estuvo ganado y vuelve a una etapa ganada recupera su fecha de cierre original (no se pisa con now()). Antes, salir de «Pagado» borraba closed_at y al volver quedaba la hora del regreso: la venta saltaba de mes en Finanzas (Kelly, pagó 23-nov, aparecía el 6-dic). Aplicada a mano en producción el 7-dic-2026.

-- Dónde se guarda la fecha mientras el negocio está fuera de la etapa ganada.
alter table public.crm_leads add column if not exists ganado_original_at timestamptz;
comment on column public.crm_leads.ganado_original_at is
  'Elegancia (7-dic-2026): closed_at que tenía el negocio la última vez que salió de una etapa ganada. Si vuelve a ganado, closed_at toma este valor en vez de now().';

create or replace function public.fn_crm_lead_close_on_stage()
 returns trigger
 language plpgsql
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_is_won  boolean;
  v_is_lost boolean;
begin
  if tg_op = 'UPDATE'
     and new.stage_id is not distinct from old.stage_id
     and new.status   is not distinct from old.status then
    return new;
  end if;

  select is_won, is_lost into v_is_won, v_is_lost
    from public.crm_stages where id = new.stage_id;

  -- Sale de ganado (a abierta o a perdida): guarda la fecha del cierre ganado.
  if tg_op = 'UPDATE' and old.status = 'won' and not coalesce(v_is_won, false) then
    new.ganado_original_at := coalesce(old.closed_at, old.ganado_original_at);
  end if;

  if v_is_won then
    new.status := 'won';
    if tg_op = 'UPDATE' and old.status is distinct from 'won' and old.ganado_original_at is not null then
      -- Vuelve a ganado: la fecha original manda (la venta no cambia de día ni de mes).
      new.closed_at := old.ganado_original_at;
    else
      new.closed_at := coalesce(new.closed_at, now());
    end if;
  elsif v_is_lost then
    new.status := 'lost';
    new.closed_at := coalesce(new.closed_at, now());
    -- #1537: DE QUEM ERA a etapa que este negócio deixou.
    if tg_op = 'UPDATE' and old.status is distinct from 'lost' then
      new.lost_from_stage_id := coalesce(new.lost_from_stage_id, old.stage_id);
    end if;
  else
    if tg_op = 'UPDATE' and old.status in ('won','lost') then
      new.status := 'open';
      new.closed_at := null;
      -- #1537: reabriu — a origem da perda passada não pertence a um negócio reaberto.
      new.lost_from_stage_id := null;
    end if;
  end if;
  return new;
end$function$;

revoke execute on function public.fn_crm_lead_close_on_stage() from public, anon;
grant  execute on function public.fn_crm_lead_close_on_stage() to authenticated, service_role;
