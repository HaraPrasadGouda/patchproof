import { GoogleGenAI } from "@google/genai";
import type { AttackPlan, AttackResult, InvalidKind } from "./types";

// Server-only. GEMINI_API_KEY never leaves the server.

const FALLBACK_MODEL = "gemini-3.5-flash-lite";
const ATTACK_TYPES = ["long_text", "double_submit", "invalid_input"] as const;
const INVALID_KINDS: InvalidKind[] = [
  "negative_number",
  "zero",
  "empty",
  "whitespace_only",
  "huge_number",
];

export function primaryModel(): string {
  return process.env.GEMINI_MODEL || "gemini-3.8-flash";
}

function isRetryable(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /429|RESOURCE_EXHAUSTED|quota|503|UNAVAILABLE|NOT_FOUND|not found|404|overloaded|try again/i.test(
    msg
  );
}

export class QuotaError extends Error {}
export class AiUnavailableError extends Error {}

async function generateWithFallback(params: {
  contents: string;
  config: Record<string, unknown>;
}): Promise<{ text: string; modelUsed: string }> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new AiUnavailableError(
      "No GEMINI_API_KEY configured on the server. Samples still work with cached plans."
    );
  }
  const ai = new GoogleGenAI({ apiKey });
  const primary = primaryModel();
  try {
    const res = await ai.models.generateContent({
      model: primary,
      contents: params.contents,
      config: params.config as never,
    });
    return { text: res.text ?? "", modelUsed: primary };
  } catch (err) {
    if (!isRetryable(err)) throw err;
    try {
      const res = await ai.models.generateContent({
        model: FALLBACK_MODEL,
        contents: params.contents,
        config: params.config as never,
      });
      return { text: res.text ?? "", modelUsed: FALLBACK_MODEL };
    } catch (err2) {
      if (isRetryable(err2)) {
        throw new QuotaError(
          "Gemini quota or availability limit reached on both models. Wait a minute and try again, or open a sample (cached plans need no API call)."
        );
      }
      throw err2;
    }
  }
}

// JSON Schema limited to the subset Gemini structured outputs enforce.
const PLAN_SCHEMA = {
  type: "object",
  properties: {
    attacks: {
      type: "array",
      maxItems: 5,
      items: {
        type: "object",
        properties: {
          type: { type: "string", enum: [...ATTACK_TYPES] },
          selector: { type: "string" },
          submit_selector: { type: "string" },
          valid_values: {
            type: "array",
            maxItems: 10,
            items: {
              type: "object",
              properties: {
                selector: { type: "string" },
                value: { type: "string" },
              },
              required: ["selector", "value"],
            },
          },
          invalid_kind: { type: "string", enum: [...INVALID_KINDS, ""] },
          reason: { type: "string" },
        },
        required: [
          "type",
          "selector",
          "submit_selector",
          "valid_values",
          "invalid_kind",
          "reason",
        ],
      },
    },
  },
  required: ["attacks"],
};

const PLAN_PROMPT = `You are PatchProof's attack planner. You receive one small self-contained HTML UI (inline CSS/JS).
Propose up to 5 hostile-but-plausible attacks that a careless test or a real impatient user might trigger. Only these types exist:

1. long_text: replace the visible text at "selector" with a very long unbroken word. Use for names, titles, labels, bios, headings that sit in fixed-width boxes.
2. double_submit: fill "valid_values", then click "submit_selector" twice quickly. Use for pay/book/save/submit buttons that might not disable themselves.
3. invalid_input: fill "valid_values", then set the field at "selector" to a bad value of "invalid_kind" (one of negative_number, zero, empty, whitespace_only, huge_number) and submit via "submit_selector". Use only where that bad value would semantically be wrong (e.g. negative guest count, negative price/quantity).

Rules:
- "selector" and every selector in "valid_values" and "submit_selector" MUST be selectors that match elements actually present in the HTML. Prefer unique #id selectors.
- "valid_values" must fill the form correctly so a normal submission succeeds: plausible values for every required-looking field (valid email, dates in yyyy-mm-dd, numbers in a sane range).
- Use submit_selector "" when there is no submit element, invalid_kind "" when not applicable.
- "reason" is ONE short line explaining what might go wrong.
- Even a page with no form can have attacks: check every heading, name, label and text block inside a fixed-width, clipped or card-like container for long_text.
- Do not invent elements, ids, or attack types. If nothing plausible exists, return an empty attacks array.
- These are only hypotheses. A separate sandbox will measure each one; do not claim a bug exists.

HTML:
`;

