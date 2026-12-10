"use client";

import { useMemo, useRef, useState } from "react";
import { buildSandboxedDoc } from "@/lib/harness";
import { diffLines } from "@/lib/diff";
import { runAttack, runPlan } from "@/lib/runner";
import { MAX_INPUT_CHARS, SAMPLES } from "@/lib/samples";
import type { AttackPlan, AttackResult } from "@/lib/types";

const STATUS_STYLES: Record<AttackResult["status"], string> = {
  REPRODUCED: "bg-red-100 text-red-900 border-red-300",
  "NOT REPRODUCED": "bg-green-100 text-green-900 border-green-300",
  "COULD NOT RUN": "bg-amber-100 text-amber-900 border-amber-300",
};

export default function Home() {
  const [html, setHtml] = useState(SAMPLES[0].html);
  const [activeSampleId, setActiveSampleId] = useState<string | null>(SAMPLES[0].id);
  const [results, setResults] = useState<AttackResult[]>([]);
  const [running, setRunning] = useState(false);
  const [planInfo, setPlanInfo] = useState<string>(
    "Hand-written attack plan · no AI (cached AI plan not generated yet)"
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastPlan, setLastPlan] = useState<AttackPlan[]>([]);
  const [patchedHtml, setPatchedHtml] = useState<string | null>(null);
  const [patchModel, setPatchModel] = useState<string | null>(null);
  const [patching, setPatching] = useState(false);
  const [patchError, setPatchError] = useState<string | null>(null);
  const [retestResults, setRetestResults] = useState<AttackResult[]>([]);
  const [happyPath, setHappyPath] = useState<
    | { kind: "skipped" }
    | { kind: "ran"; result: AttackResult }
    | null
  >(null);
  const sandboxHostRef = useRef<HTMLDivElement>(null);

  const activeSample = SAMPLES.find((s) => s.id === activeSampleId) ?? null;
  const sampleUnchanged = !!activeSample && html === activeSample.html;
  const previewDoc = useMemo(
    () => (html.trim() ? buildSandboxedDoc(html, "preview") : ""),
    [html]
  );

  function loadSample(id: string) {
    const s = SAMPLES.find((x) => x.id === id);
    if (!s) return;
    setHtml(s.html);
    setActiveSampleId(id);
    setResults([]);
    setErrorMsg(null);
    setPlanInfo(
      s.cachedPlan && s.cachedPlan.length > 0
        ? `Cached AI response · model ${s.cachedModel ?? "unknown"}`
        : "Hand-written attack plan · no AI (cached AI plan not generated yet)"
    );
  }

  async function onAttack() {
    if (!sandboxHostRef.current || running) return;
    if (!html.trim()) {
      setErrorMsg("Paste some HTML first, or pick a sample.");
      return;
    }
    setRunning(true);
    setResults([]);
    setErrorMsg(null);
    setPatchedHtml(null);
    setPatchModel(null);
    setRetestResults([]);
    setHappyPath(null);
    setPatchError(null);
    try {
      let plan = activeSample?.cachedPlan;
      let label = "";
      if (activeSample && sampleUnchanged && plan && plan.length > 0) {
        label = `Cached AI response · model ${activeSample.cachedModel ?? "unknown"}`;
      } else if (activeSample && sampleUnchanged) {
        plan = activeSample.handPlan;
        label = "Hand-written attack plan · no AI (cached AI plan not generated yet)";
      } else {
        const res = await fetch("/api/plan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ html }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          plan?: AttackPlan[];
          modelUsed?: string;
          error?: string;
        };
        if (!res.ok) {
          setErrorMsg(
            data.error || "AI planning failed. Try again, or pick a sample."
          );
          return;
        }
        plan = data.plan ?? [];
        label = `AI plan · model ${data.modelUsed ?? "unknown"}`;
        if (!plan || plan.length === 0) {
          setPlanInfo(label);
          setErrorMsg(
            "The planner proposed no attacks for this UI. A plan is only a hypothesis — try a sample instead."
          );
          return;
        }
      }
      setPlanInfo(label);
      setLastPlan(plan);
      await runPlan(html, plan, sandboxHostRef.current, (r) => {
        setResults((prev) => [...prev, r]);
      });
    } catch {
      setErrorMsg("Network error while planning. Try again, or use a sample.");
    } finally {
      setRunning(false);
    }
  }

  const reproduced = results.filter((r) => r.status === "REPRODUCED");

  async function onFix() {
    if (!sandboxHostRef.current || patching || running) return;
    setPatching(true);
    setPatchError(null);
    setRetestResults([]);
    setHappyPath(null);
    setPatchedHtml(null);
    try {
      const res = await fetch("/api/patch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ html, results }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        patchedHtml?: string;
        modelUsed?: string;
        error?: string;
      };
      if (!res.ok || !data.patchedHtml) {
        setPatchError(data.error || "The AI patch failed. Try again.");
        return;
      }
      const patched = data.patchedHtml;
      setPatchedHtml(patched);
      setPatchModel(data.modelUsed ?? "unknown");

      // Retest: identical attack plan on the patched version.
      const retest: AttackResult[] = [];
      await runPlan(patched, lastPlan, sandboxHostRef.current, (r) => {
        retest.push(r);
        setRetestResults([...retest]);
      });

      // Happy-path check: valid values must still submit exactly once.
      const submitAttack = lastPlan.find(
        (a) => a.submit_selector && (a.valid_values?.length ?? 0) > 0
      );
      if (!submitAttack) {
        setHappyPath({ kind: "skipped" });
      } else {
        const happy = await runAttack(
          patched,
          {
            ...submitAttack,
            type: "happy_path",
          } as unknown as AttackPlan,
          sandboxHostRef.current
        );
        setHappyPath({ kind: "ran", result: happy });
      }
    } catch {
      setPatchError("Network error while patching. Try again.");
    } finally {
      setPatching(false);
    }
  }

  const patchedDoc = useMemo(
    () => (patchedHtml ? buildSandboxedDoc(patchedHtml, "patched-preview") : ""),
    [patchedHtml]
  );
  const diff = useMemo(
    () => (patchedHtml ? diffLines(html, patchedHtml) : []),
    [html, patchedHtml]
  );

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900">
      <header className="border-b border-zinc-200 bg-white px-4 py-4 sm:px-6">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h1 className="text-2xl font-bold tracking-tight">PatchProof</h1>
          <p className="text-sm text-zinc-600">AI guesses, the browser proves.</p>
        </div>
        <p className="mt-1 max-w-3xl text-sm text-zinc-600">
          Paste a small UI, let the planner propose nasty attacks, and watch a sandboxed
          browser run them. Only measured results count as bugs.
        </p>
      </header>

      <main className="grid gap-4 p-4 lg:grid-cols-[320px_minmax(0,1fr)_360px] sm:p-6">
        {/* Left: input + samples */}
        <section aria-labelledby="input-heading" className="space-y-4">
          <div className="rounded-xl border border-zinc-200 bg-white p-4">
            <h2 id="input-heading" className="text-sm font-semibold">
              Try a sample
            </h2>
            <div className="mt-2 flex flex-col gap-2">
              {SAMPLES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => loadSample(s.id)}
                  aria-pressed={activeSampleId === s.id}
                  className={`rounded-lg border px-3 py-2 text-left text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                    activeSampleId === s.id
                      ? "border-blue-600 bg-blue-50"
                      : "border-zinc-300 bg-white hover:bg-zinc-50"
                  }`}
                >
                  <span className="font-medium">{s.label}</span>
                  <span className="mt-0.5 block text-xs text-zinc-600">{s.blurb}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 bg-white p-4">
            <label htmlFor="html-input" className="text-sm font-semibold">
              Your UI code (HTML with inline CSS/JS)
            </label>
            <p className="mt-1 text-xs text-zinc-600">
              Paste only code you own or have permission to test. No secrets or personal
              data. Code is sent to Google&apos;s Gemini API.
            </p>
            <textarea
              id="html-input"
              value={html}
              maxLength={MAX_INPUT_CHARS}
              onChange={(e) => setHtml(e.target.value)}
              spellCheck={false}
              rows={14}
              className="mt-2 w-full rounded-lg border border-zinc-300 p-2 font-mono text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            />
            <p className="mt-1 text-right text-xs text-zinc-500">
              {html.length} / {MAX_INPUT_CHARS} characters
            </p>
            <button
              type="button"
              onClick={onAttack}
              disabled={running || !html.trim()}
              className="mt-2 w-full rounded-lg bg-zinc-900 px-4 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              {running ? "Attacking…" : "Attack"}
            </button>
            {activeSample && !sampleUnchanged && (
              <p className="mt-2 text-xs text-zinc-600">
                You edited the sample — Attack will ask the AI to plan attacks for
                your version. Re-select the sample to run its saved plan instantly.
              </p>
            )}
            <p className="mt-2 text-xs text-zinc-500">Plan source: {planInfo}</p>
            {errorMsg && (
              <p role="alert" className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                {errorMsg}
              </p>
            )}
          </div>
        </section>

        {/* Middle: live preview */}
        <section aria-labelledby="preview-heading" className="min-w-0">
          <div className="rounded-xl border border-zinc-200 bg-white p-4">
            <h2 id="preview-heading" className="text-sm font-semibold">
              Live preview (sandboxed)
            </h2>
            <p className="mt-1 text-xs text-zinc-600">
              Runs in a sandboxed iframe with stubbed network. Nothing can reach this page.
            </p>
            {previewDoc ? (
              <iframe
                key={activeSampleId ?? "custom"}
                title="Live preview of the pasted UI"
                sandbox="allow-scripts allow-forms"
                srcDoc={previewDoc}
                className="mt-3 h-[560px] w-full rounded-lg border border-zinc-200 bg-white"
              />
            ) : (
              <p className="mt-3 text-sm text-zinc-600">Paste some HTML to see a preview.</p>
            )}
          </div>
        </section>

        {/* Right: results */}
        <section aria-labelledby="results-heading">
          <div className="rounded-xl border border-zinc-200 bg-white p-4">
            <h2 id="results-heading" className="text-sm font-semibold">
              Measured results
            </h2>
            <div aria-live="polite" className="mt-3 space-y-3">
              {results.length === 0 && (
                <p className="text-sm text-zinc-600">
                  {running
                    ? "Running attacks in the sandbox…"
                    : "Pick a sample, then click Attack. A reproduced bug should appear here with measured evidence."}
                </p>
              )}
              {results.map((r, i) => (
                <article
                  key={i}
                  className="rounded-lg border border-zinc-300 p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold">{r.type}</h3>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-xs font-bold ${STATUS_STYLES[r.status]}`}
                    >
                      {r.status}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-zinc-600">
                    Target: <code className="font-mono">{r.selector}</code>
                  </p>
                  {r.reason && <p className="mt-1 text-sm">{r.reason}</p>}
                  {r.type === "invalid_input" && (
                    <p className="mt-1 text-xs text-zinc-600">
                      Note: whether this value should be rejected is the AI&apos;s
                      judgement (reason above) — PatchProof only proves whether it was
                      submitted.
                    </p>
                  )}
                  <ul className="mt-2 space-y-1 font-mono text-xs text-zinc-800">
                    {r.evidenceLines.map((line, j) => (
                      <li key={j} className="break-words">
                        {line}
                      </li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
          </div>

          {/* Patch + retest */}
          <div className="mt-4 rounded-xl border border-zinc-200 bg-white p-4">
            <h2 className="text-sm font-semibold">Patch &amp; retest</h2>
            <button
              type="button"
              onClick={onFix}
              disabled={patching || running || reproduced.length === 0}
              className="mt-2 w-full rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              {patching ? "Patching & retesting…" : "Fix it"}
            </button>
            {reproduced.length === 0 && !patching && (
              <p className="mt-2 text-xs text-zinc-600">
                “Fix it” needs at least one REPRODUCED result. The AI receives your code
                plus the measured evidence — nothing else.
              </p>
            )}
            {patchedHtml && (
              <p className="mt-2 text-xs text-zinc-600">
                AI-generated fix · model {patchModel}. Generated patches can be wrong —
                that is why the same attacks are re-run below.
              </p>
            )}
            {patchError && (
              <p role="alert" className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                {patchError}
              </p>
            )}
            <div aria-live="polite" className="mt-3 space-y-3">
              {retestResults.map((r, i) => {
                const orig = results[i];
                const verdict =
                  orig?.status === "REPRODUCED" && r.status === "NOT REPRODUCED"
                    ? "FIXED"
                    : orig?.status === "REPRODUCED" && r.status === "REPRODUCED"
                      ? "STILL BROKEN"
                      : r.status;
                return (
                  <article key={i} className="rounded-lg border border-zinc-300 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold">Retest: {r.type}</h3>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-xs font-bold ${
                          verdict === "FIXED"
                            ? STATUS_STYLES["NOT REPRODUCED"]
                            : verdict === "STILL BROKEN"
                              ? STATUS_STYLES["REPRODUCED"]
                              : STATUS_STYLES[r.status]
                        }`}
                      >
                        {verdict}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-zinc-600">
                      Measured on patched code: {r.status}
                    </p>
                    <ul className="mt-2 space-y-1 font-mono text-xs text-zinc-800">
                      {r.evidenceLines.map((line, j) => (
                        <li key={j} className="break-words">
                          {line}
                        </li>
                      ))}
                    </ul>
                  </article>
                );
              })}
              {happyPath?.kind === "skipped" && (
                <p className="rounded-lg border border-zinc-300 p-3 text-sm">
                  Happy-path check skipped: this page/plan has nothing to submit.
                </p>
              )}
              {happyPath?.kind === "ran" && (
                <article className="rounded-lg border border-zinc-300 p-3">
                  <h3 className="text-sm font-semibold">Happy-path check (patched code)</h3>
                  {(happyPath.result.evidence as { count?: number }).count === 1 ? (
                    <p className="mt-1 text-sm text-green-800">
                      OK — valid values still produce exactly 1 submission.
                    </p>
                  ) : (
                    <p className="mt-1 text-sm font-semibold text-red-800">
                      Fix broke normal use — valid values produced{" "}
                      {String(
                        (happyPath.result.evidence as { count?: unknown }).count ?? "?"
                      )}{" "}
                      submission(s), expected exactly 1.
                    </p>
                  )}
                  <ul className="mt-2 space-y-1 font-mono text-xs text-zinc-800">
                    {happyPath.result.evidenceLines.map((line, j) => (
                      <li key={j} className="break-words">
                        {line}
                      </li>
                    ))}
                  </ul>
                </article>
              )}
            </div>
          </div>
        </section>
      </main>

      {/* Broken vs patched + diff */}
      {patchedHtml && (
        <section aria-labelledby="patch-heading" className="px-4 pb-6 sm:px-6">
          <div className="rounded-xl border border-zinc-200 bg-white p-4">
            <h2 id="patch-heading" className="text-sm font-semibold">
              Broken vs patched
            </h2>
            <div className="mt-3 grid gap-4 md:grid-cols-2">
              <div>
                <h3 className="text-xs font-semibold text-zinc-700">Broken (original)</h3>
                <iframe
                  title="Broken original UI"
                  sandbox="allow-scripts allow-forms"
                  srcDoc={previewDoc}
                  className="mt-1 h-[360px] w-full rounded-lg border border-zinc-200 bg-white"
                />
              </div>
              <div>
                <h3 className="text-xs font-semibold text-zinc-700">
                  Patched (AI-generated, model {patchModel})
                </h3>
                <iframe
                  title="Patched UI"
                  sandbox="allow-scripts allow-forms"
                  srcDoc={patchedDoc}
                  className="mt-1 h-[360px] w-full rounded-lg border border-zinc-200 bg-white"
                />
              </div>
            </div>
            <h3 className="mt-4 text-xs font-semibold text-zinc-700">Code diff (− removed, + added)</h3>
            <pre className="mt-1 max-h-96 overflow-auto rounded-lg bg-zinc-950 p-3 font-mono text-xs text-zinc-100">
              {diff.map((l, i) => (
                <div
                  key={i}
                  className={
                    l.kind === "add"
                      ? "text-green-300"
                      : l.kind === "del"
                        ? "text-red-300"
                        : "text-zinc-400"
                  }
                >
                  {(l.kind === "add" ? "+ " : l.kind === "del" ? "- " : "  ") + l.text || " "}
                </div>
              ))}
            </pre>
          </div>
        </section>
      )}

      <footer className="px-4 pb-6 text-xs text-zinc-500 sm:px-6">
        AI plans attacks, the sandbox measures them — nothing is called a bug without
        measured evidence. Statuses are shown as text, not colour alone.
      </footer>

      {/* Attack iframes are appended here (off-screen, never display:none) */}
      <div ref={sandboxHostRef} aria-hidden="true" />
    </div>
  );
}
