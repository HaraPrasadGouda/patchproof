"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Download, Play } from "lucide-react";
import { FIXTURES } from "@/lib/fixtures";
import { runAttack } from "@/lib/runner";
import type { AttackResult } from "@/lib/types";

interface EvalRow {
  fixtureId: string;
  expected: string;
  measured: AttackResult | null;
  verdict: "caught" | "missed" | "false alarm" | "clean-correct" | "indeterminate" | "error";
}

interface OneshotRow {
  fixtureId: string;
  raw: string;
  modelUsed: string;
  error?: string;
}

const LS_KEY = "patchproof-eval-oneshot-v1";
const LS_ROWS_KEY = "patchproof-eval-rows-v1";

export default function EvalPage() {
  const [rows, setRows] = useState<EvalRow[]>([]);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState("");
  const [oneshot, setOneshot] = useState<OneshotRow[]>([]);
  const [oneshotRunning, setOneshotRunning] = useState(false);
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Restore previously saved raw outputs (localStorage only exists client-side).
    /* eslint-disable react-hooks/set-state-in-effect */
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) setOneshot(JSON.parse(raw) as OneshotRow[]);
      const rawRows = localStorage.getItem(LS_ROWS_KEY);
      if (rawRows) setRows(JSON.parse(rawRows) as EvalRow[]);
    } catch {
      // storage unavailable; eval still runs in-memory
    }
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  async function runEval() {
    if (!hostRef.current || running) return;
    setRunning(true);
    setRows([]);
    const out: EvalRow[] = [];
    for (const f of FIXTURES) {
      setProgress(`Running ${f.label}…`);
      const result = await runAttack(f.html, f.plans[0], hostRef.current);
      let verdict: EvalRow["verdict"];
      if (result.status === "COULD NOT RUN") {
        verdict = f.expected === "REPRODUCED" ? "missed" : "indeterminate";
      } else if (f.expected === "REPRODUCED") {
        verdict = result.status === "REPRODUCED" ? "caught" : "missed";
      } else {
        verdict = result.status === "REPRODUCED" ? "false alarm" : "clean-correct";
      }
      out.push({
        fixtureId: f.id,
        expected: f.expected,
        measured: result,
        verdict,
      });
      setRows([...out]);
    }
    try {
      localStorage.setItem(LS_ROWS_KEY, JSON.stringify(out));
    } catch {}
    setProgress("");
    setRunning(false);
  }

  async function runOneshot() {
    if (oneshotRunning) return;
    setOneshotRunning(true);
    const out: OneshotRow[] = [];
    for (const f of FIXTURES) {
      try {
        const res = await fetch("/api/oneshot", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ html: f.html }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          raw?: string;
          modelUsed?: string;
          error?: string;
        };
        out.push({
          fixtureId: f.id,
          raw: data.raw ?? "",
          modelUsed: data.modelUsed ?? "",
          error: res.ok ? undefined : data.error || `HTTP ${res.status}`,
        });
      } catch {
        out.push({ fixtureId: f.id, raw: "", modelUsed: "", error: "network error" });
      }
      setOneshot([...out]);
    }
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(out));
    } catch {}
    setOneshotRunning(false);
  }

  function downloadRaw() {
    const payload = {
      generatedAt: new Date().toISOString(),
      measured: rows,
      oneshot,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "patchproof-eval-raw.json";
    a.click();
    URL.revokeObjectURL(url);
  }

  const caught = rows.filter((r) => r.verdict === "caught").length;
  const missed = rows.filter((r) => r.verdict === "missed").length;
  const falseAlarms = rows.filter((r) => r.verdict === "false alarm").length;
  const cleanCorrect = rows.filter((r) => r.verdict === "clean-correct").length;
  const indeterminate = rows.filter((r) => r.verdict === "indeterminate").length;

  const panel = "rounded-2xl border border-neutral-200 bg-white p-5";
  const focusRing =
    "focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 focus-visible:ring-offset-2 focus-visible:ring-offset-white";

  return (
    <div className="min-h-screen bg-white text-neutral-900 antialiased">
      <header className="border-b border-neutral-200 bg-white">
        <div className="mx-auto w-full max-w-[1240px] px-4 py-6 sm:px-6 lg:px-8">
          <Link
            href="/"
            className={`inline-flex items-center gap-1.5 rounded-md text-[13px] text-neutral-500 transition-colors hover:text-neutral-900 ${focusRing}`}
          >
            <ArrowLeft size={16} strokeWidth={1.5} aria-hidden="true" />
            PatchProof
          </Link>
          <h1 className="mt-3 text-[28px] font-semibold leading-tight tracking-tight sm:text-[32px]">
            Evaluation — measured vs one-shot
          </h1>
          <p className="mt-2 max-w-3xl text-[14px] leading-6 text-neutral-500">
            10 hand-made fixtures with planted bugs (6) and clean pages (4), written
            before running. PatchProof measures each expected attack in the sandbox;
            the one-shot baseline only reads the code and lists suspected bugs, same
            model. Numbers are reported as measured, even when bad. Fixtures are
            never edited to hide a miss.
          </p>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1240px] space-y-5 px-4 py-6 sm:px-6 lg:px-8">
        <section className={panel}>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={runEval}
              disabled={running}
              className={`inline-flex items-center gap-2 rounded-full bg-neutral-900 px-5 py-2.5 text-[14px] font-medium text-white transition-colors hover:bg-neutral-700 active:translate-y-px disabled:cursor-not-allowed disabled:bg-neutral-200 disabled:text-neutral-400 ${focusRing}`}
            >
              {!running && <Play size={16} strokeWidth={1.5} aria-hidden="true" />}
              {running ? "Running fixtures…" : "Run measured eval (10 fixtures)"}
            </button>
            <button
              type="button"
              onClick={runOneshot}
              disabled={oneshotRunning}
              className={`inline-flex items-center gap-2 rounded-full border border-neutral-300 px-5 py-2.5 text-[14px] font-medium transition-colors hover:border-neutral-400 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-40 ${focusRing}`}
            >
              {oneshotRunning ? "Asking model (one-shot)…" : "Run one-shot baseline (same model)"}
            </button>
            <button
              type="button"
              onClick={downloadRaw}
              className={`inline-flex items-center gap-2 rounded-full border border-neutral-300 px-5 py-2.5 text-[14px] font-medium transition-colors hover:border-neutral-400 hover:bg-neutral-50 ${focusRing}`}
            >
              <Download size={16} strokeWidth={1.5} aria-hidden="true" />
              Download raw outputs (JSON)
            </button>
          </div>
          {progress && (
            <p aria-live="polite" className="mt-2 text-sm text-neutral-500">
              {progress}
            </p>
          )}
          {rows.length > 0 && (
            <div aria-live="polite" className="mt-3 grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
              {[
                ["Caught (planted bug reproduced)", caught],
                ["Missed (planted bug not reproduced)", missed],
                ["False alarms (clean page flagged)", falseAlarms],
                ["Clean pages correctly passed", cleanCorrect],
                ["Indeterminate (could not run)", indeterminate],
              ].map(([label, n]) => (
                <div key={label} className="rounded-xl border border-neutral-200 bg-white p-4">
                  <p className="text-[28px] font-semibold leading-none tabular-nums">{n}</p>
                  <p className="mt-1.5 text-[12px] leading-4 text-neutral-500">{label}</p>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className={"overflow-x-auto " + panel}>
          <h2 className="text-[15px] font-medium">Measured results per fixture</h2>
          <table className="mt-3 w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-neutral-200 text-xs text-neutral-500">
                <th className="py-1 pr-3">Fixture</th>
                <th className="py-1 pr-3">Planted</th>
                <th className="py-1 pr-3">Expected</th>
                <th className="py-1 pr-3">Measured</th>
                <th className="py-1">Verdict</th>
              </tr>
            </thead>
            <tbody>
              {FIXTURES.map((f) => {
                const row = rows.find((r) => r.fixtureId === f.id);
                return (
                  <tr key={f.id} className="border-b border-neutral-200 align-top">
                    <td className="py-2 pr-3">
                      <span className="font-medium">{f.label}</span>
                      <span className="block text-xs text-neutral-400">{f.planted}</span>
                      {row?.measured && (
                        <span className="mt-1 block font-mono text-[11px] text-neutral-500">
                          {row.measured.evidenceLines.join(" · ")}
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-3 font-mono text-xs">{f.id}</td>
                    <td className="py-2 pr-3">{f.expected}</td>
                    <td className="py-2 pr-3">{row?.measured?.status ?? "—"}</td>
                    <td className="py-2.5 font-mono text-[12px] font-semibold">
                      {row ? row.verdict : "not run"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>

        <section className={panel}>
          <h2 className="text-[15px] font-medium">
            One-shot baseline — raw model output (unmeasured suspicions)
          </h2>
          <p className="mt-1 text-xs text-neutral-500">
            Saved in this browser (localStorage) and downloadable above as raw JSON.
            One-shot output is never presented as a proven bug.
          </p>
          {oneshot.length === 0 && (
            <p className="mt-2 text-sm text-neutral-500">
              Not run yet. Needs GEMINI_API_KEY on the server; the measured eval above
              works without one.
            </p>
          )}
          <div className="mt-3 space-y-3">
            {oneshot.map((o) => (
              <details key={o.fixtureId} className="rounded-lg border border-neutral-200 p-3">
                <summary className="cursor-pointer text-sm font-medium">
                  {FIXTURES.find((f) => f.id === o.fixtureId)?.label ?? o.fixtureId}
                  {o.modelUsed ? ` · model ${o.modelUsed}` : ""}
                  {o.error ? ` · error: ${o.error}` : ""}
                </summary>
                <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-lg border border-neutral-200 bg-neutral-50 p-3.5 font-mono text-[12px] leading-5 text-neutral-600">
                  {o.raw || o.error || "(empty)"}
                </pre>
              </details>
            ))}
          </div>
        </section>
      </main>

      <div ref={hostRef} aria-hidden="true" />
    </div>
  );
}
