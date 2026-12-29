import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { Card } from "@/components/ui/card";
import { TablaDeGastos } from "@/components/elegancia/finanzas/TablaDeGastos";
import { Kpi, usd, Ventas, type ParamsDeFinanzas, type VistaDeVentas } from "@/components/elegancia/finanzas/Ventas";
import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { dinero, eventoDe, gastoDiarioDeFacebook, nombreDelMes } from "@/lib/elegancia/datos";
import {
  crecimiento,
  cuenta,
  diaLocal,
  esMetodo,
  fechaCorta,
  leerFiltroDeVentas,
  leerRango,
  limitesUtc,
  mesesDelRango,
  mesLocal,
  METODOS,
  porMetodo,
  porPais,
  proyeccionDelAno,
  totales,
  type Atajo,
  type Cobro,
  type FiltroDeVentas,
  type Metodo,
  type Rango,
} from "@/lib/elegancia/finanzas";
import { cobrosDelRango, enlacesDeCapturas, enlacesDeRetiros, leerCobros, leerGastos } from "@/lib/elegancia/cobros-servidor";
import { filasDeGastos, type RubroDeGasto } from "@/lib/elegancia/gastos-rubros";
import { paisDelTelefono } from "@/lib/elegancia/pais-del-telefono";
import type { Retiro } from "@/lib/elegancia/retiros";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Finanzas" };

/** Plan de Claude (200 USD/mes): sirve a todos los proyectos de Jay. Se muestra aparte y NO se resta hasta que él decida. */
const PLAN_CLAUDE_USD_CENTS = 20000;
/** Desde cuándo se cuenta la inversión de Invitaciones de Amor (primeras campañas de prueba, oct-2026). */
const INICIO_DEL_PROYECTO = "2026-10-01";
/** Desde cuánto falta para llamarlo «saldo pendiente» (debajo es redondeo del cambio de pesos). */
const SALDO_MINIMO_USD_CENTS = 500;

type Tab = "ventas" | "gastos" | "resumen";
type Params = ParamsDeFinanzas;

/**
 * Finanzas (Elegancia de Amor), 3 pestañas con un filtro de fechas común:
 * Ventas (lo que entra: cobros reales, por mes → día → recibo, filtrable por
 * cuenta), Gastos (Meta día por día; IA aparte) y Resumen (bruto, neto, gastos,
 * ganancia e indicadores). Solo gerente o administrador.
 */
