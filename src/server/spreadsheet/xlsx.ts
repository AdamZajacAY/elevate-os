import { buildZip, openZip, ZipError } from "@/server/spreadsheet/zip";

/**
 * Odczyt i zapis XLSX (Office Open XML) bez zewnetrznej biblioteki.
 *
 * Odczyt bierze jeden arkusz i zwraca surowe wartosci komorek: tekst, liczbe albo
 * wartosc logiczna. Daty w XLSX sa liczbami (dni od 1899-12-30) — co jest data,
 * rozstrzyga import po kolumnie, nie po stylu komorki.
 */

export type Cell = string | number | boolean | null;

export type SheetData = {
  sheetName: string;
  rows: Cell[][];
  /** Skoroszyt liczy daty od 1904 roku (stare pliki z Maca). */
  date1904: boolean;
};

// ── Odczyt ───────────────────────────────────────────────────────────────────

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodeXml(text: string): string {
  return text
    .replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, e: string) => {
      if (e[0] !== "#") return ENTITY[e];
      const code = e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return String.fromCodePoint(code);
    })
    // Excel koduje znaki sterujace jako _xHHHH_ (np. _x000D_ dla CR).
    .replace(/_x([0-9a-fA-F]{4})_/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
}

function attributes(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    out[m[1]] = decodeXml(m[2] ?? m[3] ?? "");
  }
  return out;
}

/** Tekst wszystkich elementow <t> (z pominieciem fonetyki <rPh>). */
function textRuns(xml: string): string {
  const clean = xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, "");
  let out = "";
  for (const m of clean.matchAll(/<(?:\w+:)?t\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?t>)/g)) {
    out += decodeXml(m[1] ?? "");
  }
  return out;
}

function columnIndex(ref: string): number {
  let col = 0;
  for (const ch of ref.toUpperCase()) {
    if (ch < "A" || ch > "Z") break;
    col = col * 26 + (ch.charCodeAt(0) - 64);
  }
  return col - 1;
}

function readText(zip: ReturnType<typeof openZip>, name: string): string | null {
  const buf = zip.read(name);
  return buf ? buf.toString("utf8") : null;
}

/** Sciezka celu relacji wzgledem katalogu xl/. */
function resolveTarget(target: string): string {
  if (target.startsWith("/")) return target.slice(1);
  const parts = ["xl", ...target.split("/")];
  const out: string[] = [];
  for (const p of parts) {
    if (p === "..") out.pop();
    else if (p !== "." && p !== "") out.push(p);
  }
  return out.join("/");
}

export type Workbook = {
  /** Nazwy arkuszy w kolejnosci ze skoroszytu. */
  sheetNames: string[];
  date1904: boolean;
  /** Wiersze arkusza o nazwie (bez wzgledu na wielkosc liter) albo null, gdy go nie ma. */
  read: (name: string) => Cell[][] | null;
};

