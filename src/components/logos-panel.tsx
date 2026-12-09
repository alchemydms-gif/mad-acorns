"use client";

import { useActionState, useRef, useState, useTransition, type FormEvent } from "react";
import { LocalPhotoThumbnail } from "@/components/photo-thumbnail";
import {
  addLogoAction,
  removeLogoAction,
  removeLogoVariantAction,
  renameLogoAction,
  replaceLogoFileAction,
  saveHandleLogoAction,
  type LogoActionState,
} from "@/app/handles/logo-actions";
import type { Handle } from "@/lib/handles";
import {
  LOGO_CORNER_LABELS,
  LOGO_CORNERS,
  LOGO_MARGIN_MAX,
  LOGO_MARGIN_MIN,
  LOGO_MAX_BYTES,
  LOGO_NAME_EMPTY,
  LOGO_SIZE_MAX,
  LOGO_SIZE_MESSAGE,
  LOGO_SIZE_MIN,
  logoDeleteWarning,
  type LogoCorner,
} from "@/lib/logo-copy";

export type LogoPreview = {
  id: string;
  name: string;
  mainUrl: string | null;
  lightUrl: string | null;
  darkUrl: string | null;
  usedBy: { id: string; name: string }[];
};

const control = "w-full rounded-[10px] border border-line bg-bg px-3 py-[11px] text-base text-ink";
const button =
  "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-[10px] border border-line bg-bg px-[18px] py-2.5 font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-50";
const primary = `${button} border-oak bg-oak text-on-oak`;
const small = "min-h-9 px-3 py-1.5 text-sm";
const ghost =
  "inline-flex min-h-9 cursor-pointer items-center justify-center rounded-[10px] px-3 py-1.5 text-sm font-semibold text-oak";

function Alert({ message }: { message: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-sm text-danger">
      {message}
    </p>
  );
}

function fileProblem(file: File): string | null {
  if (file.size < 1) return "Choose a logo file first.";
  if (file.size > LOGO_MAX_BYTES) return LOGO_SIZE_MESSAGE;
  return null;
}

function LogoPicture({ url, name }: { url: string | null; name: string }) {
  if (!url) return <p className="text-sm text-muted">Couldn&apos;t show this file. Try again.</p>;
  return (
    // Signed URLs expire. The image optimizer must not rewrite them.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt={name} title={name} className="size-20 rounded-[10px] border border-line bg-panel object-contain" />
  );
}

function LogoCard({ workspaceId, logo }: { workspaceId: string; logo: LogoPreview }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const warning = logoDeleteWarning(
    logo.name,
    logo.usedBy.map((handle) => handle.name),
  );

  function send(action: (formData: FormData) => Promise<LogoActionState>, extra: Record<string, string>, file?: File) {
    const problem = file ? fileProblem(file) : null;
    if (problem) {
      setError(problem);
      return;
    }
    const body = new FormData();
    body.set("workspaceId", workspaceId);
    body.set("logoId", logo.id);
    for (const [key, value] of Object.entries(extra)) body.set(key, value);
    if (file) body.set("file", file);
    setError("");
    start(async () => {
      const result = await action(body);
      if (result.error) setError(result.error);
      else dialogRef.current?.close();
    });
  }

  return (
    <li className="grid gap-4 rounded-[14px] border border-line bg-bg p-4">
      <div className="flex flex-wrap items-start gap-4">
        <LogoPicture url={logo.mainUrl} name={logo.name} />
        <form
          className="grid min-w-[12rem] flex-1 gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const name = String(new FormData(event.currentTarget).get("name") ?? "");
            if (!name.trim()) {
              setError(LOGO_NAME_EMPTY);
              return;
            }
            send(renameLogoAction, { name });
          }}
        >
          <label className="text-sm font-semibold" htmlFor={`logo-name-${logo.id}`}>
            Name
          </label>
          <input id={`logo-name-${logo.id}`} name="name" defaultValue={logo.name} className={control} />
          <div>
            <button type="submit" className={`${button} ${small}`} disabled={pending}>
              Rename
            </button>
          </div>
        </form>
      </div>

      <VersionRow
        logoId={logo.id}
        role="main"
        title="Main file"
        help="The file used unless a light or dark version fits the picture better."
        url={logo.mainUrl}
        showPicture={false}
        pending={pending}
        onFile={(file) => send(replaceLogoFileAction, { role: "main" }, file)}
      />
      <VersionRow
        logoId={logo.id}
        role="light"
        title="Light version"
        help="Optional. For a dark picture, where a dark logo would disappear."
        url={logo.lightUrl}
        pending={pending}
        onFile={(file) => send(replaceLogoFileAction, { role: "light" }, file)}
        onRemove={logo.lightUrl ? () => send(removeLogoVariantAction, { role: "light" }) : undefined}
      />
      <VersionRow
        logoId={logo.id}
        role="dark"
        title="Dark version"
        help="Optional. For a light picture, where a light logo would disappear."
        url={logo.darkUrl}
        pending={pending}
        onFile={(file) => send(replaceLogoFileAction, { role: "dark" }, file)}
        onRemove={logo.darkUrl ? () => send(removeLogoVariantAction, { role: "dark" }) : undefined}
      />

      <div>
        <button
          type="button"
          className={`${button} ${small} border-danger text-danger`}
          disabled={pending}
          onClick={() => dialogRef.current?.showModal()}
        >
          Remove {logo.name}
        </button>
      </div>
      <Alert message={error} />

      <dialog
        ref={dialogRef}
        aria-labelledby={`remove-logo-${logo.id}`}
        className="m-auto w-[min(28rem,calc(100%-2rem))] rounded-[14px] border border-line bg-bg p-5 text-ink shadow-[0_6px_24px_rgba(0,0,0,0.25)] backdrop:bg-black/40"
      >
        <h3 id={`remove-logo-${logo.id}`} className="text-[22px] font-semibold">
          Remove {logo.name}?
        </h3>
        <p className="mt-2 text-sm text-muted">{warning}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            className={`${button} ${small} border-danger text-danger`}
            disabled={pending}
            onClick={() => send(removeLogoAction, {})}
          >
            {pending ? "Removing…" : "Remove logo"}
          </button>
          <button type="button" className={`${button} ${small}`} onClick={() => dialogRef.current?.close()}>
            Cancel
          </button>
        </div>
      </dialog>
    </li>
  );
}

