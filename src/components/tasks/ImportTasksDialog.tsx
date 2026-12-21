"use client";

import { useRef, useState } from "react";
import { PHASE_LABEL, PRIORITY_LABEL, TASK_STATUS_LABEL, labelOf } from "@/lib/domain";
import { taskKindLabel } from "@/lib/tasks";
import { formatHours } from "@/lib/format";
import {
  IMPORT_ACCEPT,
  IMPORT_MAX_ROWS,
  importSummary,
  type ImportPreview,
} from "@/lib/taskImport";

const field =
  "mt-1.5 w-full rounded-lg border border-border bg-bg px-3 py-2 text-[14px] text-ink outline-none focus:border-accent";
const labelClass = "font-mono text-[10.5px] uppercase tracking-wider text-muted";
const secondaryButton =
  "rounded-lg border border-border px-4 py-2 text-[13.5px] font-semibold text-ink-soft hover:bg-surface-2";

/** "1 wiersz", "3 wiersze", "5 wierszy". */
function rowsWord(n: number): string {
  if (n === 1) return "wiersz";
  const last = n % 10;
  const lastTwo = n % 100;
  return last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14) ? "wiersze" : "wierszy";
}

type Done = { message: string; codes: string[] };

type Issues = { errors: string[]; warnings: string[] };

const hasIssues = (r: Issues) => r.errors.length > 0 || r.warnings.length > 0;

function IssuesCell({ row }: { row: Issues }) {
  return (
    <td className="px-3 py-2">
      {!hasIssues(row) && <span className="text-good">✓</span>}
      {row.errors.map((m) => (
        <span key={m} className="block text-crit">
          {m}
        </span>
      ))}
      {row.warnings.map((m) => (
        <span key={m} className="block text-warn">
          {m}
        </span>
      ))}
    </td>
  );
}

/** Naglowek czesci podgladu: "Zadania · 5 wierszy z arkusza „Zadania” · 5 poprawnych". */
function PartHeader({
  title,
  part,
}: {
  title: string;
  part: { sheetName: string | null; total: number; valid: number; rows: Issues[]; ignoredColumns: string[] };
}) {
  const invalid = part.total - part.valid;
  const warned = part.rows.filter((r) => r.warnings.length > 0).length;
  return (
    <>
      <h3 className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[13px]">
        <span className="font-display text-[14.5px] font-bold text-ink">{title}</span>
        <span className="text-ink-soft">
          {part.total} {rowsWord(part.total)}
          {part.sheetName ? ` z arkusza „${part.sheetName}”` : ""}
        </span>
        <span className="text-good">· {part.valid} poprawnych</span>
        {invalid > 0 && <span className="font-semibold text-crit">· {invalid} z błędami</span>}
        {warned > 0 && <span className="text-warn">· {warned} z uwagami</span>}
      </h3>
      {part.ignoredColumns.length > 0 && (
        <p className="rounded-lg border border-warn bg-warn-soft px-3 py-2 text-[12.5px] text-ink">
          Pominięte kolumny (nieznane nagłówki): {part.ignoredColumns.join(", ")}.
        </p>
      )}
    </>
  );
}

/**
 * Import zadan i pozycji checklisty z pliku CSV / XLSX: szablon → plik → podglad
 * z bledami per wiersz → zapis. Zapis idzie tylko przy pliku bez bledow — wszystko
 * naraz, zeby po poprawkach dalo sie wczytac ten sam plik jeszcze raz bez dubli.
 */
