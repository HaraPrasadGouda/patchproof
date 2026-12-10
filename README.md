# PatchProof

**AI guesses, the browser proves.**

Paste one small self-contained UI (HTML with inline CSS/JS). AI proposes hostile
attacks — very long text, double-clicked submit buttons, invalid values. A
sandboxed browser actually runs each attack on a live copy, deterministic code
measures the outcome (pixels of overflow, submission counts, submitted values),
and only measured results are shown as bugs. On request, AI proposes a fix and
the *identical* attacks run again on the patched code.

Live demo: https://patchproof-ebon.vercel.app · `/eval`:
https://patchproof-ebon.vercel.app/eval

## Who it is for

Student and solo developers who test their UIs with tidy input and one polite
click. Real users type very long text, enter junk values, and double-click
"Pay". AI code review can *suggest* such bugs, but a suggestion is not proof —
PatchProof turns each suggestion into a measurement.

## How it works

1. **Plan.** Gemini returns strict-JSON attack plans (max 5): `long_text`,
   `double_submit`, or `invalid_input`, with selectors, valid form values, and a
   one-line reason. Unknown types are rejected in code.
2. **Run.** Each attack executes in a fresh `<iframe sandbox="allow-scripts
   allow-forms">` (never `allow-same-origin`) with a strict CSP meta tag and a
   harness injected before any user script. The harness stubs `fetch`/
   `XMLHttpRequest` (records calls, resolves after 800 ms) and records form
   submits. Parent and iframe verify each other with a per-run nonce; attacks
   time out after 5 s.
3. **Measure.** Statuses are only ever `REPRODUCED`, `NOT REPRODUCED`, or
   `COULD NOT RUN`, always with measured evidence:
   - `long_text`: a 60-character unbroken word replaces the target's first
     visible text node. Reproduced if it newly escapes its box, becomes clipped,
     or makes the page scroll sideways (>1 px vs baseline). Intentional ellipsis
     truncation is reported as truncated, not a failure.
   - `double_submit`: valid values, submit clicked twice 50 ms apart. Reproduced
     if ≥2 submissions (network calls, or native form submits the page did not
     intercept).
   - `invalid_input`: code generates the bad value (`negative_number`, `zero`,
     `empty`, `whitespace_only`, `huge_number` — never the AI). Reproduced if
     submitted. Whether the value *should* be rejected is the AI's judgement;
     the UI says so and shows its reason.
4. **Patch & retest (only when you click "Fix it").** A second AI call receives
   the HTML plus the reproduced, measured results and returns full patched HTML.
   The identical plan re-runs: `FIXED` or `STILL BROKEN`. A happy-path check
   (valid values must still submit exactly once) guards against fixes that break
   normal use; it is skipped, and says so, for pages with nothing to submit.
   A line diff and broken/patched previews are shown.

Selectors must match exactly one element, otherwise the result is
`COULD NOT RUN` — never an unmeasured claim.

## Representative example

Input (sample "Checkout"): a pay form whose submit handler fetches `/api/pay`
without ever disabling the button. Plan: `double_submit` on `#pay-btn` with
valid email/amount. Measured output, verbatim from a real run:

```
double_submit — REPRODUCED — Target: #pay-btn
Submissions counted: 2 (via network calls (fetch/XHR stub))
Submit clicked twice, 50ms apart
Call 1: POST /api/pay body: {"email":"asha@example.com","amount":"499"}
Call 2: POST /api/pay body: {"email":"asha@example.com","amount":"499"}
```

## Model and its role

Google Gemini via `@google/genai`, called only from server routes
(`/api/plan`, `/api/patch`, `/api/oneshot`). Model from `GEMINI_MODEL`
(default `gemini-3.8-flash`), falling back to `gemini-3.5-flash-lite` on quota
or availability errors. During development the lite model was used, and
production is configured with `GEMINI_MODEL=gemini-3.5-flash-lite` because
primary-model patch generation exceeded the serverless time limit in
testing while Flash-Lite completed reliably (observed as a network error
on the first production patch attempt, fixed by the env change). The UI
shows which model produced each plan/fix. AI also wrote the one-shot baseline
suspicions in `/eval` — those are explicitly *unmeasured*.

## Testing (`/eval`)

10 hand-made fixtures (`lib/fixtures.ts`), written before running: 6 planted
bugs (double-submit ×2 via different mechanisms, long-text overflow, negative
guests, empty email, huge quantity) and 4 clean pages (guarded pay button,
`overflow-wrap:anywhere` card, validated booking, intentional-ellipsis card).
Raw measured output is saved in `eval/measured-results.json`.

Real numbers from the final run (rerun the page to reproduce):

- **Caught: 6 / 6** planted bugs reproduced with evidence
- **Missed: 0**
- **False alarms: 0** (clean pages correctly passed: 4 / 4)
- Indeterminate: 0

