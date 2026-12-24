/**
 * Anexos de DM do Instagram/Facebook (via Zernio) — leitura tolerante.
 *
 * ─── Por que existe ─────────────────────────────────────────────────────────
 *
 * O parser exigia `attachments: [{ type, url: z.url() }]`. Bastava UM anexo sem
 * `url` válida para o `safeParse` falhar e a mensagem INTEIRA sumir (`null` →
 * "evento_de_outra_conta_ou_sem_interesse"), sem log nem aviso. Caso real de
 * 02/12/2026: a cliente compartilhou um reel nosso por DM; o time via no app do
 * Instagram, o CRM não tinha nada, e a IA respondeu "não chegou".
 *
 * Post/reel/story compartilhado é justamente o anexo de forma estranha: a Meta
 * manda `ig_reel`/`ig_post`/`share`/`unsupported_type`/`fallback`, às vezes com
 * o link em `payload.url`, às vezes sem link nenhum (conteúdo da própria conta,
 * mídia expirada). Regra deste módulo: **um anexo estranho nunca derruba a
 * mensagem**. Ele vira texto legível no corpo — é o que a IA lê e o que o time
 * vê — e o link público, quando existe, fica no texto para abrir.
 *
 * PURO: não toca banco nem rede.
 */

type Bruto = Record<string, unknown>;

export interface AnexoSocial {
  type: string;
  url: string;
}

export interface LeituraDosAnexos {
  /** Só os anexos com URL http(s) válida — são os que o worker baixa e guarda. */
  attachments: AnexoSocial[];
  /** Linhas legíveis para o corpo (compartilhamentos e anexos que não abrem). */
  linhas: string[];
}

/** Tipos (ou `originalType`) que são conteúdo compartilhado, não arquivo enviado. */
const COMPARTILHADO = new Set([
  "share",
  "ig_reel",
  "reel",
  "ig_post",
  "post",
  "ig_story",
  "story",
  "story_mention",
  "unsupported_type",
  "fallback",
]);

const REEL = new Set(["ig_reel", "reel"]);
const STORY = new Set(["ig_story", "story", "story_mention"]);

/** Tipos de mídia comuns: com URL, seguem como sempre (sem linha extra no corpo). */
const MIDIA = new Set(["image", "video", "audio", "file", "sticker"]);

/** Hosts de CDN: o link expira e não abre fora do provedor — nunca é o "permalink". */
const CDN = [/(^|\.)fbsbx\.com$/, /(^|\.)fbcdn\.net$/, /(^|\.)cdninstagram\.com$/, /(^|\.)zernio\.com$/];

function obj(v: unknown): Bruto | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Bruto) : null;
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim().length > 0 ? v.trim() : null;
}

function urlHttp(v: unknown): URL | null {
  const s = str(v);
  if (!s) return null;
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:" ? u : null;
  } catch {
    return null;
  }
}

/** Link que uma pessoa abre: desembrulha o `l.facebook.com/l.php?u=` e recusa CDN. */
function linkPublico(v: unknown): string | null {
  let u = urlHttp(v);
  if (!u) return null;
  if (/(^|\.)l\.facebook\.com$|(^|\.)l\.instagram\.com$/.test(u.hostname)) {
    u = urlHttp(u.searchParams.get("u"));
    if (!u) return null;
  }
  if (CDN.some((re) => re.test(u.hostname))) return null;
  return u.toString();
}

function nomeDaRede(platform: string): string {
  if (platform === "instagram") return "Instagram";
  if (platform === "facebook") return "Facebook";
  return platform.charAt(0).toUpperCase() + platform.slice(1);
}

function oQue(tipo: string, original: string | null): string {
  if (REEL.has(tipo) || (original && REEL.has(original))) return "un reel";
  if (STORY.has(tipo) || (original && STORY.has(original))) return "una historia";
  return "una publicación";
}

/**
 * Lê `message.attachments` em qualquer forma (null, objeto solto, lista com
 * lixo) sem nunca lançar. `texto` é o texto que já veio na mensagem: quando ele
 * já contém o link compartilhado (o Facebook manda assim), não repetimos.
 */
export function lerAnexosSociais(bruto: unknown, platform: string, texto: string | null): LeituraDosAnexos {
  const lista = Array.isArray(bruto) ? bruto : obj(bruto) ? [bruto] : [];
  const rede = nomeDaRede(platform);
  const attachments: AnexoSocial[] = [];
  const linhas: string[] = [];

  for (const item of lista) {
    const a = obj(item);
    if (!a) continue;
    const payload = obj(a.payload);
    const tipo = (str(a.type) ?? "file").toLowerCase();
    const original = str(a.originalType)?.toLowerCase() ?? null;
    const url = urlHttp(a.url) ?? urlHttp(payload?.url);
    const compartilhado = COMPARTILHADO.has(tipo) || (original !== null && COMPARTILHADO.has(original));

    if (url) {
      // Reel compartilhado com o vídeo em mãos: grava como vídeo, que é o que é.
      const tipoGravado = REEL.has(tipo) ? "video" : tipo;
      attachments.push({ type: tipoGravado, url: url.toString() });
    }

    if (compartilhado) {
      const link =
        linkPublico(a.permalink) ??
        linkPublico(payload?.permalink) ??
        linkPublico(a.link) ??
        linkPublico(payload?.link) ??
        linkPublico(payload?.url) ??
        linkPublico(a.url);
      if (link && texto?.includes(link)) continue;
      const titulo = str(payload?.title) ?? str(a.title);
      const sobre = titulo ? ` — "${titulo.length > 200 ? `${titulo.slice(0, 200)}…` : titulo}"` : "";
      const que = oQue(tipo, original);
      linhas.push(
        link
          ? `[Compartió ${que} de ${rede}: ${link}${sobre}]`
          : `[Compartió ${que} de ${rede}${sobre}. El enlace no llegó: ábrela en la app de ${rede} para verla${url ? "; abajo quedó una copia" : ""}]`,
      );
      continue;
    }

    if (!url) {
      linhas.push(`[Mandó un adjunto (${tipo}) que no se pudo abrir aquí: míralo en la app de ${rede}]`);
    } else if (!MIDIA.has(tipo)) {
      // Tipo novo com URL: entra como documento; só registra o que era.
      linhas.push(`[Mandó un adjunto (${tipo}) por ${rede}]`);
    }
  }

  return { attachments, linhas };
}

/** O corpo final: o texto da pessoa seguido das linhas legíveis dos anexos. */
export function corpoComAnexos(texto: string | null, linhas: string[]): string | null {
  const partes = [texto, ...linhas].filter((p): p is string => Boolean(p && p.length > 0));
  return partes.length > 0 ? partes.join("\n") : null;
}