export function ImportTasksDialog({
  projects,
  defaultProjectId,
  lockProject = false,
  onClose,
  onImported,
}: {
  projects: { id: string; code: string; name: string }[];
  /** Projekt dla wierszy bez kolumny Projekt ("" — kazdy wiersz podaje projekt). */
  defaultProjectId: string;
  /** Karta projektu: projekt domyslny jest staly. */
  lockProject?: boolean;
  onClose: () => void;
  onImported: () => void;
}) {
  const [projectId, setProjectId] = useState(defaultProjectId);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<"preview" | "commit" | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [onlyIssues, setOnlyIssues] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  // Odpowiedz starszego podgladu nie moze nadpisac nowszego (zmiana pliku albo projektu).
  const requestId = useRef(0);

  const lockedProject = lockProject ? projects.find((p) => p.id === projectId) : undefined;
  const templateQuery = projectId ? `&projectId=${encodeURIComponent(projectId)}` : "";

  async function send(target: File, project: string, commit: boolean) {
    const id = ++requestId.current;
    setPending(commit ? "commit" : "preview");
    setError(null);
    const body = new FormData();
    body.set("file", target);
    body.set("defaultProjectId", project);
    if (commit) body.set("commit", "1");

    const res = await fetch("/api/tasks/import", { method: "POST", body }).catch(() => null);
    if (id !== requestId.current) return;
    setPending(null);
    if (!res) {
      setError("Brak połączenia z serwerem. Spróbuj ponownie.");
      return;
    }
    const data = await res.json().catch(() => ({}));
    if (res.status === 201) {
      setDone({ message: data.message, codes: data.codes ?? [] });
      onImported();
      return;
    }
    if (!res.ok) {
      // Przy zapisie z bledami serwer odsyla tez podglad — pokazujemy go zamiast starego.
      if (data.details?.rows) setPreview(data.details as ImportPreview);
      else setPreview(null);
      setError(data.error ?? "Nie udało się wczytać pliku.");
      return;
    }
    setPreview(data as ImportPreview);
  }

  function chooseFile(next: File | null) {
    setFile(next);
    setPreview(null);
    setOnlyIssues(false);
    if (next) void send(next, projectId, false);
  }

  function changeProject(next: string) {
    setProjectId(next);
    if (file) void send(file, next, false);
  }

  const checklist = preview?.checklist ?? null;
  const invalid = preview
    ? preview.total - preview.valid + (checklist ? checklist.total - checklist.valid : 0)
    : 0;
  const warned = preview
    ? [...preview.rows, ...(checklist?.rows ?? [])].filter((r) => r.warnings.length > 0).length
    : 0;
  const total = preview ? preview.total + (checklist?.total ?? 0) : 0;
  const showTasks = !!preview && (preview.total > 0 || !checklist);
  const showChecklist = !!checklist && checklist.total > 0;
  const taskRows = preview ? (onlyIssues ? preview.rows.filter(hasIssues) : preview.rows) : [];
  const checklistRows = checklist ? (onlyIssues ? checklist.rows.filter(hasIssues) : checklist.rows) : [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-5" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Import zadań i checklisty"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-[960px] flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-card"
      >
        <div className="border-b border-border px-6 pb-4 pt-6">
          <h2 className="font-display text-[19px] font-bold text-ink">Import zadań i checklisty</h2>
          <p className="mt-1 text-[13px] text-ink-soft">
            Plik CSV albo Excel (XLSX), pierwszy wiersz to nagłówki kolumn. Szablon XLSX ma dwa
            arkusze do wypełnienia — „Zadania” i „Checklista” — z listami rozwijanymi, instrukcją
            i słownikami projektów, etapów i osób. Plik CSV to jedna część: zadania albo checklista.
          </p>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {done ? (
            <div role="status" className="rounded-lg border border-good bg-good-soft px-4 py-3 text-[14px] text-ink">
              <p className="font-semibold">{done.message}</p>
              {done.codes.length > 0 && (
                <p className="mt-1 font-mono text-[12px] text-ink-soft">
                  {done.codes.length === 1
                    ? done.codes[0]
                    : `${done.codes[0]} – ${done.codes[done.codes.length - 1]}`}
                </p>
              )}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={`/api/tasks/import/template?format=xlsx${templateQuery}`}
                  className="rounded-lg border border-accent px-3.5 py-2 text-[13px] font-semibold text-accent hover:bg-accent-soft"
                >
                  ↓ Szablon XLSX
                </a>
                <a
                  href={`/api/tasks/import/template?format=csv`}
                  className="rounded-lg border border-border px-3.5 py-2 text-[13px] font-semibold text-ink-soft hover:bg-surface-2"
                >
                  ↓ CSV zadań
                </a>
                <a
                  href={`/api/tasks/import/template?format=csv&arkusz=checklista`}
                  className="rounded-lg border border-border px-3.5 py-2 text-[13px] font-semibold text-ink-soft hover:bg-surface-2"
                >
                  ↓ CSV checklisty
                </a>
                <span className="text-[12px] text-muted">
                  do {IMPORT_MAX_ROWS} wierszy w każdej części
                </span>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className={labelClass}>Projekt dla wierszy bez kodu projektu</span>
                  {lockedProject ? (
                    <p className={`${field} bg-surface-2`}>
                      {lockedProject.code} · {lockedProject.name}
                    </p>
                  ) : (
                    <select
                      className={field}
                      value={projectId}
                      onChange={(e) => changeProject(e.target.value)}
                    >
                      <option value="">— każdy wiersz podaje projekt —</option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.code} · {p.name}
                        </option>
                      ))}
                    </select>
                  )}
                </label>

                <label className="block">
                  <span className={labelClass}>Plik</span>
                  <input
                    ref={inputRef}
                    type="file"
                    accept={IMPORT_ACCEPT}
                    // Ten sam plik wybrany drugi raz (po poprawkach) tez ma wywolac podglad.
                    onClick={(e) => {
                      e.currentTarget.value = "";
                    }}
                    onChange={(e) => chooseFile(e.target.files?.[0] ?? null)}
                    className={`${field} file:mr-3 file:rounded-md file:border-0 file:bg-surface-2 file:px-2.5 file:py-1 file:text-[12.5px] file:font-semibold file:text-ink`}
                  />
                </label>
              </div>
            </>
          )}

          {pending === "preview" && (
            <p role="status" className="text-[13px] text-muted">
              Sprawdzanie pliku…
            </p>
          )}

          {error && (
            <p role="alert" className="rounded-lg border border-crit bg-crit-soft px-3 py-2 text-[13px] text-crit">
              {error}
            </p>
          )}

          {preview && !done && (
            <section aria-label="Podgląd importu" className="space-y-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
                <span className="font-semibold text-ink">
                  Do importu: {importSummary(preview.valid, checklist?.valid ?? 0)}
                </span>
                {invalid > 0 && (
                  <span className="font-semibold text-crit">
                    · {invalid} {rowsWord(invalid)} z błędami
                  </span>
                )}
                {(invalid > 0 || warned > 0) && (
                  <label className="ml-auto flex items-center gap-1.5 text-[12.5px] text-ink-soft">
                    <input
                      type="checkbox"
                      checked={onlyIssues}
                      onChange={(e) => setOnlyIssues(e.target.checked)}
                    />
                    tylko wiersze z uwagami
                  </label>
                )}
              </div>

              {showTasks && (
                <div className="space-y-2">
                  <PartHeader title="Zadania" part={preview} />
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <table className="w-full min-w-[760px] text-left text-[12.5px]">
                      <thead className="bg-surface-2 font-mono text-[10px] uppercase tracking-wider text-muted">
                        <tr>
                          <th className="px-3 py-2">Wiersz</th>
                          <th className="px-3 py-2">Zadanie</th>
                          <th className="px-3 py-2">Projekt · etap</th>
                          <th className="px-3 py-2">Wykonawca</th>
                          <th className="px-3 py-2">Kiedy</th>
                          <th className="px-3 py-2">Uwagi</th>
                        </tr>
                      </thead>
                      <tbody>
                        {taskRows.map((r) => (
                          <tr
                            key={r.line}
                            className={`border-t border-border align-top ${r.errors.length ? "bg-crit-soft/40" : ""}`}
                          >
                            <td className="px-3 py-2 font-mono text-muted">{r.line}</td>
                            <td className="px-3 py-2">
                              <span className="font-semibold text-ink">{r.title || "—"}</span>
                              <span className="block text-[11.5px] text-muted">
                                {taskKindLabel(r.kind)} · {labelOf(TASK_STATUS_LABEL, r.status)} ·{" "}
                                {labelOf(PRIORITY_LABEL, r.priority)}
                                {r.estimatedHours !== null ? ` · ${formatHours(r.estimatedHours).replace(" ", "\u00a0")}` : ""}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-ink-soft">
                              {r.projectCode ?? "—"}
                              {r.stageName && <span className="block text-[11.5px]">{r.stageName}</span>}
                            </td>
                            <td className="px-3 py-2 text-ink-soft">
                              {r.assigneeName ?? "—"}
                              {r.collaboratorNames.length > 0 && (
                                <span className="block text-[11.5px] text-muted">
                                  + {r.collaboratorNames.join(", ")}
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2 text-ink-soft">{r.when ?? "bez terminu"}</td>
                            <IssuesCell row={r} />
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {showChecklist && (
                <div className="space-y-2">
                  <PartHeader title="Checklista" part={checklist} />
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <table className="w-full min-w-[640px] text-left text-[12.5px]">
                      <thead className="bg-surface-2 font-mono text-[10px] uppercase tracking-wider text-muted">
                        <tr>
                          <th className="px-3 py-2">Wiersz</th>
                          <th className="px-3 py-2">Pozycja</th>
                          <th className="px-3 py-2">Projekt</th>
                          <th className="px-3 py-2">Faza</th>
                          <th className="px-3 py-2">Uwagi</th>
                        </tr>
                      </thead>
                      <tbody>
                        {checklistRows.map((r) => (
                          <tr
                            key={r.line}
                            className={`border-t border-border align-top ${r.errors.length ? "bg-crit-soft/40" : ""}`}
                          >
                            <td className="px-3 py-2 font-mono text-muted">{r.line}</td>
                            <td className="px-3 py-2 font-semibold text-ink">{r.label || "—"}</td>
                            <td className="px-3 py-2 text-ink-soft">{r.projectCode ?? "—"}</td>
                            <td className="px-3 py-2 text-ink-soft">{labelOf(PHASE_LABEL, r.phase)}</td>
                            <IssuesCell row={r} />
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {invalid > 0 && (
                <p className="text-[12.5px] text-ink-soft">
                  Import zapisuje wszystkie wiersze naraz albo żaden. Popraw błędy w pliku i wybierz
                  go ponownie.
                </p>
              )}
            </section>
          )}
        </div>

        <div className="flex flex-wrap gap-3 border-t border-border px-6 py-4">
          {done ? (
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-accent-deep px-5 py-2.5 text-[14px] font-bold text-on-accent hover:opacity-90"
            >
              Zamknij
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={!file || !preview || invalid > 0 || total === 0 || pending !== null}
                onClick={() => file && send(file, projectId, true)}
                className="rounded-lg bg-accent-deep px-5 py-2.5 text-[14px] font-bold text-on-accent hover:opacity-90 disabled:opacity-50"
              >
                {pending === "commit"
                  ? "Importowanie…"
                  : preview && invalid === 0 && total > 0
                    ? `Importuj ${importSummary(preview.valid, checklist?.valid ?? 0)}`
                    : "Importuj"}
              </button>
              {file && (
                <button
                  type="button"
                  disabled={pending !== null}
                  // Plik zmieniony na dysku po wybraniu przegladarka odrzuca przy odczycie —
                  // poprawiony plik trzeba wskazac jeszcze raz.
                  onClick={() => inputRef.current?.click()}
                  className={secondaryButton}
                >
                  Wybierz plik ponownie
                </button>
              )}
              <button type="button" onClick={onClose} className={secondaryButton}>
                Anuluj
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