export default async function FinanzasPage({ searchParams }: { searchParams: Promise<Params> }) {
  const user = await requireAuth();
  const org = await resolveActiveOrg(user);
  if (!org) redirect("/app");
  if (ROLE_RANK[org.role] < ROLE_RANK.manager) redirect("/app");

  const sp = await searchParams;
  const tab: Tab = sp.tab === "gastos" || sp.tab === "resumen" ? sp.tab : "ventas";
  const rango = leerRango(sp);
  const meses = mesesDelRango(rango);
  const lim = limitesUtc(rango);
  const filtroMetodo: Metodo | null = esMetodo(sp.metodo) ? sp.metodo : null;
  // Con un filtro de cuenta en el enlace viejo se abre directo la lista por clienta.
  const vista: VistaDeVentas =
    sp.vista === "retirado" ? "retirado" : sp.vista === "clientas" || (!sp.vista && filtroMetodo) ? "clientas" : "resumen";

  const filtroVentas = leerFiltroDeVentas(sp);

  const supabase = await createClient();
  const admin = createAdminClient();

  // Todos los cobros (son pocos): el rango, el mes anterior y las temporadas salen de aquí. MISMA lectura que el Resumen.
  const { cobros: todos, error } = await leerCobros(supabase, org.orgId);
  const enRango = cobrosDelRango(todos, rango);

  // Ventas en Pagado a las que les falta dinero: sin ninguna captura (no suman) o con saldo pendiente.
  const { data: ganadas } = await supabase
    .from("crm_leads")
    .select("id, title, value_cents, closed_at, contact_id, tags, contacts(phone_number), elegancia_cobro_ventas(usd_cents)")
    .eq("organization_id", org.orgId)
    .eq("status", "won")
    .limit(5000);
  const pendientes = ((ganadas ?? []) as unknown as Array<{
    id: string;
    title: string | null;
    value_cents: number | null;
    closed_at: string;
    contact_id: string | null;
    tags: string[] | null;
    contacts: { phone_number: string | null } | null;
    elegancia_cobro_ventas: { usd_cents: number } | Array<{ usd_cents: number }> | null;
  }>)
    .map((l) => {
      const partes = l.elegancia_cobro_ventas == null ? [] : Array.isArray(l.elegancia_cobro_ventas) ? l.elegancia_cobro_ventas : [l.elegancia_cobro_ventas];
      return {
        id: l.id,
        titulo: l.title ?? "Negocio",
        vale_cents: l.value_cents ?? 0,
        cobrado_cents: partes.reduce((a, p) => a + p.usd_cents, 0),
        cerrado_at: l.closed_at,
        evento: eventoDe(l.tags),
        pais:
          todos.find((c) => c.contact_id && c.contact_id === l.contact_id && c.pais)?.pais ??
          paisDelTelefono(l.contacts?.phone_number)?.nombre ??
          null,
      };
    })
    // Menos de 5 USD de diferencia es redondeo del cambio de pesos: no es saldo.
    // «Por cobrar» mira toda la historia (una deuda de noviembre sigue pendiente en diciembre);
    // «En Pagado sin comprobante» solo el rango elegido.
    .filter((v) =>
      v.cobrado_cents === 0
        ? v.cerrado_at >= lim.desde && v.cerrado_at < lim.hasta
        : v.vale_cents - v.cobrado_cents >= SALDO_MINIMO_USD_CENTS,
    );

  const { data: retiros } =
    tab === "ventas" && vista === "retirado"
      ? await admin
          .from("elegancia_retiros")
          .select("id, metodo, monto_cents, moneda, retirado_at, nota, anulado, destino, comprobante_path")
          .eq("organization_id", org.orgId)
          .order("retirado_at", { ascending: false })
          .limit(1000)
      : { data: [] };
  const comprobantesDeRetiros = await enlacesDeRetiros(admin, org.orgId, (retiros ?? []) as Retiro[]);

  const capturas = tab === "ventas" ? await enlacesDeCapturas(admin, org.orgId, todos.map((c) => c.captura_id ?? "")) : {};

  const base = { rango: sp.rango, desde: sp.desde, hasta: sp.hasta, metodo: sp.metodo, vista: sp.vista, evento: filtroVentas.evento ?? undefined, pais: filtroVentas.pais ?? undefined };
  const enlace = (cambios: Partial<Params>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ tab, ...base, ...cambios })) if (v) q.set(k, v);
    return `/app/finanzas?${q.toString()}`;
  };

  return (
    <div className="flex flex-col gap-5 p-4 sm:p-6">
      <header className="flex flex-wrap items-end gap-x-10 gap-y-4">
        <h1 className="max-w-xs text-4xl font-semibold leading-tight tracking-tight">Finanzas</h1>
        <p className="max-w-md text-sm text-text-muted">
          Las ventas salen de las capturas de pago: cada captura es una fila, en el día en que se pagó, y la misma transacción no se cuenta dos veces. Sin captura no suma.
          Fechas en hora de Ecuador.
        </p>
      </header>

      <FiltroDeFechas rango={rango} tab={tab} vista={tab === "ventas" ? vista : undefined} filtro={filtroVentas} />

      <nav className="flex gap-2" aria-label="Pestañas de Finanzas">
        {(["ventas", "gastos", "resumen"] as Tab[]).map((t) => (
          <Link
            key={t}
            href={enlace({ tab: t })}
            aria-current={t === tab ? "page" : undefined}
            className={`rounded-full px-4 py-2 text-sm font-semibold capitalize ${t === tab ? "bg-accent text-accent-foreground" : "border border-border"}`}
          >
            {t}
          </Link>
        ))}
      </nav>

      {error && <p className="text-sm text-error">No se pudieron leer los cobros: {error}</p>}

      {tab === "ventas" && <Ventas cobros={enRango} meses={meses} filtro={filtroMetodo} filtroVentas={filtroVentas} enlace={enlace} capturas={capturas} pendientes={pendientes} vista={vista} historia={todos} retiros={(retiros ?? []) as Retiro[]} comprobantesDeRetiros={comprobantesDeRetiros} />}
      {tab === "gastos" && <Gastos orgId={org.orgId} admin={admin} rango={rango} meses={meses} />}
      {tab === "resumen" && (
        <Resumen orgId={org.orgId} admin={admin} supabase={supabase} rango={rango} meses={meses} enRango={enRango} todos={todos} />
      )}
    </div>
  );
}

