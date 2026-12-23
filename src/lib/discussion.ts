/**
 * Wspolne drobiazgi komentarzy i notatek (zadania i projekty): odmiana liczebnikow
 * i wyszukiwanie adresow w tekscie, zeby link wklejony do notatki dalo sie kliknac.
 */

function plural(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one;
  const last = n % 10;
  const lastTwo = n % 100;
  return last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14) ? few : many;
}

/** "1 komentarz", "3 komentarze", "5 komentarzy". */
export function commentsWord(n: number): string {
  return plural(n, "komentarz", "komentarze", "komentarzy");
}

/** "1 notatka", "3 notatki", "5 notatek". */
export function notesWord(n: number): string {
  return plural(n, "notatka", "notatki", "notatek");
}

/** "1 zmiana", "3 zmiany", "5 zmian" — historia zadania. */
export function changesWord(n: number): string {
  return plural(n, "zmiana", "zmiany", "zmian");
}

export type TextPart = { text: string; href?: string };

// Adres konczy sie na bialym znaku; koncowa interpunkcja ("…, zobacz https://x.pl.")
// nalezy do zdania, nie do linku.
const URL_PATTERN = /https?:\/\/[^\s<>"]+/g;
const TRAILING = /[.,;:!?)\]}'"]+$/;

/** Dzieli tekst na zwykle fragmenty i adresy http(s). Inne schematy (javascript:) zostaja tekstem. */
export function splitLinks(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    const raw = match[0];
    const href = raw.replace(TRAILING, "");
    const start = match.index ?? 0;
    if (start > last) parts.push({ text: text.slice(last, start) });
    parts.push({ text: href, href });
    last = start + href.length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}
