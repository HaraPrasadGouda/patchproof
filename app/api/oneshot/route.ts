import { NextResponse } from "next/server";
import {
  AiUnavailableError,
  QuotaError,
  generateOneshot,
  rateLimited,
} from "@/lib/ai-server";
import { MAX_INPUT_CHARS } from "@/lib/samples";

export const maxDuration = 60;

export async function POST(req: Request) {
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (rateLimited("oneshot:" + ip, 15)) {
    return NextResponse.json(
      { error: "Rate limit reached (15 one-shot reviews per minute)." },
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
  if (typeof html !== "string" || !html.trim()) {
    return NextResponse.json(
      { error: "Send { html: string } with your UI code." },
      { status: 400 }
    );
  }
  if (html.length > MAX_INPUT_CHARS) {
    return NextResponse.json(
      { error: `Input is ${html.length} characters; the limit is ${MAX_INPUT_CHARS}.` },
      { status: 400 }
    );
  }
  try {
    const { raw, modelUsed } = await generateOneshot(html);
    return NextResponse.json({ raw, modelUsed });
  } catch (err) {
    if (err instanceof QuotaError)
      return NextResponse.json({ error: err.message }, { status: 429 });
    if (err instanceof AiUnavailableError)
      return NextResponse.json({ error: err.message }, { status: 503 });
    console.error("oneshot route error:", err);
    return NextResponse.json(
      { error: "The one-shot baseline failed." },
      { status: 502 }
    );
  }
}
