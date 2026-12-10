import { NextResponse } from "next/server";
import {
  AiUnavailableError,
  QuotaError,
  generatePatch,
  rateLimited,
} from "@/lib/ai-server";
import { MAX_INPUT_CHARS } from "@/lib/samples";
import type { AttackResult } from "@/lib/types";

export const maxDuration = 60;

export async function POST(req: Request) {
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (rateLimited("patch:" + ip, 6)) {
    return NextResponse.json(
      {
        error:
          "Rate limit reached (6 fixes per minute). Wait a moment and try again.",
      },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const html = (body as { html?: unknown })?.html;
  const results = (body as { results?: unknown })?.results;
  if (typeof html !== "string" || !html.trim()) {
    return NextResponse.json(
      { error: "Send { html: string, results: [...] }." },
      { status: 400 }
    );
  }
  if (html.length > MAX_INPUT_CHARS) {
    return NextResponse.json(
      { error: `Input is ${html.length} characters; the limit is ${MAX_INPUT_CHARS}.` },
      { status: 400 }
    );
  }
  const reproduced = (Array.isArray(results) ? results : []).filter(
    (r): r is AttackResult =>
      !!r &&
      typeof r === "object" &&
      (r as AttackResult).status === "REPRODUCED"
  );
  if (reproduced.length === 0) {
    return NextResponse.json(
      { error: "No REPRODUCED results to fix. Run an attack first." },
      { status: 400 }
    );
  }

  try {
    const { patchedHtml, modelUsed } = await generatePatch(html, reproduced);
    return NextResponse.json({ patchedHtml, modelUsed });
  } catch (err) {
    if (err instanceof QuotaError) {
      return NextResponse.json({ error: err.message }, { status: 429 });
    }
    if (err instanceof AiUnavailableError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    console.error("patch route error:", err);
    return NextResponse.json(
      { error: "The AI patch failed. Try again, or fix it by hand." },
      { status: 502 }
    );
  }
}