/** Otwiera skoroszyt; arkusze czyta dopiero `read`, wiec nieuzywane nie kosztuja. */
export function openXlsx(buf: Buffer): Workbook {
  const zip = openZip(buf);
  const workbook = readText(zip, "xl/workbook.xml");
  if (!workbook) throw new ZipError("To archiwum nie jest skoroszytem Excel (brak xl/workbook.xml)");

  const rels = new Map<string, string>();
  for (const m of (readText(zip, "xl/_rels/workbook.xml.rels") ?? "").matchAll(
    /<(?:\w+:)?Relationship\b([^>]*)\/?>/g,
  )) {
    const a = attributes(m[1]);
    if (a.Id && a.Target) rels.set(a.Id, resolveTarget(a.Target));
  }

  const sheets: { name: string; path: string }[] = [];
  for (const m of workbook.matchAll(/<(?:\w+:)?sheet\b([^>]*)\/?>/g)) {
    const a = attributes(m[1]);
    const relId = a["r:id"] ?? Object.entries(a).find(([k]) => k.endsWith(":id"))?.[1];
    const path = relId ? rels.get(relId) : undefined;
    if (a.name && path) sheets.push({ name: a.name, path });
  }
  if (sheets.length === 0) throw new ZipError("Skoroszyt nie ma arkuszy");

  const date1904 = /<(?:\w+:)?workbookPr\b[^>]*\bdate1904\s*=\s*["'](?:1|true)["']/.test(workbook);

  const shared: string[] = [];
  const sst = readText(zip, "xl/sharedStrings.xml");
  if (sst) {
    for (const m of sst.matchAll(/<(?:\w+:)?si\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g)) {
      shared.push(textRuns(m[1] ?? ""));
    }
  }

  function read(name: string): Cell[][] | null {
    const sheet = sheets.find((s) => s.name.toLowerCase() === name.toLowerCase());
    if (!sheet) return null;
    const xml = readText(zip, sheet.path);
    if (!xml) throw new ZipError(`Brak danych arkusza „${sheet.name}”`);
    return parseSheetXml(xml, shared);
  }

  return { sheetNames: sheets.map((s) => s.name), date1904, read };
}

/**
 * Czyta arkusz o podanej nazwie (bez wzgledu na wielkosc liter), a gdy go nie ma —
 * pierwszy arkusz skoroszytu.
 */
export function readXlsx(buf: Buffer, preferredSheet?: string): SheetData {
  const book = openXlsx(buf);
  const wanted = preferredSheet?.toLowerCase();
  const sheetName = book.sheetNames.find((n) => n.toLowerCase() === wanted) ?? book.sheetNames[0];
  return { sheetName, rows: book.read(sheetName) ?? [], date1904: book.date1904 };
}

function parseSheetXml(xml: string, shared: string[]): Cell[][] {
  const rows: Cell[][] = [];
  let rowIndex = -1;
  for (const rm of xml.matchAll(
    /<(?:\w+:)?row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g,
  )) {
    const ra = attributes(rm[1]);
    rowIndex = ra.r ? Number(ra.r) - 1 : rowIndex + 1;
    if (!Number.isInteger(rowIndex) || rowIndex < 0 || rowIndex > 1_048_575) continue;
    const row: Cell[] = [];
    let colIndex = -1;
    for (const cm of (rm[2] ?? "").matchAll(
      /<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g,
    )) {
      const ca = attributes(cm[1]);
      colIndex = ca.r ? columnIndex(ca.r) : colIndex + 1;
      if (colIndex < 0 || colIndex > 16_383) continue;
      const inner = cm[2] ?? "";
      const v = /<(?:\w+:)?v\b[^>]*>([\s\S]*?)<\/(?:\w+:)?v>/.exec(inner)?.[1];
      let value: Cell = null;
      switch (ca.t) {
        case "s":
          value = v === undefined ? null : (shared[Number(v)] ?? null);
          break;
        case "inlineStr": {
          const is = /<(?:\w+:)?is\b[^>]*>([\s\S]*?)<\/(?:\w+:)?is>/.exec(inner)?.[1];
          value = is === undefined ? null : textRuns(is);
          break;
        }
        case "str":
        case "e":
          value = v === undefined ? null : decodeXml(v);
          break;
        case "b":
          value = v === undefined ? null : v.trim() === "1";
          break;
        default: {
          if (v === undefined) break;
          const n = Number(v);
          value = Number.isFinite(n) ? n : decodeXml(v);
        }
      }
      row[colIndex] = value;
    }
    rows[rowIndex] = row;
  }

  // Dziury po pustych wierszach i komorkach jako null — prostsze dalsze przetwarzanie.
  return Array.from(rows, (row) => Array.from(row ?? [], (c) => (c === undefined ? null : c)));
}

/**
 * Liczba z komorki daty (numer seryjny Excela) jako dzien i opcjonalnie godzina.
 * Numer seryjny to "czas na scianie", bez strefy — dlatego liczymy w UTC.
 */
export function excelSerialToParts(
  serial: number,
  date1904: boolean,
): { ymd: string; hm: string | null } | null {
  if (!Number.isFinite(serial) || serial < 1) return null;
  const days = serial + (date1904 ? 1462 : 0);
  const ms = Math.round(((days - 25569) * 86400000) / 60000) * 60000; // do pelnej minuty
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return null;
  const iso = d.toISOString();
  const hm = iso.slice(11, 16);
  return { ymd: iso.slice(0, 10), hm: hm === "00:00" ? null : hm };
}

// ── Zapis ────────────────────────────────────────────────────────────────────

/** Style komorek w szablonie (indeksy cellXfs w styles.xml). */
export const XLSX_STYLE = {
  normal: 0,
  header: 1,
  wrap: 2,
  bold: 3,
  muted: 4,
  title: 5,
} as const;

export type WriteCell = { value: string | number; style?: number } | string | number | null;

export type Validation = {
  /** Zakres, np. "D2:D501". */
  sqref: string;
  type: "list" | "decimal";
  /** Dla listy: formula zakresu ('Arkusz'!$A$2:$A$9) albo wartosci w cudzyslowie ("A,B,C"). */
  formula1: string;
  formula2?: string;
  /** stop — odrzuca inne wartosci; information — tylko podpowiada. */
  errorStyle: "stop" | "information";
  prompt?: string;
  error?: string;
};

export type WriteSheet = {
  name: string;
  rows: WriteCell[][];
  /** Szerokosci kolumn w znakach. */
  widths?: number[];
  freezeHeader?: boolean;
  validations?: Validation[];
};

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    // Znaki sterujace sa w XML 1.0 niedozwolone (poza tab, LF, CR).
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
}

