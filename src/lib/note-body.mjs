const MAX_NOTE_LENGTH = 500;

export function validateNoteBody(input) {
  if (typeof input !== "string") {
    return { ok: false, error: "Note text is required." };
  }

  const body = input.trim();
  if (!body) {
    return { ok: false, error: "Write a note before saving." };
  }
  if (body.length > MAX_NOTE_LENGTH) {
    return { ok: false, error: "Notes are limited to 500 characters." };
  }

  return { ok: true, body };
}
