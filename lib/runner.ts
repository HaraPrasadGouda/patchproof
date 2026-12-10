"use client";

import { buildSandboxedDoc } from "./harness";
import type { AttackPlan, AttackResult } from "./types";

const TIMEOUT_MS = 5000;

function makeNonce(): string {
  return (
    "pp-" +
    Math.random().toString(36).slice(2, 10) +
    "-" +
    Date.now().toString(36)
  );
}

/**
 * Run one attack in a fresh sandboxed iframe. Parent verifies
 * event.source === iframe.contentWindow and a per-run nonce.
 */
export function runAttack(
  html: string,
  attack: AttackPlan,
  host: HTMLElement
): Promise<AttackResult> {
  return new Promise((resolve) => {
    const nonce = makeNonce();
    const iframe = document.createElement("iframe");
    iframe.setAttribute("sandbox", "allow-scripts allow-forms");
    iframe.title = "PatchProof attack sandbox";
    iframe.style.cssText =
      "position:fixed;left:-10000px;top:0;width:480px;height:640px;border:0;";
    iframe.srcdoc = buildSandboxedDoc(html, nonce);
    host.appendChild(iframe);

    let settled = false;
    const finish = (result: AttackResult) => {
      if (settled) return;
      settled = true;
      window.removeEventListener("message", onMessage);
      window.clearTimeout(timer);
      iframe.remove();
      resolve(result);
    };

    const timer = window.setTimeout(() => {
      finish({
        type: attack.type,
        status: "COULD NOT RUN",
        reason: attack.reason,
        selector: attack.selector,
        evidenceLines: ["Timed out after 5 seconds waiting for the sandbox harness"],
        evidence: { error: "timeout" },
      });
    }, TIMEOUT_MS);

    function onMessage(e: MessageEvent) {
      if (e.source !== iframe.contentWindow) return;
      const d = e.data as { ns?: string; nonce?: string; type?: string; result?: AttackResult };
      if (!d || d.ns !== "patchproof" || d.nonce !== nonce) return;
      if (d.type === "ready") {
        iframe.contentWindow?.postMessage(
          { ns: "patchproof", nonce, command: "run", attack },
          "*"
        );
      } else if (d.type === "result" && d.result) {
        finish(d.result);
      }
    }
    window.addEventListener("message", onMessage);
  });
}

export async function runPlan(
  html: string,
  plan: AttackPlan[],
  host: HTMLElement,
  onResult: (r: AttackResult) => void
): Promise<AttackResult[]> {
  const out: AttackResult[] = [];
  for (const attack of plan) {
    const r = await runAttack(html, attack, host);
    out.push(r);
    onResult(r);
  }
  return out;
}