export function columnLetter(index: number): string {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function sheetXml(sheet: WriteSheet, selected: boolean): string {
  const parts: string[] = [];
  parts.push(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
  );
  parts.push(`<sheetViews><sheetView workbookViewId="0"${selected ? ' tabSelected="1"' : ""}>`);
  if (sheet.freezeHeader) {
    parts.push(
      '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>',
      '<selection pane="bottomLeft" activeCell="A2" sqref="A2"/>',
    );
  }
  parts.push("</sheetView></sheetViews>");
  if (sheet.widths?.length) {
    parts.push("<cols>");
    sheet.widths.forEach((w, i) =>
      parts.push(`<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`),
    );
    parts.push("</cols>");
  }
  parts.push("<sheetData>");
  sheet.rows.forEach((row, r) => {
    parts.push(`<row r="${r + 1}">`);
    row.forEach((cell, c) => {
      if (cell === null || cell === "") return;
      const { value, style } = typeof cell === "object" ? cell : { value: cell, style: undefined };
      const ref = `${columnLetter(c)}${r + 1}`;
      const s = style ? ` s="${style}"` : "";
      if (typeof value === "number") {
        parts.push(`<c r="${ref}"${s}><v>${value}</v></c>`);
      } else {
        parts.push(
          `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`,
        );
      }
    });
    parts.push("</row>");
  });
  parts.push("</sheetData>");
  if (sheet.validations?.length) {
    parts.push(`<dataValidations count="${sheet.validations.length}">`);
    for (const v of sheet.validations) {
      const attrs = [
        `type="${v.type}"`,
        v.type === "decimal" ? 'operator="between"' : "",
        'allowBlank="1"',
        `errorStyle="${v.errorStyle}"`,
        'showInputMessage="1"',
        'showErrorMessage="1"',
        v.prompt ? `prompt="${escapeXml(v.prompt)}"` : "",
        v.error ? `error="${escapeXml(v.error)}"` : "",
        `sqref="${v.sqref}"`,
      ]
        .filter(Boolean)
        .join(" ");
      parts.push(`<dataValidation ${attrs}><formula1>${escapeXml(v.formula1)}</formula1>`);
      if (v.formula2 !== undefined) parts.push(`<formula2>${escapeXml(v.formula2)}</formula2>`);
      parts.push("</dataValidation>");
    }
    parts.push("</dataValidations>");
  }
  parts.push(
    '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>',
    "</worksheet>",
  );
  return parts.join("");
}

const STYLES_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<fonts count="5">' +
  '<font><sz val="11"/><name val="Calibri"/><family val="2"/></font>' +
  '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>' +
  '<font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font>' +
  '<font><i/><sz val="10"/><color rgb="FF6B7280"/><name val="Calibri"/><family val="2"/></font>' +
  '<font><b/><sz val="14"/><name val="Calibri"/><family val="2"/></font>' +
  "</fonts>" +
  '<fills count="3">' +
  '<fill><patternFill patternType="none"/></fill>' +
  '<fill><patternFill patternType="gray125"/></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FF1E3A8A"/><bgColor indexed="64"/></patternFill></fill>' +
  "</fills>" +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="6">' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' +
  '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top"/></xf>' +
  '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' +
  '<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  "</cellXfs>" +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  "</styleSheet>";

/** Sklada skoroszyt XLSX. Pierwszy arkusz jest aktywny po otwarciu. */
export function buildXlsx(sheets: WriteSheet[]): Buffer {
  const sheetEntries = sheets.map((sheet, i) => ({
    name: `xl/worksheets/sheet${i + 1}.xml`,
    data: sheetXml(sheet, i === 0),
  }));

  const contentTypes =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    sheets
      .map(
        (_, i) =>
          `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
      )
      .join("") +
    "</Types>";

  const rootRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    "</Relationships>";

  const workbook =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<bookViews><workbookView activeTab="0"/></bookViews><sheets>' +
    sheets
      .map((s, i) => `<sheet name="${escapeXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
      .join("") +
    "</sheets></workbook>";

  const workbookRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    sheets
      .map(
        (_, i) =>
          `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
      )
      .join("") +
    `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    "</Relationships>";

  return buildZip([
    { name: "[Content_Types].xml", data: contentTypes },
    { name: "_rels/.rels", data: rootRels },
    { name: "xl/workbook.xml", data: workbook },
    { name: "xl/_rels/workbook.xml.rels", data: workbookRels },
    { name: "xl/styles.xml", data: STYLES_XML },
    ...sheetEntries,
  ]);
}