// ─── Filtro de fechas ────────────────────────────────────────────────────────
function FiltroDeFechas({ rango, tab, vista, filtro }: { rango: Rango; tab: Tab; vista?: string; filtro: FiltroDeVentas }) {
  // Cambiar de fechas no quita el tipo de invitación ni el país elegidos.
  const conservar = Object.entries({ vista, evento: filtro.evento, pais: filtro.pais }).filter((e): e is [string, string] => Boolean(e[1]));
  const atajos: Array<[Atajo, string]> = [
    ["este_mes", "Este mes"],
    ["mes_pasado", "Mes pasado"],
    ["ultimos_3", "Últimos 3 meses"],
    ["este_ano", "Este año"],
  ];
  return (
    <Card className="flex flex-wrap items-center gap-2 p-3">
      {atajos.map(([a, nombre]) => (
        <Link
          key={a}
          href={`/app/finanzas?${new URLSearchParams([["tab", tab], ["rango", a], ...conservar]).toString()}`}
          className={`rounded-full px-3 py-1.5 text-sm ${rango.atajo === a ? "bg-surface-elevated font-semibold" : "text-text-muted"}`}
        >
          {nombre}
        </Link>
      ))}
      <form action="/app/finanzas" className="ml-auto flex flex-wrap items-center gap-2 text-sm">
        <input type="hidden" name="tab" value={tab} />
        {conservar.map(([k, v]) => (
          <input key={k} type="hidden" name={k} value={v} />
        ))}
        <label className="flex items-center gap-1 text-text-muted">
          Desde
          <input type="month" name="desde" defaultValue={rango.desde} className="rounded-lg border border-border bg-surface px-2 py-1" />
        </label>
        <label className="flex items-center gap-1 text-text-muted">
          hasta
          <input type="month" name="hasta" defaultValue={rango.hasta} className="rounded-lg border border-border bg-surface px-2 py-1" />
        </label>
        <button type="submit" className={`rounded-full px-3 py-1.5 font-semibold ${rango.atajo === "elegir" ? "bg-surface-elevated" : "border border-border"}`}>
          Ver
        </button>
      </form>
    </Card>
  );
}

// ─── 2. Gastos ───────────────────────────────────────────────────────────────
type Admin = ReturnType<typeof createAdminClient>;