export function sanitizePlan(raw: unknown): AttackPlan[] {
  if (!raw || typeof raw !== "object") return [];
  const attacks = (raw as { attacks?: unknown }).attacks;
  if (!Array.isArray(attacks)) return [];
  const out: AttackPlan[] = [];
  for (const a of attacks.slice(0, 5)) {
    if (!a || typeof a !== "object") continue;
    const r = a as Record<string, unknown>;
    if (!ATTACK_TYPES.includes(r.type as never)) continue;
    if (typeof r.selector !== "string" || !r.selector.trim()) continue;
    const valid: AttackPlan["valid_values"] = [];
    if (Array.isArray(r.valid_values)) {
      for (const v of r.valid_values.slice(0, 10)) {
        if (
          v &&
          typeof v === "object" &&
          typeof (v as { selector?: unknown }).selector === "string" &&
          typeof (v as { value?: unknown }).value === "string" &&
          ((v as { selector: string }).selector.trim() !== "")
        ) {
          valid.push({
            selector: (v as { selector: string }).selector,
            value: (v as { value: string }).value,
          });
        }
      }
    }
    let invalidKind: InvalidKind | undefined;
    if (
      typeof r.invalid_kind === "string" &&
      INVALID_KINDS.includes(r.invalid_kind as InvalidKind)
    ) {
      invalidKind = r.invalid_kind as InvalidKind;
    }
    if (r.type === "invalid_input" && !invalidKind) continue;
    out.push({
      type: r.type as AttackPlan["type"],
      selector: (r.selector as string).trim(),
      submit_selector:
        typeof r.submit_selector === "string" && r.submit_selector.trim()
          ? r.submit_selector.trim()
          : undefined,
      valid_values: valid,
      invalid_kind: invalidKind,
      reason: typeof r.reason === "string" ? r.reason.slice(0, 200) : "",
    });
  }
  return out;
}

export async function generatePlan(html: string): Promise<{
  plan: AttackPlan[];
  modelUsed: string;
}> {
  const { text, modelUsed } = await generateWithFallback({
    contents: PLAN_PROMPT + "\n```html\n" + html + "\n```",
    config: {
      responseMimeType: "application/json",
      responseJsonSchema: PLAN_SCHEMA,
      temperature: 0.2,
    },
  });
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new AiUnavailableError("Model returned non-JSON plan. Try again.");
  }
  return { plan: sanitizePlan(parsed), modelUsed };
}

const PATCH_PROMPT = `You fix a small self-contained HTML UI. Below is the original HTML and MEASURED bug results from running hostile attacks in a sandbox (REPRODUCED means the bug was proven, with evidence).

Return ONLY the full patched HTML document. No markdown fences, no commentary.

Fix rules:
- Fix only the reproduced problems. Change as little else as possible: keep layout, styling, ids, and behaviour intact.
- double_submit: prevent repeat submission while a request is in flight and after it succeeds (e.g. disable the submit button / guard flag), while still allowing the first, normal submission.
- long_text: let long unbroken text wrap or shrink inside its box (e.g. overflow-wrap: anywhere / word-break, min-width: 0 in flex/grid). Do not hide content with ellipsis unless it already had it.
- invalid_input: validate before submitting and block invalid values with a visible message, while valid submissions still go through exactly once.
- Keep it a single self-contained HTML file with inline CSS/JS. No external resources, no new pages, no libraries.
- Do not add alert()s. Keep element ids the same so the same attack plan can be re-run.

MEASURED RESULTS:
`;

export async function generatePatch(
  html: string,
  reproduced: AttackResult[]
): Promise<{ patchedHtml: string; modelUsed: string }> {
  const summary = reproduced
    .map(
      (r) =>
        `- ${r.type} target=${r.selector} status=${r.status} reason="${r.reason}" evidence: ${r.evidenceLines.join(" | ")}`
    )
    .join("\n");
  const { text, modelUsed } = await generateWithFallback({
    contents:
      PATCH_PROMPT +
      summary +
      "\n\nORIGINAL HTML:\n```html\n" +
      html +
      "\n```",
    config: { temperature: 0.2 },
  });
  let patched = text.trim();
  const fenced = patched.match(/```(?:html)?\s*([\s\S]*?)```/i);
  if (fenced) patched = fenced[1].trim();
  if (!patched.includes("<") || patched.length > 60000) {
    throw new AiUnavailableError(
      "Model did not return usable patched HTML. The original bugs remain unpatched."
    );
  }
  return { patchedHtml: patched, modelUsed };
}

const ONESHOT_PROMPT = `You are reviewing one small self-contained HTML UI. List every bug you SUSPECT exists in it, especially around: very long text overflowing layout, buttons that can be submitted more than once, and invalid values (negative, zero, empty, whitespace, huge) reaching submission without validation.
Reply with JSON only: {"suspected":[{"kind":"<short kind>","selector":"<css selector or null>","explanation":"<one line>"}]}.
This is a one-shot code review with no execution or measurement. Do not claim anything is proven.

HTML:
`;

export async function generateOneshot(html: string): Promise<{
  raw: string;
  modelUsed: string;
}> {
  const { text, modelUsed } = await generateWithFallback({
    contents: ONESHOT_PROMPT + "\n```html\n" + html + "\n```",
    config: { responseMimeType: "application/json", temperature: 0.2 },
  });
  return { raw: text, modelUsed };
}

// --- basic in-memory rate limit (per server instance) ---
const hits = new Map<string, number[]>();
export function rateLimited(key: string, max = 10, windowMs = 60000): boolean {
  const now = Date.now();
  const arr = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (arr.length >= max) {
    hits.set(key, arr);
    return true;
  }
  arr.push(now);
  hits.set(key, arr);
  return false;
}
