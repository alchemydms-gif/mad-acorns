"use client";

import { useEffect, useState } from "react";

type Note = {
  id: string;
  body: string;
  created_at: string;
};

type ModelsResponse = {
  ok: boolean;
  count?: number;
  sample?: { id: string; name: string }[];
  error?: string;
};

export function Board() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [noteBody, setNoteBody] = useState("");
  const [noteError, setNoteError] = useState("");
  const [noteStatus, setNoteStatus] = useState("Loading notes…");
  const [saving, setSaving] = useState(false);

  const [models, setModels] = useState<ModelsResponse | null>(null);
  const [prompt, setPrompt] = useState("");
  const [reply, setReply] = useState("");
  const [chatError, setChatError] = useState("");
  const [asking, setAsking] = useState(false);

  async function loadNotes() {
    const response = await fetch("/api/notes", { cache: "no-store" });
    const payload = (await response.json()) as { ok: boolean; notes?: Note[]; error?: string };
    if (!response.ok || !payload.ok) {
      setNoteStatus(payload.error || "Could not load notes.");
      return;
    }
    setNotes(payload.notes ?? []);
    setNoteStatus("");
  }

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await loadNotes();
      } catch {
        if (!cancelled) setNoteStatus("Could not load notes.");
      }
      try {
        const response = await fetch("/api/openrouter/models", { cache: "no-store" });
        const payload = (await response.json()) as ModelsResponse;
        if (!cancelled) setModels(payload);
      } catch {
        if (!cancelled) setModels({ ok: false, error: "Could not reach OpenRouter." });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function onSaveNote(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setNoteError("");
    try {
      const response = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: noteBody }),
      });
      const payload = (await response.json()) as { ok: boolean; error?: string };
      if (!response.ok || !payload.ok) {
        setNoteError(payload.error || "Could not save the note.");
        return;
      }
      setNoteBody("");
      await loadNotes();
    } catch {
      setNoteError("Could not save the note.");
    } finally {
      setSaving(false);
    }
  }

  async function onAsk(event: React.FormEvent) {
    event.preventDefault();
    setAsking(true);
    setChatError("");
    setReply("");
    try {
      const response = await fetch("/api/openrouter/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt }),
      });
      const payload = (await response.json()) as { ok: boolean; reply?: string; error?: string };
      if (!response.ok || !payload.ok) {
        setChatError(payload.error || "OpenRouter did not answer.");
        return;
      }
      setReply(payload.reply ?? "");
    } catch {
      setChatError("Could not reach OpenRouter.");
    } finally {
      setAsking(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-10 px-6 py-12">
      <header className="flex flex-col gap-2">
        <p className="text-sm font-medium uppercase tracking-wide text-zinc-500">Mad Acorns</p>
        <h1 className="text-3xl font-semibold tracking-tight">Notes, stored locally</h1>
        <p className="max-w-2xl text-zinc-600 dark:text-zinc-400">
          Save a note in the local Supabase database, then check that this app can reach OpenRouter.
        </p>
      </header>

      <section className="flex flex-col gap-4 rounded-2xl border border-zinc-200 p-5 dark:border-zinc-800">
        <h2 className="text-lg font-semibold">New note</h2>
        <form className="flex flex-col gap-3" onSubmit={onSaveNote}>
          <label className="flex flex-col gap-2 text-sm font-medium" htmlFor="note-body">
            Note
            <textarea
              id="note-body"
              name="body"
              value={noteBody}
              onChange={(event) => setNoteBody(event.target.value)}
              rows={3}
              maxLength={500}
              placeholder="Plant a thought"
              className="rounded-xl border border-zinc-300 bg-transparent px-3 py-2 font-normal dark:border-zinc-700"
            />
          </label>
          <button
            type="submit"
            disabled={saving}
            className="self-start rounded-full bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900"
          >
            {saving ? "Saving…" : "Save note"}
          </button>
          {noteError ? <p className="text-sm text-red-600">{noteError}</p> : null}
        </form>
        <div className="flex flex-col gap-3">
          <h3 className="text-sm font-medium text-zinc-500">Saved notes</h3>
          {noteStatus ? <p className="text-sm">{noteStatus}</p> : null}
          <ul className="flex flex-col gap-2">
            {notes.map((note) => (
              <li key={note.id} className="rounded-xl bg-zinc-50 px-3 py-2 text-sm dark:bg-zinc-900">
                {note.body}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="flex flex-col gap-4 rounded-2xl border border-zinc-200 p-5 dark:border-zinc-800">
        <h2 className="text-lg font-semibold">OpenRouter</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {models == null
            ? "Checking openrouter.ai…"
            : models.ok
              ? `Reached openrouter.ai. ${models.count ?? 0} models are listed.`
              : models.error}
        </p>
        {models?.sample && models.sample.length > 0 ? (
          <ul className="flex flex-col gap-1 text-sm">
            {models.sample.map((model) => (
              <li key={model.id}>{model.name}</li>
            ))}
          </ul>
        ) : null}
        <form className="flex flex-col gap-3" onSubmit={onAsk}>
          <label className="flex flex-col gap-2 text-sm font-medium" htmlFor="prompt">
            Ask a model
            <textarea
              id="prompt"
              name="prompt"
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              rows={3}
              maxLength={1000}
              placeholder="Say hello in one sentence"
              className="rounded-xl border border-zinc-300 bg-transparent px-3 py-2 font-normal dark:border-zinc-700"
            />
          </label>
          <button
            type="submit"
            disabled={asking}
            className="self-start rounded-full bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900"
          >
            {asking ? "Asking…" : "Send"}
          </button>
          {chatError ? <p className="text-sm text-red-600">{chatError}</p> : null}
          {reply ? <p className="text-sm">{reply}</p> : null}
        </form>
      </section>
    </main>
  );
}
