"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pill } from "@/components/ui/Pill";
import { MoveArrow } from "@/components/ui/MoveArrow";
import { readError } from "@/components/crm/Dialog";
import {
  OPPORTUNITY_STAGES,
  OPPORTUNITY_STAGE_LABEL,
  OPPORTUNITY_STAGE_HINT,
  SERVICE_TYPE_LABEL,
  OPPORTUNITY_STAGE_COLOR,
  isTerminalStage,
  WIN_FACTOR_LABEL,
  LOSS_FACTOR_LABEL,
  LEAD_SOURCE_LABEL,
  type OpportunityStage,
  labelOf,
} from "@/lib/domain";
import { formatMoney, formatDate } from "@/lib/format";
import { NewOpportunityDialog } from "@/components/crm/NewOpportunityDialog";
import { ConvertDialog } from "@/components/crm/ConvertDialog";
import {
  CloseOpportunityDialog,
  type CreatedProject,
} from "@/components/crm/CloseOpportunityDialog";
import { CrmTaskDialog } from "@/components/crm/CrmTaskDialog";

/** Typ danych przeciaganej karty szansy — Firefox nie zacznie przeciagania bez `setData`. */
const DRAG_TYPE = "application/x-elevate-opportunity";

/** Etapy otwarte — po nich szansa chodzi swobodnie; do koncowych wchodzi przez rozstrzygniecie. */
const OPEN_STAGES = OPPORTUNITY_STAGES.filter((s) => !isTerminalStage(s));

export type OpportunityRow = {
  id: string;
  title: string;
  stage: string;
  status: string;
  serviceType: string | null;
  value: number | null;
  probability: number;
  expectedCloseDate: string | null;
  convertedProjectId: string | null;
  /** Projekt z tej szansy czeka na uzupelnienie (zalozony automatycznie przy Zakupie). */
  projectNeedsSetup: boolean;
  winFactors: string[];
  lossFactors: string[];
  decisionNote: string | null;
  clientId: string;
  clientName: string;
  ownerId: string | null;
  ownerName: string | null;
  /** Kanal pozyskania — zasila analize sprzedazy w module Cele i KPI */
  source: string | null;
  leadDate: string | null;
  notes: string | null;
  /** Opiekun klienta — drugi w kolejce na wykonawce zadania szansy. */
  clientOwnerId: string | null;
  openTasks: number;
  overdueTasks: number;
};

