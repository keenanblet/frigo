/** Minuscules, sans accents ni ponctuation : « Crème  d'Isigny » → « creme d isigny ». */
export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Clé de comparaison : normalisée et sans marque de pluriel (« Œufs » = « oeuf »).
 * « pâtes » garde son s, sinon les pâtes se confondraient avec le pâté.
 */
export function foodKey(text: string): string {
  return normalizeText(text)
    .split(" ")
    .map((word) => (word.length > 3 && word !== "pates" ? word.replace(/[sx]$/, "") : word))
    .join(" ");
}

/** Première lettre en capitale, le reste tel que saisi. */
export function capitalize(text: string): string {
  return text.charAt(0).toLocaleUpperCase("fr") + text.slice(1);
}
