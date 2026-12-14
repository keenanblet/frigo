import { addDays, isIsoDate, parseIsoDate, type IsoDate } from "@/lib/dates";

/**
 * Saisie rapide d'une ligne : « 6 œufs », « lardons 29/10 », « 500 g farine j+5 ».
 * Quantité en tête (ou « x6 » en fin), date en fin. Les deux sont facultatives.
 */
export type ParsedInput = {
  /** Nom sans quantité ni date, tel que saisi. */
  name: string;
  quantity: number | null;
  unit: string | null;
  date: IsoDate | null;
  /** Vrai si la date a été écrite jour/mois (donc lue sur l'emballage). */
  exactDate: boolean;
  /** Texte saisi sans la date (remplace le champ quand on choisit une puce). */
  textWithoutDate: string;
  /** Texte saisi sans la quantité (la remplace quand on la règle avec − / +). */
  textWithoutQuantity: string;
  /** Fin de saisie qui ressemble à une date sans en être une : « 31/02 », « 29/ ». */
  invalidDate: string | null;
};

const MONTHS: Record<string, number> = {
  janv: 1, janvier: 1,
  fevr: 2, fev: 2, fevrier: 2,
  mars: 3,
  avr: 4, avril: 4,
  mai: 5,
  juin: 6,
  juil: 7, juillet: 7,
  aout: 8,
  sept: 9, septembre: 9,
  oct: 10, octobre: 10,
  nov: 11, novembre: 11,
  dec: 12, decembre: 12,
};

const MAX_QUANTITY = 99_999;

const DATE_TAIL = /(?:^|\s)(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?$/;
const MONTH_TAIL = /(?:^|\s)(\d{1,2})(?:er)?\s+([a-zéûè]{3,9})\.?(?:\s+(\d{4}))?$/i;
const RELATIVE_TAIL = /(?:^|\s)(?:j\s?\+\s?(\d{1,3})|\+\s?(\d{1,3})\s?j(?:ours?)?)$/i;
const WORD_TAIL = /(?:^|\s)(aujourd['’]hui|auj\.?|demain)$/i;
const BROKEN_DATE_TAIL = /(?:^|\s)(\d{1,4}\/[\d/]*)$/;

const QUANTITY_HEAD =
  /^(?:x\s?)?(\d{1,5}(?:[.,]\d{1,2})?)\s*(?:(kg|g|cl|ml|l|x)(?=\s))?\s*(?:de\s+|d['’]\s*)?(?=\p{L})(.+)$/iu;
const QUANTITY_TAIL = /^(.*\p{L}.*)\s[x×]\s?(\d{1,5})$/iu;

function iso(year: number, month: number, day: number): IsoDate | null {
  const value = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return isIsoDate(value) ? value : null;
}

/** Sans année, une date déjà passée désigne l'année suivante. */
function resolveDate(day: number, month: number, year: string | undefined, today: IsoDate): IsoDate | null {
  if (year) return iso(year.length === 2 ? 2000 + Number(year) : Number(year), month, day);
  const current = parseIsoDate(today).year;
  const thisYear = iso(current, month, day);
  if (thisYear && thisYear >= today) return thisYear;
  return iso(current + 1, month, day);
}

type Tail = { index: number; date: IsoDate | null; exact: boolean };

function findDate(text: string, today: IsoDate): Tail | null {
  let m = DATE_TAIL.exec(text);
  if (m) return { index: m.index, date: resolveDate(Number(m[1]), Number(m[2]), m[3], today), exact: true };

  m = MONTH_TAIL.exec(text);
  if (m) {
    const month = MONTHS[m[2].toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")];
    if (month) return { index: m.index, date: resolveDate(Number(m[1]), month, m[3], today), exact: true };
  }

  m = RELATIVE_TAIL.exec(text);
  if (m) {
    const days = Number(m[1] ?? m[2]);
    return { index: m.index, date: addDays(today, days), exact: false };
  }

  m = WORD_TAIL.exec(text);
  if (m) return { index: m.index, date: addDays(today, /^demain$/i.test(m[1]) ? 1 : 0), exact: false };

  m = BROKEN_DATE_TAIL.exec(text);
  if (m) return { index: m.index, date: null, exact: true };
  return null;
}

export function parseQuickInput(raw: string, today: IsoDate): ParsedInput {
  const text = raw.replace(/\s+/g, " ").trim();
  const tail = findDate(text, today);
  const body = tail ? text.slice(0, tail.index).trim() : text;

  let name = body;
  let quantity: number | null = null;
  let unit: string | null = null;

  const head = QUANTITY_HEAD.exec(body);
  const end = head ? null : QUANTITY_TAIL.exec(body);
  if (head || end) {
    const value = head ? Number(head[1].replace(",", ".")) : Number(end![2]);
    if (value > 0 && value <= MAX_QUANTITY) {
      quantity = value;
      name = (head ? head[3] : end![1]).trim();
      const rawUnit = head?.[2]?.toLowerCase();
      unit = rawUnit && rawUnit !== "x" ? (rawUnit === "l" ? "L" : rawUnit) : null;
    }
  }

  return {
    name,
    quantity,
    unit,
    date: tail?.date ?? null,
    exactDate: Boolean(tail?.date && tail.exact),
    textWithoutDate: body,
    textWithoutQuantity: tail ? `${name} ${text.slice(tail.index).trim()}`.trim() : name,
    invalidDate: tail && !tail.date ? text.slice(tail.index).trim() : null,
  };
}
