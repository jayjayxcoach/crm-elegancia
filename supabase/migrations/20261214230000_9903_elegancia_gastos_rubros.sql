-- manifest: Elegancia · tabla de rubros de gasto (fijos y variables, IVA, tope) para Finanzas › Gastos.
-- Elegancia de Amor · Finanzas › Gastos: tabla de rubros (14-dic-2026, pedido de Jay).
--
-- Una fila = un rubro de gasto: FIJO (mismo valor cada mes) o VARIABLE (se va
-- alimentando con lo que se gasta: la publicidad sale en vivo de Meta y la IA
-- del CRM de llm_calls; el resto lleva un valor estimado al mes). Cada rubro
-- dice si graba IVA (15 % Ecuador) y, si tiene, su tope al mes (Meta: 200 USD).
-- Solo se lee dentro de la organización; se escribe por la ruta del servidor
-- (service role) que valida el papel de gerente.

create table if not exists public.elegancia_gastos_rubros (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  nombre text not null check (length(trim(nombre)) between 1 and 80),
  tipo text not null check (tipo in ('fijo', 'variable')),
  -- Valor al mes en centavos de USD, sin IVA. En un rubro con `fuente` no se usa.
  valor_mensual_cents integer not null default 0 check (valor_mensual_cents >= 0),
  graba_iva boolean not null default true,
  tope_mensual_cents integer check (tope_mensual_cents is null or tope_mensual_cents > 0),
  -- De dónde sale el valor real: 'meta' (cuenta de anuncios) o 'ia_crm' (llm_calls). Nulo = valor a mano.
  fuente text check (fuente is null or fuente in ('meta', 'ia_crm')),
  nota text check (nota is null or length(nota) <= 200),
  orden integer not null default 0,
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists elegancia_gastos_rubros_org_idx on public.elegancia_gastos_rubros (organization_id, tipo, orden);

alter table public.elegancia_gastos_rubros enable row level security;
drop policy if exists tenant_isolation_elegancia_gastos_rubros_all on public.elegancia_gastos_rubros;
create policy tenant_isolation_elegancia_gastos_rubros_all on public.elegancia_gastos_rubros
  for select to authenticated using (organization_id in (select public.fn_user_org_ids()));
revoke all on public.elegancia_gastos_rubros from anon;
revoke insert, update, delete, truncate on public.elegancia_gastos_rubros from authenticated;
grant select on public.elegancia_gastos_rubros to authenticated;
grant all on public.elegancia_gastos_rubros to service_role;

-- Rubros de partida de Invitaciones de Amor (registro de gastos del 14-dic-2026; valores aproximados, se corrigen en la pantalla).
insert into public.elegancia_gastos_rubros (organization_id, nombre, tipo, valor_mensual_cents, graba_iva, tope_mensual_cents, fuente, nota, orden)
select o.id, r.nombre, r.tipo, r.valor, r.iva, r.tope, r.fuente, r.nota, r.orden
from public.organizations o
cross join (values
  ('Plan Claude (Max)', 'fijo', 20000, true, null::integer, null::text, null::text, 1),
  ('Gemini', 'fijo', 9900, true, null, null, null, 2),
  ('Supabase (base de datos del CRM)', 'fijo', 2500, true, null, null, 'Aproximado: confirmar con la factura', 3),
  ('AWS (servidor del CRM)', 'fijo', 1800, true, null, null, 'Aproximado: confirmar con la factura', 4),
  ('Internet', 'fijo', 4000, false, null, null, 'El valor ya trae el IVA', 5),
  ('IONOS (dominio)', 'fijo', 300, true, null, null, 'Aproximado: confirmar con la factura', 6),
  ('Publicidad Meta (Facebook e Instagram)', 'variable', 0, true, 20000, 'meta', null, 1),
  ('API de Claude (Vale y los agentes)', 'variable', 28200, true, null, null, 'Estimado: 9,40 al día del 1 al 14-dic', 2),
  ('IA interna del CRM', 'variable', 0, true, null, 'ia_crm', null, 3),
  ('Hermes y otros servicios', 'variable', 2500, true, null, null, 'Estimado', 4)
) as r(nombre, tipo, valor, iva, tope, fuente, nota, orden)
where o.id = '6f7cea7b-8afc-4323-a093-7db0f445c5c4'
  and not exists (select 1 from public.elegancia_gastos_rubros g where g.organization_id = o.id);