export function CrmPipeline({
  opportunities,
  clients,
  owners,
  currentUser,
  canConvert,
  canDelete,
  canAssignOwner,
  showMoney,
}: {
  opportunities: OpportunityRow[];
  clients: { id: string; name: string }[];
  owners: { id: string; fullName: string }[];
  currentUser: { id: string; isAdmin: boolean };
  canConvert: boolean;
  canDelete: boolean;
  canAssignOwner: boolean;
  showMoney: boolean;
}) {
  const router = useRouter();
  const [rows, setRows] = useState(opportunities);

  // Kolejka zmian etapu per szansa: szybkie klikniecia strzalek ida do serwera po kolei,
  // bo rownolegle odpowiedzi moglyby przyjsc w innej kolejnosci.
  const pending = useRef(new Map<string, Promise<void>>());
  // Etapy zmienione na tablicy, ktorych serwer jeszcze nie potwierdzil — odswiezenie
  // po pierwszym ruchu potrafi przyjsc juz po drugim i cofaloby karte o kolumne.
  const optimistic = useRef(new Map<string, OpportunityStage>());

  // Stan kliencki musi nadazac za odswiezeniem serwera — inaczej nowa szansa
  // nie pojawia sie na tablicy po zamknieciu okna. Niepotwierdzone ruchy zostaja na wierzchu.
  useEffect(() => {
    setRows(
      opportunities.map((o) => {
        const want = optimistic.current.get(o.id);
        if (want === undefined) return o;
        if (o.status !== "OPEN" || (o.stage === want && !pending.current.has(o.id))) {
          optimistic.current.delete(o.id);
          return o;
        }
        return { ...o, stage: want };
      }),
    );
  }, [opportunities]);
  const [newOpen, setNewOpen] = useState(false);
  const [converting, setConverting] = useState<OpportunityRow | null>(null);
  const [closing, setClosing] = useState<OpportunityRow | null>(null);
  /** Wynik wybrany przeciagnieciem na Zakup / Odmowe — okno otwiera sie z nim. */
  const [closingOutcome, setClosingOutcome] = useState<"WON" | "LOST" | undefined>(undefined);
  // Przeciaganie: ktora karta jest w drodze i nad ktora kolumna wisi — do podswietlenia celu.
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [overStage, setOverStage] = useState<OpportunityStage | null>(null);
  const [editing, setEditing] = useState<OpportunityRow | null>(null);
  const [addingTask, setAddingTask] = useState<OpportunityRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Projekt zalozony przy ostatnim Zakupie — komunikat z linkiem nad tablica. */
  const [createdProject, setCreatedProject] = useState<CreatedProject | null>(null);

  /** Usunięcie szansy — tylko Administrator, tak samo jak w API. */
  async function removeOpportunity(id: string) {
    setError(null);
    const res = await fetch(`/api/opportunities/${id}`, { method: "DELETE" });
    if (!res.ok) {
      setError(await readError(res, "Nie udało się usunąć szansy."));
      return;
    }
    setRows((prev) => prev.filter((o) => o.id !== id));
    router.refresh();
  }

  /** Okno rozstrzygniecia, opcjonalnie z wybranym wynikiem. */
  function openClosing(o: OpportunityRow, outcome?: "WON" | "LOST") {
    setClosingOutcome(outcome);
    setClosing(o);
  }

  /**
   * Przesuniecie szansy na inny etap (przeciagniecie, strzalka, lista etapow).
   * Etap koncowy nie zmienia sie od razu: otwiera okno rozstrzygniecia z wybranym
   * wynikiem, bo zakup i odmowa wymagaja czynnikow decyzji, a zakup zaklada projekt.
   * Etapy otwarte — optymistycznie, z cofnieciem tylko tej karty przy odmowie serwera.
   */
  function moveStage(id: string, stage: OpportunityStage) {
    const current = rows.find((o) => o.id === id);
    if (!current || current.status !== "OPEN" || current.stage === stage) return;
    if (isTerminalStage(stage)) {
      openClosing(current, stage === "ZAKUP" ? "WON" : "LOST");
      return;
    }

    const from = current.stage as OpportunityStage;
    optimistic.current.set(id, stage);
    setRows((prev) => prev.map((o) => (o.id === id ? { ...o, stage } : o)));
    setError(null);

    const revert = (message: string) => {
      optimistic.current.delete(id);
      setRows((prev) => prev.map((o) => (o.id === id ? { ...o, stage: from } : o)));
      setError(message);
    };
    const send = async () => {
      try {
        const res = await fetch(`/api/opportunities/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ stage }),
        });
        if (res.ok) return;
        revert(await readError(res, "Nie udało się przesunąć szansy."));
      } catch {
        revert("Brak połączenia z serwerem — szansa nie została przesunięta.");
      }
    };

    const job = (pending.current.get(id) ?? Promise.resolve()).then(send);
    pending.current.set(id, job);
    void job.then(() => {
      // Odswiezenie dopiero po ostatnim ruchu tej szansy.
      if (pending.current.get(id) !== job) return;
      pending.current.delete(id);
      router.refresh();
    });
  }

  function endDrag() {
    setDraggingId(null);
    setOverStage(null);
  }

  const open = rows.filter((o) => o.status === "OPEN");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-muted">
          Przeciągnij kartę do innego etapu albo użyj strzałek ‹ ›. Upuszczenie na Zakup albo
          Odmowę otwiera rozstrzygnięcie.
        </p>
        <button
          onClick={() => setNewOpen(true)}
          disabled={clients.length === 0}
          className="rounded-lg bg-accent-deep px-4 py-2 text-[13.5px] font-bold text-on-accent hover:opacity-90 disabled:opacity-40"
        >
          Nowa szansa
        </button>
      </div>

      {error && (
        <p className="rounded-lg border border-crit bg-crit-soft px-3 py-2 text-[13px] text-crit">
          {error}
        </p>
      )}

      {createdProject && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 border border-good bg-good-soft px-4 py-2.5 text-[13px]"
        >
          <span className="text-ink">
            Zakup zapisany. W Projektach czeka{" "}
            <span className="font-mono text-accent">{createdProject.code}</span> „{createdProject.name}”
            — do uzupełnienia.
          </span>
          <span className="flex items-center gap-3">
            <Link
              href={`/projects/${createdProject.id}`}
              className="font-bold text-accent hover:underline"
            >
              Uzupełnij projekt →
            </Link>
            <button
              onClick={() => setCreatedProject(null)}
              aria-label="Zamknij komunikat"
              className="text-muted hover:text-ink"
            >
              ✕
            </button>
          </span>
        </div>
      )}

      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {OPPORTUNITY_STAGES.map((stage) => {
          // Etapy koncowe zbieraja szanse zamkniete; pozostale — otwarte.
          const stageRows = isTerminalStage(stage)
            ? rows.filter((o) => o.stage === stage)
            : open.filter((o) => o.stage === stage);
          const stageValue = stageRows.reduce((sum, o) => sum + (o.value ?? 0), 0);

          return (
            <div
              key={stage}
              // Cala kolumna jest celem upuszczenia — siatka rozciaga ja do wysokosci najdluzszej.
              onDragOver={(e) => {
                // Tylko nasze karty, nie pliki ani zaznaczony tekst — po typie danych,
                // bo pierwszy dragover potrafi przyjsc, zanim React zapisze `draggingId`.
                if (!Array.from(e.dataTransfer.types).includes(DRAG_TYPE)) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                if (overStage !== stage) setOverStage(stage);
              }}
              onDragLeave={(e) => {
                // dragleave leci tez przy wejsciu na karte wewnatrz kolumny — te pomijamy.
                if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                setOverStage((s) => (s === stage ? null : s));
              }}
              onDrop={(e) => {
                e.preventDefault();
                const id = e.dataTransfer.getData(DRAG_TYPE) || draggingId;
                endDrag();
                if (id) moveStage(id, stage);
              }}
              data-stage={stage}
              className={`min-w-0 pb-2 transition-colors ${
                overStage === stage
                  ? "bg-accent-soft outline-2 outline-offset-2 outline-dashed outline-accent"
                  : ""
              }`}
            >
              <div
                style={{ borderTopColor: OPPORTUNITY_STAGE_COLOR[stage] }}
                className="mb-2 rounded-xl border-t-[3px] bg-surface px-3 py-2.5 shadow-card"
              >
                <p className="font-display text-[13.5px] font-bold text-ink">
                  {OPPORTUNITY_STAGE_LABEL[stage]}
                </p>
                <p className="mt-0.5 text-[11px] text-muted">{OPPORTUNITY_STAGE_HINT[stage]}</p>
                <p className="mt-1.5 flex items-center justify-between font-mono text-[11px]">
                  <span className="text-muted">{stageRows.length} szans</span>
                  {showMoney && stageValue > 0 && (
                    <span className="text-accent">{formatMoney(stageValue)}</span>
                  )}
                </p>
              </div>

              <div className="space-y-2">
                {stageRows.map((o) => {
                  const movable = o.status === "OPEN";
                  // Sasiednie etapy — cele strzalek. Za ostatnim otwartym jest Zakup:
                  // strzalka w prawo otwiera wtedy rozstrzygniecie z wybranym zakupem.
                  const index = OPEN_STAGES.indexOf(o.stage as OpportunityStage);
                  const prev = index > 0 ? OPEN_STAGES[index - 1] : null;
                  const next: OpportunityStage | null =
                    index < 0 ? null : (OPEN_STAGES[index + 1] ?? "ZAKUP");
                  return (
                  <div
                    key={o.id}
                    data-opportunity={o.id}
                    draggable={movable}
                    onDragStart={(e) => {
                      if (!movable) return;
                      e.dataTransfer.setData(DRAG_TYPE, o.id);
                      e.dataTransfer.effectAllowed = "move";
                      setDraggingId(o.id);
                    }}
                    onDragEnd={endDrag}
                    className={`rounded-xl border border-border bg-surface p-3 shadow-card ${
                      movable ? "cursor-grab active:cursor-grabbing" : ""
                    } ${draggingId === o.id ? "opacity-40" : ""}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Link
                        href={`/crm/clients/${o.clientId}`}
                        draggable={false}
                        className="font-mono text-[10px] text-accent hover:underline"
                      >
                        {o.clientName}
                      </Link>
                      <span className="flex shrink-0 gap-2">
                        <button
                          onClick={() => setEditing(o)}
                          title="Edytuj szansę"
                          className="text-[10px] text-muted hover:text-accent"
                        >
                          edytuj
                        </button>
                        {canDelete && (
                          <button
                            onClick={() => removeOpportunity(o.id)}
                            title="Usuń szansę"
                            className="text-[10px] text-muted hover:text-crit"
                          >
                            usuń
                          </button>
                        )}
                      </span>
                    </div>
                    <p className="mt-1 text-[13px] font-medium leading-snug text-ink">{o.title}</p>

                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {o.serviceType && (
                        <Pill tone="neutral">{labelOf(SERVICE_TYPE_LABEL, o.serviceType)}</Pill>
                      )}
                      {o.source ? (
                        // Nie Pill: kolumny pipeline'u sa waskie, a "Wydarzenie / webinar /
                        // konferencja" wychodzilo poza karte — tu etykieta sie skraca.
                        <span
                          title={`Kanał: ${labelOf(LEAD_SOURCE_LABEL, o.source)}`}
                          className="inline-block max-w-full truncate bg-accent-soft px-2.5 py-0.5 text-[10.5px] font-bold text-accent"
                        >
                          {labelOf(LEAD_SOURCE_LABEL, o.source)}
                        </span>
                      ) : (
                        <button
                          onClick={() => setEditing(o)}
                          title="Bez kanału pozyskania analiza kanałów w module Cele i KPI jest niepełna"
                          className="border border-dashed border-border px-2 py-0.5 text-[10px] text-muted hover:border-accent hover:text-accent"
                        >
                          + kanał
                        </button>
                      )}
                      <Pill tone={o.probability >= 60 ? "good" : "warn"}>{o.probability}%</Pill>
                    </div>

                    <div className="mt-2 flex items-center justify-between text-[11px]">
                      <span className="font-mono text-ink">
                        {showMoney ? (formatMoney(o.value) ?? "—") : "——"}
                      </span>
                      <span className="font-mono text-muted">
                        {formatDate(o.expectedCloseDate)}
                      </span>
                    </div>

                    {/* Zadania szansy — lista na karcie klienta, tu licznik i szybkie dodanie.
                        Zamknieta szansa bez zadan nie potrzebuje tej linii. */}
                    {(o.openTasks > 0 || !isTerminalStage(stage)) && (
                      <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
                        {o.openTasks > 0 ? (
                          <Link
                            href={`/crm/clients/${o.clientId}`}
                            draggable={false}
                            className={
                              o.overdueTasks > 0
                                ? "font-semibold text-crit hover:underline"
                                : "text-muted hover:text-accent"
                            }
                          >
                            {o.openTasks} {o.openTasks === 1 ? "zadanie" : "zadania"}
                            {o.overdueTasks > 0 ? ` · ${o.overdueTasks} po terminie` : ""}
                          </Link>
                        ) : (
                          <span className="text-muted">bez zadań</span>
                        )}
                        {!isTerminalStage(stage) && (
                          <button
                            onClick={() => setAddingTask(o)}
                            title="Dodaj zadanie, spotkanie albo call"
                            aria-label={`Dodaj zadanie, spotkanie albo call do szansy ${o.title}`}
                            className="shrink-0 border border-dashed border-border px-2 py-0.5 text-[10px] text-muted hover:border-accent hover:text-accent"
                          >
                            + dodaj
                          </button>
                        )}
                      </div>
                    )}

                    {movable && (
                      <div className="mt-2.5 flex items-center gap-1">
                        <MoveArrow
                          direction="left"
                          targetLabel={prev ? OPPORTUNITY_STAGE_LABEL[prev] : null}
                          onClick={() => prev && moveStage(o.id, prev)}
                        />
                        <select
                          value={o.stage}
                          onChange={(e) => moveStage(o.id, e.target.value as OpportunityStage)}
                          aria-label={`Zmień etap szansy ${o.title}`}
                          className="h-[26px] min-w-0 flex-1 rounded-lg border border-border bg-bg px-2 py-0 text-[11.5px] text-ink-soft outline-none focus:border-accent"
                        >
                          {/* Do etapow koncowych wchodzi sie wylacznie przez rozstrzygniecie
                              z czynnikami — dlatego nie ma ich na liscie. */}
                          {OPEN_STAGES.map((x) => (
                            <option key={x} value={x}>
                              {OPPORTUNITY_STAGE_LABEL[x]}
                            </option>
                          ))}
                        </select>
                        <MoveArrow
                          direction="right"
                          targetLabel={
                            next
                              ? `${OPPORTUNITY_STAGE_LABEL[next]}${isTerminalStage(next) ? " (rozstrzygnięcie)" : ""}`
                              : null
                          }
                          onClick={() => next && moveStage(o.id, next)}
                        />
                      </div>
                    )}

                    {isTerminalStage(stage) ? (
                      <>
                        {(o.winFactors.length > 0 || o.lossFactors.length > 0) && (
                          <div className="mt-2 flex flex-wrap gap-1">
                            {[...o.winFactors, ...o.lossFactors].map((f) => (
                              <span
                                key={f}
                                className={`px-2 py-0.5 text-[10px] font-semibold ${
                                  stage === "ZAKUP"
                                    ? "bg-good-soft text-good"
                                    : "bg-crit-soft text-crit"
                                }`}
                              >
                                {labelOf(
                                  stage === "ZAKUP"
                                    ? (WIN_FACTOR_LABEL as Record<string, string>)
                                    : (LOSS_FACTOR_LABEL as Record<string, string>),
                                  f,
                                )}
                              </span>
                            ))}
                          </div>
                        )}
                        {canConvert && stage === "ZAKUP" && !o.convertedProjectId && (
                          <button
                            onClick={() => setConverting(o)}
                            className="mt-2 w-full rounded-lg bg-accent-soft px-2 py-1.5 text-[11.5px] font-bold text-accent hover:opacity-80"
                          >
                            Konwertuj w projekt →
                          </button>
                        )}
                        {o.convertedProjectId && (
                          <Link
                            href={`/projects/${o.convertedProjectId}`}
                            className={`mt-2 block text-center font-mono text-[11px] hover:underline ${
                              o.projectNeedsSetup ? "font-bold text-warn" : "text-accent"
                            }`}
                          >
                            {o.projectNeedsSetup ? "→ projekt do uzupełnienia" : "→ projekt"}
                          </Link>
                        )}
                      </>
                    ) : (
                      <button
                        onClick={() => openClosing(o)}
                        className="mt-2 w-full rounded-lg bg-accent-deep px-2 py-1.5 text-[11.5px] font-bold text-on-accent hover:opacity-90"
                      >
                        Rozstrzygnij
                      </button>
                    )}
                  </div>
                  );
                })}

                {stageRows.length === 0 && (
                  <div className="rounded-xl border border-dashed border-border px-3 py-5 text-center text-[12px] text-muted">
                    {draggingId
                      ? isTerminalStage(stage)
                        ? "upuść — rozstrzygnięcie"
                        : "upuść tutaj"
                      : "pusto"}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {newOpen && (
        <NewOpportunityDialog
          clients={clients}
          owners={owners}
          showMoney={showMoney}
          canAssignOwner={canAssignOwner}
          onClose={() => setNewOpen(false)}
          onCreated={() => {
            setNewOpen(false);
            router.refresh();
          }}
        />
      )}

      {editing && (
        <NewOpportunityDialog
          clients={clients}
          owners={owners}
          showMoney={showMoney}
          canAssignOwner={canAssignOwner}
          initial={editing}
          onClose={() => setEditing(null)}
          onCreated={() => {
            setEditing(null);
            router.refresh();
          }}
        />
      )}

      {addingTask && (
        <CrmTaskDialog
          context={{
            clientId: addingTask.clientId,
            clientName: addingTask.clientName,
            clientOwnerId: addingTask.clientOwnerId,
            allowGeneral: canAssignOwner || addingTask.clientOwnerId === currentUser.id,
            opportunities: [
              { id: addingTask.id, title: addingTask.title, ownerId: addingTask.ownerId },
            ],
          }}
          defaultOpportunityId={addingTask.id}
          users={owners}
          currentUser={currentUser}
          onClose={() => setAddingTask(null)}
          onCreated={() => {
            setAddingTask(null);
            router.refresh();
          }}
        />
      )}

      {closing && (
        <CloseOpportunityDialog
          opportunity={closing}
          showMoney={showMoney}
          initialOutcome={closingOutcome}
          onClose={() => setClosing(null)}
          onClosed={(project) => {
            setClosing(null);
            setCreatedProject(project);
            router.refresh();
          }}
        />
      )}

      {converting && (
        <ConvertDialog
          opportunity={converting}
          owners={owners}
          onClose={() => setConverting(null)}
          onConverted={(projectId) => {
            setConverting(null);
            router.push(`/projects/${projectId}`);
          }}
        />
      )}
    </div>
  );
}
