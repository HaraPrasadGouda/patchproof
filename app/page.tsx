"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, Zap } from "lucide-react";
import { buildSandboxedDoc } from "@/lib/harness";
import { diffLines } from "@/lib/diff";
import { runAttack, runPlan } from "@/lib/runner";
import { MAX_INPUT_CHARS, SAMPLES } from "@/lib/samples";
import type { AttackPlan, AttackResult } from "@/lib/types";

const STATUS_DOT: Record<AttackResult["status"], string> = {
  REPRODUCED: "bg-[#dc2626]",
  "NOT REPRODUCED": "bg-[#16a34a]",
  "COULD NOT RUN": "bg-[#d97706]",
};

function StatusLabel({ text, dotClass }: { text: string; dotClass: string }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] font-medium text-neutral-900">
      <span aria-hidden="true" className={`h-2 w-2 rounded-full ${dotClass}`} />
      {text}
    </span>
  );
}

function Evidence({ lines }: { lines: string[] }) {
  return (
    <div className="mt-3 rounded-lg bg-neutral-50 px-3.5 py-3 ring-1 ring-neutral-200/70">
      <ul className="space-y-0.5 font-mono text-[12px] leading-6 text-neutral-600">
        {lines.map((line, j) => (
          <li key={j} className="break-words">
            {line}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function Home() {
  const [html, setHtml] = useState(SAMPLES[0].html);
  const [activeSampleId, setActiveSampleId] = useState<string | null>(SAMPLES[0].id);
  const [results, setResults] = useState<AttackResult[]>([]);
  const [running, setRunning] = useState(false);
  const [planInfo, setPlanInfo] = useState<string>(() =>
    SAMPLES[0].cachedPlan && SAMPLES[0].cachedPlan.length > 0
      ? `Cached AI response · model ${SAMPLES[0].cachedModel ?? "unknown"}`
      : "Hand-written attack plan · no AI (cached AI plan not generated yet)"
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

  const panel = "rounded-2xl border border-neutral-200 bg-white p-5";
  const panelTitle = "text-[14px] font-medium text-neutral-900";
  const helper = "text-[13px] leading-5 text-neutral-500";
  const focusRing =
    "focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 focus-visible:ring-offset-2 focus-visible:ring-offset-white";

  return (
    <div className="min-h-screen bg-white text-neutral-900 antialiased">
      <header className="border-b border-neutral-200">
        <div className="mx-auto flex h-14 w-full max-w-[1400px] items-center px-5 sm:px-8">
          <Link href="/" className={`rounded-md text-[15px] font-semibold tracking-tight ${focusRing}`}>
            PatchProof
          </Link>
          <nav className="ml-auto flex items-center gap-5" aria-label="Page">
            <Link
              href="/eval"
              className={`rounded-md text-[13px] text-neutral-500 transition-colors hover:text-neutral-900 ${focusRing}`}
            >
              Evaluation
            </Link>
            <a
              href="https://github.com/HaraPrasadGouda/patchproof"
              target="_blank"
              rel="noreferrer"
              className={`inline-flex items-center gap-1 rounded-md text-[13px] text-neutral-500 transition-colors hover:text-neutral-900 ${focusRing}`}
            >
              GitHub
              <ArrowUpRight size={14} strokeWidth={1.5} aria-hidden="true" />
            </a>
          </nav>
        </div>
      </header>

      <div className="mx-auto w-full max-w-[1400px] px-5 sm:px-8">
        <section className="py-8">
          <h1 className="text-[32px] font-semibold leading-[1.15] tracking-tight sm:text-[40px]">
            AI guesses, the browser proves
          </h1>
          <p className="mt-3 max-w-xl text-[15px] leading-6 text-neutral-500">
            Paste a small UI. AI proposes hostile attacks, a sandboxed browser
            runs them, and only measured results count as bugs.
          </p>
        </section>

        <main className="grid items-start gap-6 pb-10 lg:grid-cols-[340px_minmax(0,1fr)]">
          {/* Left rail: samples + code */}
          <section aria-labelledby="input-heading" className="space-y-5 lg:sticky lg:top-6">
            <div className={panel}>
              <h2 id="input-heading" className={panelTitle}>
                Try a sample
              </h2>
              <div className="mt-3.5 flex flex-col gap-2">
                {SAMPLES.map((s) => {
                  const selected = activeSampleId === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => loadSample(s.id)}
                      aria-pressed={selected}
                      className={`rounded-xl border px-3.5 py-3 text-left transition-colors ${focusRing} ${
                        selected
                          ? "border-neutral-900 bg-neutral-50"
                          : "border-neutral-200 hover:border-neutral-300"
                      }`}
                    >
                      <span className="block text-[13px] font-medium leading-5">
                        {s.label}
                      </span>
                      <span className="mt-0.5 block text-[12px] leading-4 text-neutral-500">
                        {s.blurb}
                      </span>
                      <span className="mt-1.5 block font-mono text-[11px] text-neutral-400">
                        {s.handPlan[0]?.type}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className={panel}>
              <label htmlFor="html-input" className={panelTitle}>
                Your UI code
              </label>
              <p className="mt-1 text-[12px] leading-5 text-neutral-400">
                HTML with inline CSS/JS. Paste only code you own or have permission
                to test. No secrets or personal data. Code is sent to Google&apos;s
                Gemini API.
              </p>
              <textarea
                id="html-input"
                value={html}
                maxLength={MAX_INPUT_CHARS}
                onChange={(e) => setHtml(e.target.value)}
                spellCheck={false}
                rows={16}
                className="mt-3 w-full resize-y rounded-xl border border-neutral-200 bg-neutral-50 p-3.5 font-mono text-[12px] leading-5 text-neutral-800 placeholder:text-neutral-400 focus:border-neutral-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900"
              />
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <p className="font-mono text-[11px] tabular-nums text-neutral-400">
                  {html.length.toLocaleString()} / {MAX_INPUT_CHARS.toLocaleString()}
                </p>
                <p className="text-right text-[11px] text-neutral-400">{planInfo}</p>
              </div>
              <button
                type="button"
                onClick={onAttack}
                disabled={running || !html.trim()}
                className={`mt-4 inline-flex w-full items-center justify-center gap-2 rounded-full bg-neutral-900 px-5 py-3 text-[14px] font-medium text-white transition-colors hover:bg-neutral-700 active:translate-y-px disabled:cursor-not-allowed disabled:bg-neutral-200 disabled:text-neutral-400 ${focusRing}`}
              >
                {running ? (
                  <>
                    <span
                      aria-hidden="true"
                      className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white"
                    />
                    Attacking…
                  </>
                ) : (
                  <>
                    <Zap size={16} strokeWidth={1.5} aria-hidden="true" />
                    Attack
                  </>
                )}
              </button>
              {activeSample && !sampleUnchanged && (
                <p className={`${helper} mt-3`}>
                  You edited the sample — Attack will ask the AI to plan attacks for
                  your version. Re-select the sample to run its saved plan instantly.
                </p>
              )}
              {errorMsg && (
                <p
                  role="alert"
                  className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12px] leading-5 text-amber-900"
                >
                  {errorMsg}
                </p>
              )}
            </div>
          </section>

          {/* Main column: preview, results, patch */}
          <div className="min-w-0 space-y-5">
            <section aria-labelledby="preview-heading">
              <div className={panel}>
                <div className="flex items-baseline justify-between gap-3">
                  <h2 id="preview-heading" className={panelTitle}>
                    Live preview
                  </h2>
                  <span className="font-mono text-[11px] text-neutral-400">
                    sandboxed · network stubbed
                  </span>
                </div>
                {previewDoc ? (
                  <iframe
                    key={activeSampleId ?? "custom"}
                    title="Live preview of the pasted UI"
                    sandbox="allow-scripts allow-forms"
                    srcDoc={previewDoc}
                    className="mt-4 block h-[440px] w-full rounded-xl border border-neutral-200 bg-white"
                  />
                ) : (
                  <p className="mt-4 text-[14px] text-neutral-500">
                    Paste some HTML to see a preview.
                  </p>
                )}
              </div>
            </section>

            <section aria-labelledby="results-heading">
              <div className={panel}>
                <h2 id="results-heading" className={panelTitle}>
                  Measured results
                </h2>
                <div aria-live="polite" className="mt-4 space-y-3">
                  {results.length === 0 &&
                    (running ? (
                      <p className="flex items-center gap-2.5 text-[13px] text-neutral-500">
                        <span
                          aria-hidden="true"
                          className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-neutral-200 border-t-neutral-900"
                        />
                        Running attacks in the sandbox…
                      </p>
                    ) : (
                      <p className="text-[13px] leading-5 text-neutral-400">
                        Pick a sample, then click Attack. Measured evidence will
                        appear here.
                      </p>
                    ))}
                  {results.map((r, i) => (
                    <article key={i} className="rounded-xl border border-neutral-200 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="font-mono text-[13px] font-medium">{r.type}</h3>
                        <StatusLabel text={r.status} dotClass={STATUS_DOT[r.status]} />
                      </div>
                      <p className="mt-1 font-mono text-[11px] text-neutral-400">
                        target {r.selector}
                      </p>
                      {r.reason && (
                        <p className="mt-1.5 text-[13px] leading-5 text-neutral-700">{r.reason}</p>
                      )}
                      {r.type === "invalid_input" && (
                        <p className="mt-1.5 text-[12px] leading-5 text-neutral-500">
                          Whether this value should be rejected is the AI&apos;s
                          judgement (reason above) — only submission is measured here.
                        </p>
                      )}
                      <Evidence lines={r.evidenceLines} />
                    </article>
                  ))}
                </div>
              </div>
            </section>

            <section aria-labelledby="patch-heading">
              <div className={panel}>
                <h2 id="patch-heading" className={panelTitle}>
                  Patch &amp; retest
                </h2>
                <button
                  type="button"
                  onClick={onFix}
                  disabled={patching || running || reproduced.length === 0}
                  className={`mt-3.5 inline-flex items-center justify-center gap-2 rounded-full border border-neutral-900 px-6 py-3 text-[14px] font-medium text-neutral-900 transition-colors hover:bg-neutral-900 hover:text-white active:translate-y-px disabled:cursor-not-allowed disabled:border-neutral-200 disabled:text-neutral-300 disabled:hover:bg-transparent ${focusRing}`}
                >
                  {patching ? "Patching & retesting…" : "Fix it"}
                  {!patching && <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />}
                </button>
                {reproduced.length === 0 && !patching && (
                  <p className={`${helper} mt-3`}>
                    Needs at least one reproduced result. The AI receives your code
                    plus the measured evidence — nothing else.
                  </p>
                )}
                {patchedHtml && (
                  <p className={`${helper} mt-3`}>
                    AI-generated fix · model {patchModel}. Generated patches can be
                    wrong — that is why the same attacks are re-run below.
                  </p>
                )}
                {patchError && (
                  <p
                    role="alert"
                    className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12px] leading-5 text-amber-900"
                  >
                    {patchError}
                  </p>
                )}
                <div aria-live="polite" className="mt-4 space-y-3">
                  {retestResults.map((r, i) => {
                    const orig = results[i];
                    const verdict =
                      orig?.status === "REPRODUCED" && r.status === "NOT REPRODUCED"
                        ? "FIXED"
                        : orig?.status === "REPRODUCED" && r.status === "REPRODUCED"
                          ? "STILL BROKEN"
                          : r.status;
                    return (
                      <article key={i} className="rounded-xl border border-neutral-200 p-4">
                        <div className="flex items-start justify-between gap-3">
                          <h3 className="font-mono text-[13px] font-medium">
                            retest · {r.type}
                          </h3>
                          <StatusLabel
                            text={verdict}
                            dotClass={
                              verdict === "FIXED"
                                ? STATUS_DOT["NOT REPRODUCED"]
                                : verdict === "STILL BROKEN"
                                  ? STATUS_DOT["REPRODUCED"]
                                  : STATUS_DOT[r.status]
                            }
                          />
                        </div>
                        <p className="mt-1 text-[12px] text-neutral-400">
                          Measured on patched code: {r.status}
                        </p>
                        <Evidence lines={r.evidenceLines} />
                      </article>
                    );
                  })}
                  {happyPath?.kind === "skipped" && (
                    <p className="rounded-xl border border-neutral-200 p-4 text-[13px] leading-5 text-neutral-500">
                      Happy-path check skipped: this page and plan have nothing to
                      submit.
                    </p>
                  )}
                  {happyPath?.kind === "ran" && (
                    <article className="rounded-xl border border-neutral-200 p-4">
                      <h3 className="text-[13px] font-medium">Happy-path check (patched code)</h3>
                      {(happyPath.result.evidence as { count?: number }).count === 1 ? (
                        <p className="mt-1.5 text-[13px] font-medium text-green-700">
                          OK — valid values still produce exactly 1 submission
                        </p>
                      ) : (
                        <p className="mt-1.5 text-[13px] font-semibold text-red-600">
                          Fix broke normal use — valid values produced{" "}
                          {String(
                            (happyPath.result.evidence as { count?: unknown }).count ?? "?"
                          )}{" "}
                          submission(s), expected exactly 1
                        </p>
                      )}
                      <Evidence lines={happyPath.result.evidenceLines} />
                    </article>
                  )}
                </div>
              </div>
            </section>
          </div>
        </main>

        {/* Broken vs patched + diff */}
        {patchedHtml && (
          <section aria-labelledby="compare-heading" className="pb-10">
            <div className={panel}>
              <h2 id="compare-heading" className={panelTitle}>
                Broken vs patched
              </h2>
              <div className="mt-4 grid gap-5 md:grid-cols-2">
                <div>
                  <h3 className="flex items-center gap-2 text-[12px] font-medium text-neutral-500">
                    <span aria-hidden="true" className="h-2 w-2 rounded-full bg-red-500" />
                    Broken (original)
                  </h3>
                  <iframe
                    title="Broken original UI"
                    sandbox="allow-scripts allow-forms"
                    srcDoc={previewDoc}
                    className="mt-2 h-[480px] w-full rounded-xl border border-neutral-200 bg-white"
                  />
                </div>
                <div>
                  <h3 className="flex items-center gap-2 text-[12px] font-medium text-neutral-500">
                    <span aria-hidden="true" className="h-2 w-2 rounded-full bg-green-500" />
                    Patched (AI-generated, model {patchModel})
                  </h3>
                  <iframe
                    title="Patched UI"
                    sandbox="allow-scripts allow-forms"
                    srcDoc={patchedDoc}
                    className="mt-2 h-[480px] w-full rounded-xl border border-neutral-200 bg-white"
                  />
                </div>
              </div>
              <h3 className="mt-5 text-[12px] font-medium text-neutral-500">
                Code diff (− removed, + added)
              </h3>
              <pre className="mt-2 overflow-auto rounded-xl border border-neutral-200 bg-neutral-50 p-4 font-mono text-[12px] leading-6 text-neutral-600">
                {diff.map((l, i) => (
                  <div
                    key={i}
                    className={
                      l.kind === "add"
                        ? "text-green-700"
                        : l.kind === "del"
                          ? "text-red-600"
                          : "text-neutral-500"
                    }
                  >
                    {(l.kind === "add" ? "+ " : l.kind === "del" ? "- " : "  ") + l.text || " "}
                  </div>
                ))}
              </pre>
            </div>
          </section>
        )}

        <footer className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-neutral-200 py-6 text-[12px] text-neutral-400">
          <span>AI plans attacks, the sandbox measures them</span>
          <span aria-hidden="true">·</span>
          <span>Statuses are text, not colour alone</span>
          <span aria-hidden="true">·</span>
          <Link href="/eval" className={`rounded hover:text-neutral-900 ${focusRing}`}>
            Evaluation fixtures
          </Link>
        </footer>
      </div>

      {/* Attack iframes are appended here (off-screen, never display:none) */}
      <div ref={sandboxHostRef} aria-hidden="true" />
    </div>
  );
}
