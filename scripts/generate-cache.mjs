// Generates REAL cached AI plans for the 3 samples by calling the
// running dev server's /api/plan route (same prompt/schema as the app).
// Never hand-write lib/cached-plans.json.
//
// Usage:
//   1. Put GEMINI_API_KEY (and optionally GEMINI_MODEL) in .env.local
//   2. npm run dev -- -p 3100
//   3. node scripts/generate-cache.mjs [baseUrl]   (default http://localhost:3100)

import { readFileSync, writeFileSync } from "node:fs";

const base = process.argv[2] || "http://localhost:3100";
const src = readFileSync("lib/samples.ts", "utf8");

function extract(constName) {
  const re = new RegExp("const " + constName + " = `([\\s\\S]*?)`;");
  const m = src.match(re);
  if (!m) throw new Error("could not extract " + constName + " from lib/samples.ts");
  return m[1];
}

const samples = [
  { id: "checkout", html: extract("checkoutHtml") },
  { id: "profile", html: extract("profileHtml") },
  { id: "booking", html: extract("bookingHtml") },
];

const out = {};
for (const s of samples) {
  console.log("planning", s.id, "...");
  const res = await fetch(base + "/api/plan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ html: s.html }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error("FAILED", s.id, res.status, data.error || "");
    console.error("Aborting; lib/cached-plans.json unchanged.");
    process.exit(1);
  }
  console.log(" ", s.id, "-> model", data.modelUsed, "attacks", data.plan.length);
  out[s.id] = {
    attacks: data.plan,
    model: data.modelUsed,
    generatedAt: new Date().toISOString(),
  };
}

writeFileSync("lib/cached-plans.json", JSON.stringify(out, null, 2) + "\n");
console.log("wrote lib/cached-plans.json");
