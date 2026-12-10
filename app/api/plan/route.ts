import { NextResponse } from "next/server";
import {
  AiUnavailableError,
  QuotaError,
  generatePlan,
  rateLimited,
} from "@/lib/ai-server";
import { MAX_INPUT_CHARS } from "@/lib/samples";

export const maxDuration = 60;

export async function POST(req: Request) {
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (rateLimited("plan:" + ip, 10)) {
    return NextResponse.json(
      {
        error:
          "Rate limit reached (10 AI plans per minute). Wait a moment, or use a sample with a cached plan.",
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
    const { plan, modelUsed } = await generatePlan(html);
    return NextResponse.json({ plan, modelUsed });
  } catch (err) {
    if (err instanceof QuotaError) {
      return NextResponse.json({ error: err.message }, { status: 429 });
    }
    if (err instanceof AiUnavailableError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    console.error("plan route error:", err);
    return NextResponse.json(
      { error: "The AI planner failed. Try again, or use a sample." },
      { status: 502 }
    );
  }
}