Honest history: the *first* eval run produced 2 false alarms, which traced to
two harness measurement bugs — (1) a validation-blocked submit *event* was
counted as a submission even though no network call was made, and (2)
intentional ellipsis clipping was counted as a clipping failure. The harness
rules were fixed to the spec's definitions (fixtures were **not** edited);
the rerun above is the result. This is the project's main observed failure
case, and it is also why measurement rules matter.

The one-shot baseline (same model, code-reading only, no execution) was run
from `/eval` with a configured API key; raw outputs and mechanism-matched
scoring are saved in `eval/oneshot-results.json`. Its numbers: **detected
5/6** planted mechanisms, **missed 1** (the profile long-text fixture —
the model returned an empty suspicion list), **1 mechanism false alarm**
on the 4 clean fixtures (it flagged overflow on the `overflow-wrap:anywhere`
card). Under the stricter any-suspicion reading, 3/4 clean fixtures were
flagged with something and the baseline produced 22 suspected entries
across 10 fixtures for 6 planted mechanisms. One baseline response was
malformed JSON (legible, counted as printed), and one fixture first hit a
quota error and succeeded on retry — both kept in the saved raw file.

## Failure cases & limitations

- **Observed:** the two harness false alarms above (fixed).
- **Observed (planner):** with `gemini-3.5-flash-lite`, the profile sample
  first returned zero attacks twice; after clarifying in the prompt that
  form-less pages can still have long-text attacks, generation produced a
  real 2-attack plan for it. During generation the primary
  `gemini-3.8-flash` fell back to Flash-Lite on quota errors.
- **Verified live:** with a configured key, the Checkout sample's cached
  plan (3 attacks) measured all `REPRODUCED`, the AI patch retested
  **3/3 FIXED**, and the happy-path check passed (exactly 1 submission).
- **Live-AI paths require `GEMINI_API_KEY`**: without it, samples still work
  (cached plans are in the repo; see below) and the UI says why AI planning
  is unavailable. Quota exhaustion on both models returns a clear message.
- Patch quality is not verified beyond re-running the same attacks and the
  happy-path check. **PatchProof does not prove a fix is safe**, find all bugs,
  or claim to be first of its kind.
- Only single-file HTML inputs up to 20,000 characters; no accounts, database,
  URL crawling, screenshots, framework components (React/Vue), or other attack
  types. Layout measurement depends on the 480×640 sandbox viewport.
- A page whose own submit handler exists but makes no network call and blocks
  submission counts as 0 submissions by design (see harness rules); native
  forms with no handler count via the submit event.
- Rate limiting on API routes is basic in-memory per-instance limiting.

## Samples & caching

Three samples: checkout (double submit), profile card (long text), booking
form (invalid input). Real model plans are cached in `lib/cached-plans.json`
(samples then work with no API key; attacks still run live). Cache generation
uses the real API through the app's own route — never hand-written:

```
# .env.local: GEMINI_API_KEY=... and optionally GEMINI_MODEL=gemini-3.5-flash-lite
npm run dev -- -p 3100
node scripts/generate-cache.mjs http://localhost:3100
```

Generated on 2026-12-10 with `gemini-3.5-flash-lite` (the primary model fell
back on quota): Checkout 3 attacks, Profile 2, Booking 3, stored in
`lib/cached-plans.json` with model and timestamp per sample. The UI labels
these "Cached AI response". If the cache file were empty, samples would
fall back to clearly-labelled hand-written plans.

## Stack & credits

- Next.js (App Router) + TypeScript + Tailwind CSS (MIT), hosted on Vercel.
- Lucide icons (ISC) via `lucide-react`.
- `@google/genai` (Apache-2.0) — Google Gemini API (`GEMINI_API_KEY` server-side only).
- No datasets beyond the 10 hand-made eval fixtures and 3 samples in this repo.
- Existing frameworks/libraries above predate the event; everything else —
  sandbox harness, measurement logic, planner/patcher prompts and validation,
  UI, samples, fixtures, eval page — was built during the event.
- **AI assistance:** this codebase was written by an AI coding agent
  (OpenCode) under the author's direction, product specification, sample/
  fixture design, and testing decisions. Fixes shown in the app are
  AI-generated by Gemini at runtime and are labelled as such. Model responses
  used as cached sample plans are generated by script from the real API.

## Security notes

User HTML runs only in a sandboxed iframe (`allow-scripts allow-forms`, no
`allow-same-origin`) under a `default-src 'none'` CSP, with stubbed network.
Never paste secrets or personal data; code you submit for AI planning is sent
to Google's Gemini API. The input box states this next to the paste area.

## Run locally

```
npm install
cp .env.example .env.local   # Windows PowerShell: Copy-Item .env.example .env.local
                             # then add GEMINI_API_KEY (optional for samples/eval)
npm run dev                  # http://localhost:3000  ·  /eval for fixtures
npm run build
npm run lint
```

## Team

Solo build by **Hara Prasad Gouda** — product/specification, sample and eval
fixture design, testing and verification decisions, deployment and submission;
code written with an AI coding agent under his direction. See `DEVPOST.md`
for the submission text, including “My contribution”.
