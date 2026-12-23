import { withAuth, ok, fail } from "@/server/api";
import { IMPORT_MAX_BYTES, importSummary } from "@/lib/taskImport";
import { commitImport, prepareImport } from "@/server/services/taskImport";

/**
 * Import zadan i pozycji checklisty z pliku CSV / XLSX (multipart: `file`,
 * `defaultProjectId`, `commit`). Bez `commit=1` zwraca podglad i niczego nie zapisuje.
 * Z `commit=1` zapisuje — tylko gdy kazdy wiersz obu czesci jest poprawny;
 * inaczej 422 z tym samym podgladem.
 */
export const POST = withAuth("tasks", async (user, req) => {
  // Rozmiar sprawdzany przed wczytaniem: `formData()` buforuje cale cialo w pamieci,
  // wiec wielki plik zajmowal RAM serwera, zanim doszlo do kontroli `file.size`.
  // Zapas 64 KB na naglowki multipart i pozostale pola formularza.
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > IMPORT_MAX_BYTES + 64 * 1024) {
    return fail(413, `Plik jest za duży — najwyżej ${IMPORT_MAX_BYTES / 1024 / 1024} MB.`);
  }
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !(file instanceof File)) return fail(422, "Wybierz plik CSV albo XLSX.");
  if (file.size > IMPORT_MAX_BYTES) {
    return fail(413, `Plik jest za duży — najwyżej ${IMPORT_MAX_BYTES / 1024 / 1024} MB.`);
  }

  const defaultProjectId = String(form.get("defaultProjectId") ?? "").trim() || null;
  const commit = form.get("commit") === "1";
  const fileName = file.name.slice(0, 200) || "plik";

  const prepared = await prepareImport(
    user,
    Buffer.from(await file.arrayBuffer()),
    fileName,
    defaultProjectId,
  );
  if ("error" in prepared) return fail(422, prepared.error);
  if (!commit) return ok(prepared.preview);

  const { preview } = prepared;
  const bad =
    preview.total - preview.valid + (preview.checklist ? preview.checklist.total - preview.checklist.valid : 0);
  if (bad > 0) {
    return fail(
      422,
      `${bad} ${bad === 1 ? "wiersz ma" : "wiersze mają"} błędy — popraw plik i wczytaj go ponownie.`,
      preview,
    );
  }

  const result = await commitImport(user, prepared.resolved, prepared.checklist, fileName);
  return ok(
    {
      created: result.codes.length,
      codes: result.codes,
      projectIds: result.projectIds,
      checklistCreated: result.checklistCount,
      message: `Zaimportowano ${importSummary(result.codes.length, result.checklistCount)}.`,
    },
    201,
  );
});
