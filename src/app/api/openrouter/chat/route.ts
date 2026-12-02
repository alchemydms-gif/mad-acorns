import { connection } from "next/server";

const MAX_PROMPT_LENGTH = 1000;

export async function POST(request: Request) {
  await connection();
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    return Response.json(
      {
        ok: false,
        error: "OPENROUTER_API_KEY is not set. Model calls stay off until that secret is available.",
      },
      { status: 503 },
    );
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ ok: false, error: "Send a JSON body." }, { status: 400 });
  }

  const prompt =
    payload && typeof payload === "object" && "prompt" in payload
      ? (payload as { prompt: unknown }).prompt
      : undefined;
  if (typeof prompt !== "string" || !prompt.trim()) {
    return Response.json({ ok: false, error: "Write a prompt first." }, { status: 400 });
  }
  const text = prompt.trim();
  if (text.length > MAX_PROMPT_LENGTH) {
    return Response.json(
      { ok: false, error: "Prompts are limited to 1000 characters." },
      { status: 400 },
    );
  }

  try {
    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: process.env.OPENROUTER_MODEL || "openrouter/auto",
        messages: [{ role: "user", content: text }],
      }),
      cache: "no-store",
    });
    const result = (await response.json()) as {
      error?: { message?: string };
      choices?: { message?: { content?: string } }[];
    };
    if (!response.ok) {
      return Response.json(
        { ok: false, error: result.error?.message || `OpenRouter returned ${response.status}.` },
        { status: 502 },
      );
    }

    const reply = result.choices?.[0]?.message?.content?.trim();
    if (!reply) {
      return Response.json({ ok: false, error: "OpenRouter returned an empty reply." }, { status: 502 });
    }
    return Response.json({ ok: true, reply });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not reach OpenRouter.";
    return Response.json({ ok: false, error: message }, { status: 502 });
  }
}
