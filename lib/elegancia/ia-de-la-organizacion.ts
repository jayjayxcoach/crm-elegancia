// Nombre de la IA que atiende los chats de cada organización (pedido de Jay,
// 8-dic-2026): en la cabecera del chat, donde decía «Sin responsable» o
// «Automático», sale el nombre de la IA con su círculo «IA».
//
// Solo Invitaciones de Amor tiene IA con nombre (Vale). Las otras
// organizaciones de esta instalación (Denisse Sandoval, Mochila Tech) siguen
// viendo la cabecera como siempre: devuelve null.
const IA_POR_ORGANIZACION: Record<string, string> = {
  // Invitaciones de Amor (slug minha-empresa)
  "6f7cea7b-8afc-4323-a093-7db0f445c5c4": "Vale",
};

export function iaDeLaOrganizacion(orgId: string | null | undefined): string | null {
  if (!orgId) return null;
  return IA_POR_ORGANIZACION[orgId] ?? null;
}
