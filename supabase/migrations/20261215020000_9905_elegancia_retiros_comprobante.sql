-- manifest: Elegancia · cada retiro lleva el comprobante de la transferencia y a dónde se transfirió (por defecto, la cuenta del jefe).
-- Elegancia de Amor · Ventas › Retirado (14-dic-2026, pedido de Jay): «que registre el retiro a la
-- cuenta del jefe adjuntando el comprobante de transferencia para que no haya problemas».
-- El archivo vive en el bucket privado `whatsapp-media` bajo `<organization_id>/retiros/` y se ve
-- con un enlace firmado de 1 h. Los retiros anotados antes de esta columna quedan sin comprobante.

alter table public.elegancia_retiros add column if not exists comprobante_path text;
alter table public.elegancia_retiros add column if not exists destino text not null default 'Cuenta del jefe';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'elegancia_retiros_destino_largo') then
    alter table public.elegancia_retiros add constraint elegancia_retiros_destino_largo check (length(destino) between 1 and 80);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'elegancia_retiros_comprobante_de_la_org') then
    alter table public.elegancia_retiros add constraint elegancia_retiros_comprobante_de_la_org
      check (comprobante_path is null or comprobante_path like organization_id::text || '/retiros/%');
  end if;
end $$;
