"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, FlaskConical, Zap } from "lucide-react";
import { buildSandboxedDoc } from "@/lib/harness";
import { diffLines } from "@/lib/diff";
import { runAttack, runPlan } from "@/lib/runner";
import { MAX_INPUT_CHARS, SAMPLES } from "@/lib/samples";
import type { AttackPlan, AttackResult } from "@/lib/types";

const STATUS_STYLES: Record<AttackResult["status"], string> = {
  REPRODUCED: "border-[#b42318] bg-[#fef3f2] text-[#b42318]",
  "NOT REPRODUCED": "border-[#067647] bg-[#ecfdf3] text-[#067647]",
  "COULD NOT RUN": "border-[#b54708] bg-[#fffaeb] text-[#b54708]",
};

function Stamp({ text, style }: { text: string; style: string }) {
  return (
    <span
      className={`inline-block shrink-0 -rotate-1 rounded-md border-[1.5px] px-2 py-0.5 font-mono text-[11px] font-semibold ${style}`}
    >
      {text}
    </span>
  );
}

function Evidence({ lines }: { lines: string[] }) {
  return (
    <div className="mt-3 rounded-lg bg-[#171814] px-4 py-3">
      <p className="font-mono text-[11px] text-[#9c9e94]">Measured evidence</p>
      <ul className="mt-1.5 space-y-0.5 font-mono text-[12px] leading-6 text-[#e8e6df]">
        {lines.map((line, j) => (
          <li key={j} className="break-words">
            {line}
          </li>
        ))}
      </ul>
    </div>
  );
}

