import { connection } from "next/server";

type OpenRouterModel = {
  id?: string;
  name?: string;
};

export async function GET() {
  await connection();
  try {
    const response = await fetch("https://openrouter.ai/api/v1/models", {
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    if (!response.ok) {
      return Response.json(
        { ok: false, error: `OpenRouter returned ${response.status}.` },
        { status: 502 },
      );
    }

    const payload = (await response.json()) as { data?: OpenRouterModel[] };
    const models = Array.isArray(payload.data) ? payload.data : [];
    return Response.json({
      ok: true,
      count: models.length,
      sample: models.slice(0, 3).map((model) => ({
        id: model.id ?? "",
        name: model.name ?? model.id ?? "",
      })),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not reach OpenRouter.";
    return Response.json({ ok: false, error: message }, { status: 502 });
  }
}