function VersionRow({
  logoId,
  role,
  title,
  help,
  url,
  showPicture = true,
  pending,
  onFile,
  onRemove,
}: {
  logoId: string;
  role: "main" | "light" | "dark";
  title: string;
  help: string;
  url: string | null;
  showPicture?: boolean;
  pending: boolean;
  onFile: (file: File) => void;
  onRemove?: () => void;
}) {
  const inputId = `logo-${role}-${logoId}`;
  const choose = url ? `Replace ${title.toLowerCase()}` : `Add ${title.toLowerCase()}`;
  const [localFile, setLocalFile] = useState<File | null>(null);
  const [seenPending, setSeenPending] = useState(pending);
  if (pending !== seenPending) {
    setSeenPending(pending);
    if (!pending) setLocalFile(null);
  }
  return (
    <div className="grid gap-2">
      <h4 className="text-sm font-semibold">{title}</h4>
      <p className="text-sm text-muted">{help}</p>
      {showPicture ? (
        localFile ? (
          <LocalPhotoThumbnail file={localFile} />
        ) : url ? (
          <LogoPicture url={url} name={title} />
        ) : (
          <p className="text-sm text-muted">Not added yet.</p>
        )
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <label className={`${button} ${small}`} htmlFor={inputId}>
          {choose}
        </label>
        <input
          id={inputId}
          type="file"
          accept="image/png,image/svg+xml,.png,.svg"
          className="sr-only"
          disabled={pending}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            setLocalFile(file);
            onFile(file);
          }}
        />
        {onRemove ? (
          <button type="button" className={ghost} disabled={pending} onClick={onRemove}>
            Remove {title.toLowerCase()}
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function HandleLogoForm({
  workspaceId,
  handle,
  logos,
}: {
  workspaceId: string;
  handle: Handle;
  logos: readonly LogoPreview[];
}) {
  const [state, action, pending] = useActionState(saveHandleLogoAction, {} as LogoActionState);
  const knownLogo = logos.some((logo) => logo.id === handle.defaultLogoId) ? (handle.defaultLogoId ?? "") : "";
  const [logoId, setLogoId] = useState(knownLogo);
  const [seenLogo, setSeenLogo] = useState(knownLogo);
  if (knownLogo !== seenLogo) {
    setSeenLogo(knownLogo);
    setLogoId(knownLogo);
  }
  const [corner, setCorner] = useState<LogoCorner>(handle.logoCorner);
  const [size, setSize] = useState(String(handle.logoSizePercent));
  const [margin, setMargin] = useState(String(handle.logoMarginPercent));
  return (
    <form action={action} aria-label="Usual logo" className="grid gap-4 border-t border-line pt-3">
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <input type="hidden" name="handleId" value={handle.id} />
      <div className="grid gap-1">
        <h3 className="text-[17px] font-semibold">
          Usual logo <span className="text-sm font-normal text-muted">(optional)</span>
        </h3>
        <p className="text-sm text-muted">
          The starting choice for this handle&apos;s pictures. Bottom right, about 12% of the width, with a small
          gap, unless you pick something else. A handle can have no logo. The logo is not drawn on pictures yet.
        </p>
      </div>
      <div className="grid gap-1.5">
        <label className="text-sm font-semibold" htmlFor="usual-logo">
          Logo
        </label>
        <select
          id="usual-logo"
          name="logoId"
          value={logoId}
          onChange={(event) => setLogoId(event.target.value)}
          className={control}
        >
          <option value="">No logo</option>
          {logos.map((logo) => (
            <option key={logo.id} value={logo.id}>
              {logo.name}
            </option>
          ))}
        </select>
        {logos.length === 0 ? <p className="text-sm text-muted">Add one in Logos below when you have a file.</p> : null}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="grid gap-1.5">
          <label className="text-sm font-semibold" htmlFor="logo-corner">
            Corner
          </label>
          <select
            id="logo-corner"
            name="corner"
            value={corner}
            onChange={(event) => setCorner(event.target.value as LogoCorner)}
            className={control}
          >
            {LOGO_CORNERS.map((value) => (
              <option key={value} value={value}>
                {LOGO_CORNER_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-1.5">
          <label className="text-sm font-semibold" htmlFor="logo-size">
            Size
          </label>
          <input
            id="logo-size"
            name="size"
            type="number"
            inputMode="numeric"
            min={LOGO_SIZE_MIN}
            max={LOGO_SIZE_MAX}
            step={1}
            value={size}
            onChange={(event) => setSize(event.target.value)}
            className={control}
          />
          <p className="text-sm text-muted">Percent of the picture width.</p>
        </div>
        <div className="grid gap-1.5">
          <label className="text-sm font-semibold" htmlFor="logo-margin">
            Gap from the edge
          </label>
          <input
            id="logo-margin"
            name="margin"
            type="number"
            inputMode="numeric"
            min={LOGO_MARGIN_MIN}
            max={LOGO_MARGIN_MAX}
            step={1}
            value={margin}
            onChange={(event) => setMargin(event.target.value)}
            className={control}
          />
          <p className="text-sm text-muted">Percent of the picture width.</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className={`${primary} ${small}`} disabled={pending}>
          {pending ? "Saving…" : "Save logo choice"}
        </button>
        {state.saved ? (
          <p role="status" className="text-sm text-oak">
            Saved.
          </p>
        ) : null}
      </div>
      <Alert message={state.error ?? ""} />
    </form>
  );
}

export function LogosSection({
  workspaceId,
  workspaceName,
  logos,
  logoError,
}: {
  workspaceId: string;
  workspaceName: string;
  logos: readonly LogoPreview[];
  logoError: string;
}) {
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  function clearLogoFile() {
    setLogoFile(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  function onAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = new FormData(form);
    const name = String(body.get("name") ?? "");
    const file = logoFile ?? body.get("file");
    if (!name.trim()) {
      setError(LOGO_NAME_EMPTY);
      return;
    }
    if (!(file instanceof File) || file.size < 1) {
      setError("Choose a logo file first.");
      return;
    }
    if (logoFile) body.set("file", logoFile);
    const problem = fileProblem(file);
    if (problem) {
      setError(problem);
      return;
    }
    setError("");
    start(async () => {
      const result = await addLogoAction(body);
      if (result.error) setError(result.error);
      else {
        form.reset();
        clearLogoFile();
      }
    });
  }

  return (
    <section aria-labelledby="logos-heading" className="mt-10 grid gap-4">
      <div className="grid gap-2">
        <h2 id="logos-heading">Logos</h2>
        <p className="text-muted">
          Logos for everyone in {workspaceName}. A handle can use one as its usual logo, or have none. Nothing
          here is posted.
        </p>
        <p className="text-sm text-muted">
          PNG or SVG, up to 4 MB. A see-through background works best. An SVG is turned into a PNG, and the SVG
          file is not kept.
        </p>
      </div>
      <Alert message={logoError} />
      <form aria-label="Add a logo" onSubmit={onAdd} className="grid gap-4 rounded-[14px] bg-panel p-5">
        <input type="hidden" name="workspaceId" value={workspaceId} />
        <div className="grid gap-1.5">
          <label className="text-sm font-semibold" htmlFor="new-logo-name">
            Logo name
          </label>
          <input id="new-logo-name" name="name" type="text" placeholder="For example: Garden mark" className={control} />
        </div>
        <div className="grid gap-1.5">
          <label className="text-sm font-semibold" htmlFor="new-logo-file">
            PNG or SVG file
          </label>
          <input
            ref={fileRef}
            id="new-logo-file"
            name="file"
            type="file"
            accept="image/png,image/svg+xml,.png,.svg"
            className="sr-only"
            onChange={(event) => setLogoFile(event.target.files?.[0] ?? null)}
          />
          <label htmlFor="new-logo-file" className={`${button} ${small} w-fit`}>
            Choose a file
          </label>
          {logoFile ? (
            <LocalPhotoThumbnail file={logoFile} onRemove={clearLogoFile} />
          ) : null}
        </div>
        <div>
          <button type="submit" className={`${primary} ${small}`} disabled={pending}>
            {pending ? "Adding…" : "Add logo"}
          </button>
        </div>
        <Alert message={error} />
      </form>
      {logos.length === 0 ? (
        <p className="text-sm text-muted">No logos yet. Add a PNG or an SVG when you have one.</p>
      ) : (
        <ul className="grid gap-4">
          {logos.map((logo) => (
            <LogoCard key={logo.id} workspaceId={workspaceId} logo={logo} />
          ))}
        </ul>
      )}
    </section>
  );
}
