/**
 * Utilitaires de dates, sans dépendance (Intl uniquement).
 *
 * Toutes les dates métier sont des chaînes `YYYY-MM-DD` (type Postgres `date`).
 * Ne jamais faire `new Date("2026-12-12")` puis une conversion locale :
 * la chaîne est interprétée en UTC, d'où un décalage d'un jour possible.
 * Ici, tous les calculs passent par `Date.UTC` (aucun effet heure d'été).
 */

export type IsoDate = string;
export type Urgency = "expired" | "today" | "soon" | "ok";

export const DEFAULT_TIMEZONE = "Europe/Paris";
export const DEFAULT_SOON_THRESHOLD = 3;
const DAY_MS = 86_400_000;

/**
 * Aliment sans date limite (placards, congélateur…). Une vraie date, très lointaine :
 * il se trie en dernier, n'est jamais urgent et ne déclenche aucune notification,
 * côté client comme en SQL. À ne jamais afficher telle quelle.
 */
export const NO_DATE: IsoDate = "9999-12-31";
/** Même information à partir des jours restants (`daysLeft`). */
export const isUndated = (days: number): boolean => days > 1_000_000;
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad(n: number, len = 2) {
  return String(n).padStart(len, "0");
}

/** Découpe une date ISO en composantes (lève une erreur si invalide). */
export function parseIsoDate(iso: IsoDate): { year: number; month: number; day: number } {
  const m = ISO_RE.exec(iso);
  if (!m) throw new RangeError(`Date invalide (YYYY-MM-DD attendu) : ${iso}`);
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    throw new RangeError(`Date inexistante : ${iso}`);
  }
  return { year, month, day };
}

export function isIsoDate(value: string): value is IsoDate {
  try {
    parseIsoDate(value);
    return true;
  } catch {
    return false;
  }
}

function toUtcMs(iso: IsoDate) {
  const { year, month, day } = parseIsoDate(iso);
  return Date.UTC(year, month - 1, day);
}

function fromUtcMs(ms: number): IsoDate {
  const d = new Date(ms);
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function zonedParts(timeZone: string, now: Date) {
  const make = (tz: string) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = make(timeZone);
  } catch {
    fmt = make(DEFAULT_TIMEZONE); // fuseau invalide : repli prudent
  }
  const parts: Record<string, number> = {};
  for (const p of fmt.formatToParts(now)) {
    if (p.type !== "literal") parts[p.type] = Number(p.value);
  }
  return parts as { year: number; month: number; day: number; hour: number; minute: number; second: number };
}

/** Date du jour (YYYY-MM-DD) dans un fuseau IANA, ex. "Europe/Paris". */
export function todayInZone(timeZone: string = DEFAULT_TIMEZONE, now: Date = new Date()): IsoDate {
  const { year, month, day } = zonedParts(timeZone, now);
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

/** Ajoute (ou retire) des jours à une date ISO. */
export function addDays(iso: IsoDate, days: number): IsoDate {
  return fromUtcMs(toUtcMs(iso) + days * DAY_MS);
}

/** Jours restants entre aujourd'hui et la date limite (négatif si dépassée). */
export function daysLeft(expiry: IsoDate, today: IsoDate): number {
  return Math.round((toUtcMs(expiry) - toUtcMs(today)) / DAY_MS);
}

/** Urgence, alignée sur la vue SQL `foods_with_urgency`. */
export function urgencyOf(days: number, soonThreshold: number = DEFAULT_SOON_THRESHOLD): Urgency {
  if (days < 0) return "expired";
  if (days === 0) return "today";
  if (days <= soonThreshold) return "soon";
  return "ok";
}

/** Libellé court pour la pastille : "Périmé", "Auj.", "Demain", "2 j". */
export function shortDaysLabel(days: number): string {
  if (days < 0) return "Périmé";
  if (days === 0) return "Auj.";
  if (days === 1) return "Demain";
  return `${days} j`;
}

/** Libellé long, écrit comme par un humain : "Plus que 2 jours". */
export function longDaysLabel(days: number, soonThreshold: number = DEFAULT_SOON_THRESHOLD): string {
  if (isUndated(days)) return "Sans date limite";
  if (days === -1) return "Date dépassée depuis hier";
  if (days < -1) return `Date dépassée depuis ${-days} jours`;
  if (days === 0) return "À consommer aujourd'hui";
  if (days === 1) return "À consommer demain";
  if (days <= soonThreshold) return `Plus que ${days} jours`;
  return `Encore ${days} jours`;
}

const shortFmt = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", timeZone: "UTC" });
const numericFmt = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", timeZone: "UTC" });
const longFmt = new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

/** "ven. 15" */
export function formatShortDate(iso: IsoDate): string {
  return shortFmt.format(toUtcMs(iso));
}

const dayMonthFmt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", timeZone: "UTC" });
const dayMonthYearFmt = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/** Date limite sans ambiguïté : "ven. 15" sous 7 jours, sinon "29 oct.", "5 nov. 2027" (à plus de 10 mois), "sans date". */
export function formatExpiry(iso: IsoDate, today: IsoDate): string {
  if (iso === NO_DATE) return "sans date";
  const days = daysLeft(iso, today);
  if (days >= 0 && days < 7) return formatShortDate(iso);
  // L'année n'est utile que si le jour et le mois seuls prêtent à confusion.
  const unambiguous = days > -180 && days < 300;
  return (unambiguous ? dayMonthFmt : dayMonthYearFmt).format(toUtcMs(iso));
}

const fullFmt = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** Date complète pour le bouton calendrier : "ven. 18 déc.", "5 nov. 2027" l'année suivante. */
export function formatPickedDate(iso: IsoDate, today: IsoDate): string {
  const sameYear = parseIsoDate(iso).year === parseIsoDate(today).year;
  return (sameYear ? fullFmt : dayMonthYearFmt).format(toUtcMs(iso));
}

/** "15/12" */
export function formatNumericDate(iso: IsoDate): string {
  return numericFmt.format(toUtcMs(iso));
}

/** "vendredi 15 décembre" */
export function formatLongDate(iso: IsoDate): string {
  return longFmt.format(toUtcMs(iso));
}

/** Millisecondes jusqu'au prochain minuit dans le fuseau (pour recalculer l'urgence). */
export function msUntilNextMidnight(timeZone: string = DEFAULT_TIMEZONE, now: Date = new Date()): number {
  const { hour, minute, second } = zonedParts(timeZone, now);
  const elapsed = ((hour * 60 + minute) * 60 + second) * 1000 + now.getMilliseconds();
  return Math.max(1000, DAY_MS - elapsed);
}
