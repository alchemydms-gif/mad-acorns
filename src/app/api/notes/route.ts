import { connection } from "next/server";
import { validateNoteBody } from "@/lib/note-body.mjs";
import { createSupabaseServerClient } from "@/lib/supabase";

type NoteRow = {
  id: string;
  body: string;
  created_at: string;
};

export async function GET() {
  await connection();
  try {
    const supabase = createSupabaseServerClient();
    const { data, error } = await supabase
      .from("notes")
      .select("id, body, created_at")
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) {
      return Response.json({ ok: false, error: error.message }, { status: 502 });
    }

    return Response.json({ ok: true, notes: (data ?? []) as NoteRow[] });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not load notes.";
    return Response.json({ ok: false, error: message }, { status: 503 });
  }
}

export async function POST(request: Request) {
  await connection();
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ ok: false, error: "Send a JSON body." }, { status: 400 });
  }

  const candidate =
    payload && typeof payload === "object" && "body" in payload
      ? (payload as { body: unknown }).body
      : undefined;
  const validated = validateNoteBody(candidate);
  if (!validated.ok) {
    return Response.json({ ok: false, error: validated.error }, { status: 400 });
  }

  try {
    const supabase = createSupabaseServerClient();
    const { data, error } = await supabase
      .from("notes")
      .insert({ body: validated.body })
      .select("id, body, created_at")
      .single();

    if (error) {
      return Response.json({ ok: false, error: error.message }, { status: 502 });
    }

    return Response.json({ ok: true, note: data as NoteRow }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not save the note.";
    return Response.json({ ok: false, error: message }, { status: 503 });
  }
}
