-- Mover la tarjeta a Pagado cambia stage_id; status = 'won' lo pone el BEFORE
-- trigger trg_crm_lead_close_on_stage. Un trigger "UPDATE OF status" no se
-- entera de eso (Postgres solo mira las columnas del SET), asi que la captura
-- de pago quedaba "por_confirmar" y la venta no sumaba en Finanzas ni Resumen.
-- Escuchar tambien stage_id. fn_elegancia_trg_venta ya es idempotente.
drop trigger if exists trg_elegancia_venta on public.crm_leads;
create trigger trg_elegancia_venta
  after insert or update of status, stage_id on public.crm_leads
  for each row execute function public.fn_elegancia_trg_venta();
