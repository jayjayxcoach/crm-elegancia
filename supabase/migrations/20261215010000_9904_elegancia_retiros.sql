-- manifest: Elegancia · retiros de las cuentas (Nequi, Santiago, PayPhone) para saber cuánto falta reportar.
-- Elegancia de Amor · Finanzas › Ventas › Retirado (14-dic-2026, pedido de Jay).
--
-- Cada vez que alguien saca plata de una cuenta y la reporta, se anota aquí: cuenta, monto en
-- la moneda de esa cuenta (Nequi en pesos, las demás en dólares), día y una nota. Lo que falta
-- reportar = lo que entró a la cuenta (cobros que cuentan, menos la comisión) − lo retirado.
-- Un retiro mal anotado no se borra: se anula (queda el rastro). Solo se lee dentro de la
-- organización; se escribe por la ruta del servidor, que valida el papel de gerente.

create table if not exists public.elegancia_retiros (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  metodo text not null check (metodo in ('nequi', 'transferencia_ec', 'payphone', 'paypal')),
  monto_cents bigint not null check (monto_cents > 0),
  moneda text not null check (moneda ~ '^[A-Z]{3}$'),
  retirado_at date not null,
  nota text check (nota is null or length(nota) <= 300),
  registrado_por uuid references auth.users(id) on delete set null,
  anulado boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists elegancia_retiros_org_idx on public.elegancia_retiros (organization_id, metodo, retirado_at desc);

alter table public.elegancia_retiros enable row level security;
drop policy if exists tenant_isolation_elegancia_retiros_all on public.elegancia_retiros;
create policy tenant_isolation_elegancia_retiros_all on public.elegancia_retiros
  for select to authenticated using (organization_id in (select public.fn_user_org_ids()));
revoke all on public.elegancia_retiros from anon;
revoke insert, update, delete, truncate on public.elegancia_retiros from authenticated;
grant select on public.elegancia_retiros to authenticated;
grant all on public.elegancia_retiros to service_role;