const STEPS = [
  ["01", "Plan", "Gemini proposes attacks as strict JSON"],
  ["02", "Run", "A CSP-locked sandbox executes each one"],
  ["03", "Measure", "Code reads pixels and submission counts"],
] as const;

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

  const panel =
    "rounded-2xl border border-black/10 bg-white p-5 shadow-[0_1px_2px_rgba(25,26,23,0.05)]";
  const panelTitle = "text-[15px] font-medium text-[#191a17]";
  const helper = "text-[13px] leading-5 text-[#5c5f58]";
  const focusRing =
    "focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1e4fd8] focus-visible:ring-offset-1";

  return (
    <div className="min-h-screen bg-[#f4f3ef] text-[#191a17]">
      <header className="sticky top-0 z-20 border-b border-black/10 bg-[#f7f6f1]/90 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-[1600px] items-center gap-3 px-4 sm:px-6 lg:px-8">
          <Link href="/" className={`flex items-center gap-3 rounded-lg ${focusRing}`}>
            <span
              aria-hidden="true"
              className="grid h-9 w-9 place-items-center rounded-lg bg-[#191a17] font-mono text-[13px] font-semibold text-[#f4f3ef]"
            >
              P_
            </span>
            <span className="text-[17px] font-semibold tracking-tight">PatchProof</span>
          </Link>
          <span className="hidden text-[13px] text-[#8a8d84] md:inline">
            AI guesses, the browser proves
          </span>
          <nav className="ml-auto flex items-center gap-1.5" aria-label="Page">
            <Link
              href="/eval"
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[13px] font-medium text-[#3d4038] transition-colors hover:bg-black/5 ${focusRing}`}
            >
              <FlaskConical size={16} strokeWidth={1.5} aria-hidden="true" />
              Evaluation
            </Link>
            <a
              href="https://github.com/HaraPrasadGouda/patchproof"
              target="_blank"
              rel="noreferrer"
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[13px] font-medium text-[#3d4038] transition-colors hover:bg-black/5 ${focusRing}`}
            >
              GitHub
              <ArrowUpRight size={16} strokeWidth={1.5} aria-hidden="true" />
            </a>
          </nav>
        </div>
      </header>

      <div className="mx-auto w-full max-w-[1600px] px-4 sm:px-6 lg:px-8">
        {/* Intro */}
        <section className="animate-rise grid gap-6 py-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-end">
          <div>
            <h1 className="max-w-2xl text-[32px] font-semibold leading-[1.15] tracking-tight sm:text-[40px]">
              AI guesses the bug. The browser proves it.
            </h1>
            <p className="mt-3 max-w-xl text-[15px] leading-6 text-[#5c5f58]">
              Paste a small UI, let the planner propose nasty attacks, and watch a
              sandboxed browser run them. Only measured results count as bugs.
            </p>
          </div>
          <ol className="grid grid-cols-3 gap-4 lg:grid-cols-1 lg:gap-3">
            {STEPS.map(([num, title, desc]) => (
              <li key={num} className="flex items-baseline gap-3">
                <span className="font-mono text-[12px] font-semibold text-[#1e4fd8]">
                  {num}
                </span>
                <span>
                  <span className="block text-[13px] font-medium">{title}</span>
                  <span className="hidden text-[12px] leading-4 text-[#8a8d84] lg:block">
                    {desc}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </section>

        <main className="grid items-start gap-5 pb-6 lg:grid-cols-[340px_minmax(0,1fr)_380px]">
          {/* Left: samples + input */}
          <section aria-labelledby="input-heading" className="animate-rise space-y-5 [animation-delay:60ms]">
            <div className={panel}>
              <h2 id="input-heading" className={panelTitle}>
                Try a sample
              </h2>
              <p className={helper + " mt-1"}>
                One click loads the UI, one click on Attack runs it.
              </p>
              <div className="mt-4 flex flex-col gap-2">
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
                          ? "border-[#1e4fd8] bg-[#eef3fe]"
                          : "border-black/10 bg-white hover:border-black/25 hover:bg-[#fafaf7]"
                      }`}
                    >
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="text-[14px] font-medium">{s.label}</span>
                        <span className="shrink-0 font-mono text-[11px] text-[#8a8d84]">
                          {s.handPlan[0]?.type}
                        </span>
                      </span>
                      <span className="mt-0.5 block text-[12px] leading-4 text-[#5c5f58]">
                        {s.blurb}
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
              <p className="mt-1 text-[12px] leading-5 text-[#8a8d84]">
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
                rows={12}
                className="mt-3 w-full resize-y rounded-xl bg-[#171814] p-3.5 font-mono text-[12px] leading-5 text-[#e8e6df] caret-[#7ea0f2] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1e4fd8]"
              />
              <div className="mt-1.5 flex items-baseline justify-between gap-2">
                <p className="font-mono text-[11px] tabular-nums text-[#8a8d84]">
                  {html.length.toLocaleString()} / {MAX_INPUT_CHARS.toLocaleString()}
                </p>
                <p className="text-right text-[11px] text-[#8a8d84]">{planInfo}</p>
              </div>
              <button
                type="button"
                onClick={onAttack}
                disabled={running || !html.trim()}
                className={`mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#1e4fd8] px-4 py-3 text-[14px] font-semibold text-white transition-colors hover:bg-[#1a45bc] active:translate-y-px disabled:cursor-not-allowed disabled:bg-black/20 ${focusRing}`}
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
                <p className={`${helper} mt-2.5`}>
                  You edited the sample — Attack will ask the AI to plan attacks for
                  your version. Re-select the sample to run its saved plan instantly.
                </p>
              )}
              {errorMsg && (
                <p
                  role="alert"
                  className="mt-3 rounded-lg border border-[#b54708]/40 bg-[#fffaeb] px-3 py-2.5 text-[12px] leading-5 text-[#7a3c06]"
                >
                  {errorMsg}
                </p>
              )}
            </div>
          </section>

          {/* Middle: live preview in a browser-window frame */}
          <section aria-labelledby="preview-heading" className="animate-rise min-w-0 [animation-delay:120ms]">
            <div className="overflow-hidden rounded-2xl border border-black/10 bg-white shadow-[0_1px_2px_rgba(25,26,23,0.05)]">
              <div className="flex h-11 items-center gap-2 border-b border-black/10 bg-[#f7f6f1] px-4">
                <span aria-hidden="true" className="flex gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#c9c6bb]" />
                  <span className="h-2.5 w-2.5 rounded-full bg-[#c9c6bb]" />
                  <span className="h-2.5 w-2.5 rounded-full bg-[#c9c6bb]" />
                </span>
                <h2
                  id="preview-heading"
                  className="mx-auto flex items-center gap-2 truncate rounded-md bg-white px-3 py-1 font-mono text-[11px] text-[#5c5f58] ring-1 ring-black/10"
                >
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#067647]"
                  />
                  sandbox · stubbed network
                </h2>
                <span className="hidden font-mono text-[11px] tabular-nums text-[#8a8d84] sm:inline">
                  480 × 640
                </span>
              </div>
              {previewDoc ? (
                <iframe
                  key={activeSampleId ?? "custom"}
                  title="Live preview of the pasted UI"
                  sandbox="allow-scripts allow-forms"
                  srcDoc={previewDoc}
                  className="block h-[520px] w-full bg-white"
                />
              ) : (
                <p className="p-5 text-[14px] text-[#5c5f58]">
                  Paste some HTML to see a preview.
                </p>
              )}
            </div>
            <p className="mt-2.5 px-1 text-[12px] text-[#8a8d84]">
              Runs in a sandboxed iframe with stubbed network. Nothing can reach
              this page.
            </p>
          </section>

          {/* Right: results + patch */}
          <section aria-labelledby="results-heading" className="animate-rise space-y-5 [animation-delay:180ms]">
            <div className={panel}>
              <h2 id="results-heading" className={panelTitle}>
                Measured results
              </h2>
              <div aria-live="polite" className="mt-4 space-y-3">
                {results.length === 0 &&
                  (running ? (
                    <p className="flex items-center gap-2.5 rounded-xl border border-dashed border-black/20 p-4 text-[13px] text-[#5c5f58]">
                      <span
                        aria-hidden="true"
                        className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-black/15 border-t-[#1e4fd8]"
                      />
                      Running attacks in the sandbox…
                    </p>
                  ) : (
                    <p className="rounded-xl border border-dashed border-black/20 p-4 font-mono text-[12px] leading-5 text-[#8a8d84]">
                      awaiting measurement — pick a sample, then Attack
                    </p>
                  ))}
                {results.map((r, i) => (
                  <article
                    key={i}
                    className="rounded-xl border border-black/10 bg-[#fdfdfc] p-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="font-mono text-[13px] font-semibold">{r.type}</h3>
                      <Stamp text={r.status} style={STATUS_STYLES[r.status]} />
                    </div>
                    <p className="mt-1.5 font-mono text-[11px] text-[#8a8d84]">
                      target {r.selector}
                    </p>
                    {r.reason && (
                      <p className="mt-1.5 text-[13px] leading-5">{r.reason}</p>
                    )}
                    {r.type === "invalid_input" && (
                      <p className="mt-1.5 text-[12px] leading-5 text-[#5c5f58]">
                        Whether this value should be rejected is the AI&apos;s
                        judgement (reason above) — only submission is measured here.
                      </p>
                    )}
                    <Evidence lines={r.evidenceLines} />
                  </article>
                ))}
              </div>
            </div>

            <div className={panel}>
              <h2 className={panelTitle}>Patch &amp; retest</h2>
              <button
                type="button"
                onClick={onFix}
                disabled={patching || running || reproduced.length === 0}
                className={`mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#191a17] px-4 py-3 text-[14px] font-semibold text-[#f4f3ef] transition-colors hover:bg-[#2a2b27] active:translate-y-px disabled:cursor-not-allowed disabled:bg-black/15 disabled:text-black/40 ${focusRing}`}
              >
                {patching ? "Patching & retesting…" : "Fix it"}
                {!patching && <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />}
              </button>
              {reproduced.length === 0 && !patching && (
                <p className={`${helper} mt-2.5`}>
                  Needs at least one REPRODUCED result. The AI receives your code
                  plus the measured evidence — nothing else.
                </p>
              )}
              {patchedHtml && (
                <p className={`${helper} mt-2.5`}>
                  AI-generated fix · model {patchModel}. Generated patches can be
                  wrong — that is why the same attacks are re-run below.
                </p>
              )}
              {patchError && (
                <p
                  role="alert"
                  className="mt-3 rounded-lg border border-[#b54708]/40 bg-[#fffaeb] px-3 py-2.5 text-[12px] leading-5 text-[#7a3c06]"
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
                    <article
                      key={i}
                      className="rounded-xl border border-black/10 bg-[#fdfdfc] p-4"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="font-mono text-[13px] font-semibold">
                          retest · {r.type}
                        </h3>
                        <Stamp
                          text={verdict}
                          style={
                            verdict === "FIXED"
                              ? STATUS_STYLES["NOT REPRODUCED"]
                              : verdict === "STILL BROKEN"
                                ? STATUS_STYLES["REPRODUCED"]
                                : STATUS_STYLES[r.status]
                          }
                        />
                      </div>
                      <p className="mt-1.5 text-[12px] text-[#8a8d84]">
                        Measured on patched code: {r.status}
                      </p>
                      <Evidence lines={r.evidenceLines} />
                    </article>
                  );
                })}
                {happyPath?.kind === "skipped" && (
                  <p className="rounded-xl border border-black/10 p-4 text-[13px] leading-5 text-[#5c5f58]">
                    Happy-path check skipped: this page and plan have nothing to
                    submit.
                  </p>
                )}
                {happyPath?.kind === "ran" && (
                  <article className="rounded-xl border border-black/10 bg-[#fdfdfc] p-4">
                    <h3 className="text-[13px] font-medium">
                      Happy-path check (patched code)
                    </h3>
                    {(happyPath.result.evidence as { count?: number }).count === 1 ? (
                      <p className="mt-1.5 text-[13px] font-medium text-[#067647]">
                        OK — valid values still produce exactly 1 submission
                      </p>
                    ) : (
                      <p className="mt-1.5 text-[13px] font-semibold text-[#b42318]">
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
        </main>

        {/* Broken vs patched + diff */}
        {patchedHtml && (
          <section aria-labelledby="patch-heading" className="pb-8">
            <div className={panel}>
              <h2 id="patch-heading" className={panelTitle}>
                Broken vs patched
              </h2>
              <div className="mt-4 grid gap-5 md:grid-cols-2">
                <div>
                  <h3 className="flex items-center gap-2 text-[12px] font-medium text-[#5c5f58]">
                    <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[#b42318]" />
                    Broken (original)
                  </h3>
                  <iframe
                    title="Broken original UI"
                    sandbox="allow-scripts allow-forms"
                    srcDoc={previewDoc}
                    className="mt-2 h-[360px] w-full rounded-xl border border-black/10 bg-white"
                  />
                </div>
                <div>
                  <h3 className="flex items-center gap-2 text-[12px] font-medium text-[#5c5f58]">
                    <span aria-hidden="true" className="h-2 w-2 rounded-full bg-[#067647]" />
                    Patched (AI-generated, model {patchModel})
                  </h3>
                  <iframe
                    title="Patched UI"
                    sandbox="allow-scripts allow-forms"
                    srcDoc={patchedDoc}
                    className="mt-2 h-[360px] w-full rounded-xl border border-black/10 bg-white"
                  />
                </div>
              </div>
              <h3 className="mt-5 text-[12px] font-medium text-[#5c5f58]">
                Code diff (− removed, + added)
              </h3>
              <pre className="mt-2 max-h-96 overflow-auto rounded-xl bg-[#171814] p-4 font-mono text-[12px] leading-6 text-[#e8e6df]">
                {diff.map((l, i) => (
                  <div
                    key={i}
                    className={
                      l.kind === "add"
                        ? "text-[#7ee2a8]"
                        : l.kind === "del"
                          ? "text-[#fda29b]"
                          : "text-[#9c9e94]"
                    }
                  >
                    {(l.kind === "add" ? "+ " : l.kind === "del" ? "- " : "  ") + l.text || " "}
                  </div>
                ))}
              </pre>
            </div>
          </section>
        )}

        <footer className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-black/10 py-5 font-mono text-[11px] text-[#8a8d84]">
          <span>AI plans attacks, the sandbox measures them</span>
          <span aria-hidden="true">·</span>
          <span>Statuses are text, not colour alone</span>
          <span aria-hidden="true">·</span>
          <Link href="/eval" className="underline underline-offset-2 hover:text-[#191a17]">
            /eval fixtures
          </Link>
        </footer>
      </div>

      {/* Attack iframes are appended here (off-screen, never display:none) */}
      <div ref={sandboxHostRef} aria-hidden="true" />
    </div>
  );
}