async function Gastos({ admin, orgId, rango, meses }: { admin: Admin; orgId: string; rango: Rango; meses: string[] }) {
  const [g, { data: rubros }] = await Promise.all([
    leerGastos(admin, orgId, rango, meses),
    admin
      .from("elegancia_gastos_rubros")
      .select("id, nombre, tipo, valor_mensual_cents, graba_iva, tope_mensual_cents, fuente, nota, orden")
      .eq("organization_id", orgId)
      .eq("activo", true)
      .order("orden"),
  ]);
  const filas = filasDeGastos((rubros ?? []) as RubroDeGasto[], { meta: g.conectado ? g.meta : null, iaCrm: g.iaTotal }, meses.length);
  const diasOrdenados = Object.entries(g.porDia ?? {}).sort(([a], [b]) => a.localeCompare(b));
  const max = Math.max(1, ...diasOrdenados.map(([, c]) => c));
  const nMeses = meses.length;

  return (
    <>
      <TablaDeGastos filas={filas} meses={meses.length} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.6fr_1fr]">
      <Card className="p-5">
        <h2 className="text-[15px] font-semibold">Publicidad Meta (Facebook e Instagram)</h2>
        <p className="mb-4 text-xs text-text-muted">
          Leída en vivo de la cuenta de anuncios, día por día, del {fechaCorta(`${g.dias.desde}T17:00:00Z`, false)} al{" "}
          {fechaCorta(`${g.dias.hasta}T17:00:00Z`, false)}. Es el mismo número que Ads Manager para esas fechas.
        </p>
        {!g.conectado ? (
          <div className="rounded-2xl border border-dashed border-border p-5 text-sm">
            <p className="font-semibold">Conecta tu cuenta de Meta Ads para ver el gasto aquí.</p>
            <Link href="/app/settings/meta-ads" className="mt-3 inline-flex rounded-full bg-accent px-4 py-2 text-sm font-semibold text-accent-foreground">
              Conectar Meta Ads
            </Link>
          </div>
        ) : (
          <>
            <div className="text-4xl font-semibold tracking-tight text-error">−{usd(g.meta)}</div>
            <div className="mt-5 flex h-36 items-end gap-[2px]" aria-label="Gasto en Meta por día">
              {diasOrdenados.map(([dia, c]) => (
                <div key={dia} className="group relative flex-1">
                  <div className="w-full rounded-t bg-accent" style={{ height: `${Math.max(2, (c / max) * 136)}px` }} />
                  <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-lg bg-surface-elevated px-2 py-1 text-xs shadow group-hover:block">
                    {fechaCorta(`${dia}T17:00:00Z`, false)}: {usd(c)}
                  </div>
                </div>
              ))}
            </div>
            <table className="mt-5 w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wider text-text-subtle">
                  <th className="py-2 font-semibold">Mes</th>
                  <th className="py-2 text-right font-semibold">Meta</th>
                </tr>
              </thead>
              <tbody>
                {meses.map((m) => (
                  <tr key={m} className="border-t border-border">
                    <td className="py-2.5 capitalize">{nombreDelMes(m)}</td>
                    <td className="py-2.5 text-right font-semibold">{usd(g.metaPorMes.get(m) ?? 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </Card>

      <Card className="p-5">
        <h2 className="text-[15px] font-semibold">IA</h2>
        <p className="mb-4 text-xs text-text-muted">En su propio bloque, aparte de la publicidad.</p>
        <ul className="flex flex-col gap-4 text-sm">
          <li>
            <div className="flex justify-between">
              <span>IA interna del CRM</span>
              <b>{usd(g.iaTotal)}</b>
            </div>
            <p className="text-xs text-text-muted">
              Lo que cobran los modelos por las respuestas del CRM ({g.ia.reduce((a, m) => a + m.llamadas, 0)} respuestas). Detalle en{" "}
              <Link href="/app/ai/usage" className="underline underline-offset-4">Uso y presupuesto</Link>.
            </p>
          </li>
          <li>
            <div className="flex justify-between">
              <span>API de Claude (Vale y los agentes)</span>
              <span className="text-text-muted">por conectar</span>
            </div>
            <p className="text-xs text-text-muted">
              Hace falta una llave de administración de la consola de Claude (platform.claude.com → Uso y costo). Mientras
              tanto no se suma.
            </p>
          </li>
          <li>
            <div className="flex justify-between">
              <span>Plan Claude</span>
              <span>{usd(PLAN_CLAUDE_USD_CENTS * nMeses)}</span>
            </div>
            <p className="text-xs text-text-muted">
              200 USD al mes ({nMeses} {nMeses === 1 ? "mes" : "meses"}). Sirve a todos los proyectos: se muestra, pero no se resta de la
              ganancia hasta que Jay decida cuánto le toca a Invitaciones.
            </p>
          </li>
        </ul>
        <table className="mt-5 w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-text-subtle">
              <th className="py-2 font-semibold">Mes</th>
              <th className="py-2 text-right font-semibold">IA del CRM</th>
            </tr>
          </thead>
          <tbody>
            {meses.map((m) => (
              <tr key={m} className="border-t border-border">
                <td className="py-2.5 capitalize">{nombreDelMes(m)}</td>
                <td className="py-2.5 text-right">{usd(g.ia.find((x) => x.mes === m)?.centavos ?? 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
    </>
  );
}

// ─── 3. Resumen ──────────────────────────────────────────────────────────────
async function Resumen({
  admin,
  supabase,
  orgId,
  rango,
  meses,
  enRango,
  todos,
}: {
  admin: Admin;
  supabase: Awaited<ReturnType<typeof createClient>>;
  orgId: string;
  rango: Rango;
  meses: string[];
  enRango: Cobro[];
  todos: Cobro[];
}) {
  const lim = limitesUtc(rango);
  const [g, { count: escribieron }] = await Promise.all([
    leerGastos(admin, orgId, rango, meses),
    supabase
      .from("contacts")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", orgId)
      .gte("created_at", lim.desde)
      .lt("created_at", lim.hasta),
  ]);
  const t = totales(enRango);
  const gastos = g.meta + g.iaTotal;
  const ganancia = t.neto - gastos;
  const cuentas = porMetodo(enRango);
  const paises = porPais(enRango);
  const pagaron = new Set(enRango.filter((c) => cuenta(c.estado) && c.contact_id).map((c) => c.contact_id)).size;

  // Por mes, con toda la historia (temporadas, crecimiento y proyección).
  const historia = new Map<string, number>();
  for (const c of todos) if (cuenta(c.estado)) historia.set(mesLocal(c.pagado_at), (historia.get(mesLocal(c.pagado_at)) ?? 0) + c.usd_cents);
  const ultimo = rango.hasta;
  const [ua, um] = ultimo.split("-").map(Number);
  const anterior = new Date(Date.UTC(ua!, um! - 2, 1)).toISOString().slice(0, 7);
  const crec = crecimiento(historia.get(ultimo) ?? 0, historia.get(anterior) ?? 0);
  const temporadas = [...historia.entries()].sort(([a], [b]) => a.localeCompare(b));
  const mejor = temporadas.reduce<[string, number] | null>((m, x) => (!m || x[1] > m[1] ? x : m), null);
  const maxMes = Math.max(1, ...temporadas.map(([, v]) => v));
  const proy = proyeccionDelAno(historia);

  // Idea de Santi (24-oct, JAY OS «Interno — finanzas y métricas»): cuánto costó llegar a la primera venta,
  // cuánto cuesta mantener el negocio al mes y cuántas ventas hacen falta para sostenerlo.
  const contadas = todos.filter((c) => cuenta(c.estado)).sort((a, b) => a.pagado_at.localeCompare(b.pagado_at));
  const primera = contadas[0] ?? null;
  const metaHastaPrimera = primera
    ? Object.entries((await gastoDiarioDeFacebook(admin, orgId, INICIO_DEL_PROYECTO, diaLocal(primera.pagado_at))) ?? {}).reduce(
        (a, [, c]) => a + c,
        0,
      )
    : 0;
  const nMeses = Math.max(1, meses.length);
  const mantener = Math.round(gastos / nMeses);
  const ticket = t.ventas ? Math.round(t.neto / t.ventas) : 0;
  const necesarias = (costo: number) => (ticket ? Math.ceil(costo / ticket) : null);
  const ventasAlMes = t.ventas / nMeses;

  return (
    <>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <Kpi titulo="Ingresos brutos" valor={usd(t.bruto)} detalle="Lo que entró a las cuentas" />
        <Kpi titulo="Ventas netas" valor={usd(t.neto)} detalle={`Bruto − comisiones (${usd(t.comision)})`} />
        <Kpi titulo="Gastos" valor={`−${usd(gastos)}`} tono="mal" detalle={`Meta ${usd(g.meta)} · IA del CRM ${usd(g.iaTotal)}`} />
        <Kpi titulo="Ganancia" valor={usd(ganancia)} tono={ganancia >= 0 ? "bien" : "mal"} detalle="Netas − Meta − IA (sin el plan Claude)" />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card className="p-5">
          <h2 className="mb-1 text-[15px] font-semibold">Ingresos por cuenta (para cuadrar)</h2>
          <p className="mb-4 text-xs text-text-muted">Cada método dice a qué cuenta llegó la plata.</p>
          <ul className="flex flex-col gap-3 text-sm">
            {cuentas.length === 0 && <li className="text-text-muted">Sin cobros en este rango.</li>}
            {cuentas.map((c) => (
              <li key={c.metodo} className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: METODOS[c.metodo].color }} />
                  <span>
                    {METODOS[c.metodo].titular}
                    <span className="block text-xs text-text-muted">{METODOS[c.metodo].nombre} · {c.ventas} cobros</span>
                  </span>
                </span>
                <span className="text-right">
                  <b>{usd(c.bruto)}</b>
                  {c.neto !== c.bruto && <span className="block text-xs text-text-muted">neto {usd(c.neto)}</span>}
                </span>
              </li>
            ))}
          </ul>
        </Card>

        <Card className="p-5">
          <h2 className="mb-4 text-[15px] font-semibold">Ventas por país</h2>
          <ul className="flex flex-col gap-3 text-sm">
            {paises.length === 0 && <li className="text-text-muted">Sin cobros en este rango.</li>}
            {paises.map((p) => (
              <li key={p.pais}>
                <div className="mb-1 flex justify-between">
                  <span>{p.pais} <span className="text-xs text-text-muted">· {p.ventas}</span></span>
                  <b>{usd(p.bruto)}</b>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-surface-elevated">
                  <div className="h-full rounded-full bg-accent" style={{ width: `${(p.bruto / Math.max(1, t.bruto)) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Kpi
          titulo={`Crecimiento de ${nombreDelMes(ultimo)}`}
          valor={crec === null ? "—" : `${crec > 0 ? "+" : ""}${crec} %`}
          tono={crec === null ? undefined : crec >= 0 ? "bien" : "mal"}
          detalle={`${usd(historia.get(ultimo) ?? 0)} contra ${usd(historia.get(anterior) ?? 0)} de ${nombreDelMes(anterior)}`}
        />
        <Kpi
          titulo="Conversión"
          valor={escribieron ? `${((pagaron / escribieron) * 100).toFixed(1).replace(".", ",")} %` : "—"}
          detalle={`${pagaron} pagaron de ${escribieron ?? 0} clientas nuevas que escribieron en el rango`}
        />
        <Kpi
          titulo={`Proyección ${diaLocal(new Date().toISOString()).slice(0, 4)}`}
          valor={usd(proy.proyectado)}
          detalle={`Vendido ${usd(proy.vendido)} · al ritmo de ${usd(proy.promedioMensual)} por mes`}
        />
      </div>

      <Card className="p-5">
        <h2 className="mb-1 text-[15px] font-semibold">Lo que cuesta el proyecto</h2>
        <p className="mb-4 text-xs text-text-muted">
          De la idea a la primera venta, lo que cuesta mantenerlo cada mes y cuánto hay que vender para sostenerlo.
        </p>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <div className="text-xs text-text-muted">Hasta la primera venta</div>
            <div className="mt-1 text-2xl font-semibold">{usd(metaHastaPrimera)}</div>
            <div className="mt-1 text-xs text-text-muted">
              {primera
                ? `Publicidad en Meta desde ${fechaCorta(`${INICIO_DEL_PROYECTO}T17:00:00Z`, false)} hasta la primera venta (${fechaCorta(primera.pagado_at, false)}).`
                : "Todavía no hay ventas con captura."}
            </div>
          </div>
          <div>
            <div className="text-xs text-text-muted">Mantenerlo, por mes</div>
            <div className="mt-1 text-2xl font-semibold">{usd(mantener)}</div>
            <div className="mt-1 text-xs text-text-muted">
              Meta + IA del CRM, promedio de {nMeses} {nMeses === 1 ? "mes" : "meses"}. Con el plan Claude: {usd(mantener + PLAN_CLAUDE_USD_CENTS)}.
            </div>
          </div>
          <div>
            <div className="text-xs text-text-muted">Ventas al mes para sostenerlo</div>
            <div className="mt-1 text-2xl font-semibold">{necesarias(mantener) ?? "—"}</div>
            <div className="mt-1 text-xs text-text-muted">
              {ticket
                ? `A ${usd(ticket)} netos por venta. Con el plan Claude: ${necesarias(mantener + PLAN_CLAUDE_USD_CENTS)}. Hoy van ${ventasAlMes.toFixed(1).replace(".", ",")} al mes.`
                : "Falta al menos una venta en el rango."}
            </div>
          </div>
        </div>
      </Card>

      <Card className="p-5">
        <h2 className="mb-1 text-[15px] font-semibold">Temporadas</h2>
        <p className="mb-4 text-xs text-text-muted">
          Ventas de cada mes desde que hay cobros. Sirve para saber cuándo meterle más publicidad
          {mejor ? `: el mejor mes hasta hoy es ${nombreDelMes(mejor[0])} con ${usd(mejor[1])}` : ""}.
        </p>
        <div className="flex h-40 items-end gap-3">
          {temporadas.map(([m, v]) => (
            <div key={m} className="flex flex-1 flex-col items-center gap-1 text-xs">
              <span className="font-semibold">{dinero(v)}</span>
              <div className="w-full rounded-t-lg bg-accent" style={{ height: `${Math.max(4, (v / maxMes) * 110)}px` }} />
              <span className="capitalize text-text-muted">{nombreDelMes(m)}</span>
            </div>
          ))}
        </div>
      </Card>
    </>
  );
}
