// País del contacto a partir del prefijo internacional de su teléfono
// (pedido de Jay, 8-dic-2026: "la banderita y el nombre del país, para saber
// ese cliente dónde es"). Se usa en la cabecera del chat de la Bandeja.
//
// La bandera es una imagen (`/banderas/<iso>.svg`, de flag-icons, MIT) y no un
// emoji: en Windows los emojis de banderas no se dibujan y salen dos letras.
//
// Solo los países que tienen imagen en `public/banderas/`. Un prefijo que no
// está en la lista devuelve null y la cabecera queda como antes.

export type PaisDelTelefono = { iso: string; nombre: string };

const PREFIJOS: Record<string, PaisDelTelefono> = {
  // Centroamérica y Caribe
  "502": { iso: "gt", nombre: "Guatemala" },
  "503": { iso: "sv", nombre: "El Salvador" },
  "504": { iso: "hn", nombre: "Honduras" },
  "505": { iso: "ni", nombre: "Nicaragua" },
  "506": { iso: "cr", nombre: "Costa Rica" },
  "507": { iso: "pa", nombre: "Panamá" },
  "509": { iso: "ht", nombre: "Haití" },
  "53": { iso: "cu", nombre: "Cuba" },
  // Sudamérica
  "51": { iso: "pe", nombre: "Perú" },
  "54": { iso: "ar", nombre: "Argentina" },
  "55": { iso: "br", nombre: "Brasil" },
  "56": { iso: "cl", nombre: "Chile" },
  "57": { iso: "co", nombre: "Colombia" },
  "58": { iso: "ve", nombre: "Venezuela" },
  "591": { iso: "bo", nombre: "Bolivia" },
  "593": { iso: "ec", nombre: "Ecuador" },
  "595": { iso: "py", nombre: "Paraguay" },
  "598": { iso: "uy", nombre: "Uruguay" },
  // Norteamérica (el +1 se resuelve aparte, por el código de área)
  "52": { iso: "mx", nombre: "México" },
  // Europa y otros
  "34": { iso: "es", nombre: "España" },
  "39": { iso: "it", nombre: "Italia" },
  "33": { iso: "fr", nombre: "Francia" },
  "49": { iso: "de", nombre: "Alemania" },
  "44": { iso: "gb", nombre: "Reino Unido" },
  "351": { iso: "pt", nombre: "Portugal" },
  "41": { iso: "ch", nombre: "Suiza" },
  "31": { iso: "nl", nombre: "Países Bajos" },
  "32": { iso: "be", nombre: "Bélgica" },
  "43": { iso: "at", nombre: "Austria" },
  "61": { iso: "au", nombre: "Australia" },
};

// +1 comparte prefijo: el código de área (3 cifras) dice el país.
const AREA_PUERTO_RICO = new Set(["787", "939"]);
const AREA_REP_DOMINICANA = new Set(["809", "829", "849"]);
const AREA_CANADA = new Set(
  (
    "204 226 236 249 250 263 289 306 343 354 365 367 368 382 403 416 418 428 431 437 438 450 " +
    "468 474 506 514 519 548 579 581 584 587 604 613 639 647 672 683 705 709 742 753 778 780 " +
    "782 807 819 825 867 873 879 902 905"
  ).split(" "),
);

const ISO_POR_NOMBRE = new Map<string, string>([
  ...Object.values(PREFIJOS).map((p) => [p.nombre, p.iso] as [string, string]),
  ["Puerto Rico", "pr"],
  ["República Dominicana", "do"],
  ["Canadá", "ca"],
  ["Estados Unidos", "us"],
]);

/** Código de la bandera (`/banderas/<iso>.svg`) de un país por su nombre; null si no hay imagen. */
export function isoDelPais(nombre: string): string | null {
  return ISO_POR_NOMBRE.get(nombre) ?? null;
}

export function paisDelTelefono(telefono: string | null | undefined): PaisDelTelefono | null {
  if (!telefono) return null;
  let digitos = telefono.replace(/\D/g, "");
  if (telefono.trim().startsWith("00")) digitos = digitos.slice(2);
  if (digitos.length < 8) return null;

  if (digitos.startsWith("1") && digitos.length === 11) {
    const area = digitos.slice(1, 4);
    if (AREA_PUERTO_RICO.has(area)) return { iso: "pr", nombre: "Puerto Rico" };
    if (AREA_REP_DOMINICANA.has(area)) return { iso: "do", nombre: "República Dominicana" };
    if (AREA_CANADA.has(area)) return { iso: "ca", nombre: "Canadá" };
    return { iso: "us", nombre: "Estados Unidos" };
  }

  for (const largo of [3, 2]) {
    const pais = PREFIJOS[digitos.slice(0, largo)];
    if (pais) return pais;
  }
  return null;
}
