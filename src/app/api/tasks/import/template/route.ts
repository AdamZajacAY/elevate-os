import { withAuth } from "@/server/api";
import { templateCsv, templateXlsx } from "@/server/services/taskImportTemplate";

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/**
 * Szablon importu: `?format=xlsx` (domyslnie; arkusze zadan i checklisty) albo
 * `?format=csv` (zadania) i `?format=csv&arkusz=checklista` (sama checklista).
 * `projectId` ustawia projekt na poczatku slownikow i jego etapy na liscie rozwijanej.
 */
export const GET = withAuth("tasks", async (user, req) => {
  const url = new URL(req.url);
  const format = url.searchParams.get("format") === "csv" ? "csv" : "xlsx";
  const projectId = url.searchParams.get("projectId") || null;
  const part = url.searchParams.get("arkusz") === "checklista" ? "checklist" : "tasks";

  const body = format === "csv" ? templateCsv(part) : await templateXlsx(user, projectId);
  const fileName =
    format === "csv" && part === "checklist"
      ? "szablon-importu-checklisty.csv"
      : `szablon-importu-zadan.${format}`;
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": format === "csv" ? "text/csv; charset=utf-8" : XLSX_TYPE,
      "Content-Disposition": `attachment; filename="${fileName}"`,
      // Slowniki zawieraja liste osob i projektow — bez zapisu w cache po drodze.
      "Cache-Control": "private, no-store",
    },
  });
});
