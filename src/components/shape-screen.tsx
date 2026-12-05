"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { shapeAction } from "@/app/shape/actions";
import {
  CALLS_TO_ACTION,
  GOALS,
  LOOKS,
  LATER_POST_TYPE,
  POST_TYPES,
  SHAPE_STEPS,
  addCustomTone,
  toggleTone,
  type CreativeBrief,
  type ShapeAnswers,
  type ShapeStep,
} from "@/lib/brief-schema";
import { DEFAULT_TONES } from "@/lib/handles";
import { BRIEF_LATER_MESSAGE, QUESTIONS, VERSION_COST_NOTE, stepLabel, type ShapeActionResult } from "@/lib/brief-view";
import { photoFileProblem } from "@/lib/post-inputs";

const control = "w-full rounded-[10px] border border-line bg-bg px-3 py-[11px] text-base text-ink";
const button =
  "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-[10px] border border-line bg-bg px-[18px] py-2.5 font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-50";
const primary = `${button} border-oak bg-oak text-on-oak`;
const small = "min-h-9 px-3 py-1.5 text-sm";
const ghost = "inline-flex min-h-9 cursor-pointer items-center justify-center rounded-[10px] px-3 py-1.5 text-sm font-semibold text-oak disabled:cursor-not-allowed disabled:opacity-50";

function LaterTag() {
  return (
    <span aria-hidden="true" className="ml-1.5 rounded-full bg-acorn-bg px-2 py-0.5 text-xs font-semibold text-acorn">
      Later
    </span>
  );
}

function chipClass(on: boolean, disabled = false) {
  return `inline-flex min-h-11 items-center rounded-full border px-4 py-2 font-medium ${
    disabled ? "cursor-not-allowed border-line opacity-55" : "cursor-pointer"
  } ${on ? "border-oak bg-leaf shadow-[inset_0_0_0_1px_var(--color-oak)]" : "border-line bg-bg"}`;
}

function Tag({ children }: { children: string }) {
  return <span className="ml-1.5 rounded-full bg-acorn-bg px-2 py-0.5 text-xs font-semibold text-acorn">{children}</span>;
}

export function ShapeScreen({
  workspaceId,
  updatedAt,
  step,
  version,
  idea,
  handles,
  answers,
  brief,
}: {
  workspaceId: string;
  updatedAt: string;
  step: ShapeStep | "saved";
  version: number;
  idea: { title: string; hook: string };
  handles: readonly { id: string; name: string; platform: string; defaultTones: readonly string[] }[];
  answers: ShapeAnswers;
  brief: CreativeBrief | null;
}) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  function onResult(result: ShapeActionResult) {
    if (result.redirectTo) {
      router.push(result.redirectTo);
      return;
    }
    setError(result.error ?? "");
    setNotice(result.notice ?? "");
  }

  return (
    <main className="mx-auto w-full max-w-[720px] px-[max(1rem,3vw)] pt-8 pb-16">
      {error ? (
        <p role="alert" className="mb-4 text-sm text-danger">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="mb-4 text-sm text-muted">
          {notice}
        </p>
      ) : null}
      <Wizard
        key={`${updatedAt}:${step}:${version}:${answers.ownPhoto?.path ?? ""}`}
        workspaceId={workspaceId}
        step={step}
        idea={idea}
        handles={handles}
        initialAnswers={answers}
        brief={brief}
        onResult={onResult}
      />
    </main>
  );
}

function Wizard({
  workspaceId,
  step,
  idea,
  handles,
  initialAnswers,
  brief,
  onResult,
}: {
  workspaceId: string;
  step: ShapeStep | "saved";
  idea: { title: string; hook: string };
  handles: readonly { id: string; name: string; platform: string; defaultTones: readonly string[] }[];
  initialAnswers: ShapeAnswers;
  brief: CreativeBrief | null;
  onResult: (result: ShapeActionResult) => void;
}) {
  const [answers, setAnswers] = useState(initialAnswers);
  const [custom, setCustom] = useState("");
  const [toneError, setToneError] = useState("");
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState("");
  const defaults = new Set(handles.filter((handle) => answers.handleIds.includes(handle.id)).flatMap((handle) => handle.defaultTones));
  const customTones = answers.tones.filter((tone) => !(DEFAULT_TONES as readonly string[]).includes(tone));

  function form(intent: string) {
    const body = new FormData();
    body.set("workspaceId", workspaceId);
    body.set("intent", intent);
    body.set("answers", JSON.stringify(answers));
    return body;
  }

  function run(intent: string, task: () => Promise<ShapeActionResult>) {
    setBusy(intent);
    setToneError("");
    start(async () => {
      const result = await task();
      setBusy("");
      onResult(result);
    });
  }

  if (step === "saved") {
    return (
      <Saved
        brief={brief}
        pending={pending}
        onRevise={() => run("revise", () => shapeAction(form("revise")))}
      />
    );
  }

  const question = QUESTIONS[step];
  const index = SHAPE_STEPS.indexOf(step);

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl bg-leaf px-4 py-3">
        <span className="text-sm text-muted">Your idea</span>
        <b>{idea.title}</b>
        <span className="font-display text-xl font-semibold">&ldquo;{idea.hook}&rdquo;</span>
        <button type="button" className={ghost} disabled={pending} onClick={() => run("leave", () => shapeAction(form("leave")))}>
          Change
        </button>
      </div>
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm text-muted">{stepLabel(step)}</span>
        <button type="button" className={ghost} disabled={pending} onClick={() => run("compile", () => shapeAction(form("compile")))}>
          {busy === "compile" ? "Writing the brief…" : "Skip to the brief"}
        </button>
      </div>
      <div className="mt-2 mb-6 flex gap-1.5" aria-hidden="true">
        {SHAPE_STEPS.map((name, bar) => (
          <i key={name} className={`h-1.5 flex-1 rounded-full ${bar <= index ? "bg-oak" : "bg-line"}`} />
        ))}
      </div>
      <h1>{question.title}</h1>
      <p className="mt-2 mb-5 text-muted">{question.hint}</p>
      {step === "handles" ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Handles">
          {handles.map((handle) => {
            const on = answers.handleIds.includes(handle.id);
            return (
              <button
                key={handle.id}
                type="button"
                className={chipClass(on)}
                aria-pressed={on}
                onClick={() =>
                  setAnswers({
                    ...answers,
                    handleIds: on ? answers.handleIds.filter((id) => id !== handle.id) : [...answers.handleIds, handle.id],
                  })
                }
              >
                {handle.name} <span className="ml-1 text-sm text-muted">{handle.platform}</span>
              </button>
            );
          })}
          <button type="button" className={chipClass(false)} disabled={pending} onClick={() => run("add-handle", () => shapeAction(form("add-handle")))}>
            + Add a handle
          </button>
        </div>
      ) : null}
      {step === "tone" ? (
        <div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Tone">
            {[...DEFAULT_TONES, ...customTones].map((tone) => {
              const on = answers.tones.includes(tone);
              return (
                <button key={tone} type="button" className={chipClass(on)} aria-pressed={on} onClick={() => setAnswers(toggleTone(answers, tone))}>
                  {tone}
                  {defaults.has(tone) ? <Tag>Default</Tag> : null}
                </button>
              );
            })}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor="ct">
              Your own word
            </label>
            <input
              id="ct"
              value={custom}
              onChange={(event) => {
                setCustom(event.target.value);
                setToneError("");
              }}
              placeholder="Your own word, like dry or cheeky"
              className={`${control} min-w-[220px] flex-1`}
            />
            <button
              type="button"
              className={`${button} ${small}`}
              onClick={() => {
                const next = addCustomTone(answers, custom);
                setAnswers(next.answers);
                setToneError(next.error);
                if (!next.error) setCustom("");
              }}
            >
              Add
            </button>
          </div>
          {toneError ? (
            <p role="alert" className="mt-2 text-sm text-danger">
              {toneError}
            </p>
          ) : null}
        </div>
      ) : null}
      {step === "type" ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Post type">
          {POST_TYPES.map((option) => (
            <button
              key={option}
              type="button"
              className={chipClass(answers.postType === option)}
              aria-pressed={answers.postType === option}
              onClick={() => setAnswers({ ...answers, postType: option, postTypeSuggested: false })}
            >
              {option}
              {answers.postTypeSuggested && answers.postType === option ? <Tag>Suggested</Tag> : null}
            </button>
          ))}
          <button type="button" className={chipClass(false, true)} disabled>
            {LATER_POST_TYPE} <LaterTag />
          </button>
        </div>
      ) : null}
      {step === "look" ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Look">
          {LOOKS.map((option) => (
            <button
              key={option}
              type="button"
              className={chipClass(answers.look === option)}
              aria-pressed={answers.look === option}
              onClick={() => setAnswers({ ...answers, look: option, lookSuggested: false })}
            >
              {option}
              {answers.lookSuggested && answers.look === option ? <Tag>Suggested</Tag> : null}
            </button>
          ))}
        </div>
      ) : null}
      {step === "details" ? (
        <Details answers={answers} setAnswers={setAnswers} pending={pending} run={run} form={form} onResult={onResult} />
      ) : null}
      <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
        <button type="button" className={button} disabled={pending} onClick={() => run("back", () => shapeAction(form("back")))}>
          Back
        </button>
        <div className="flex flex-wrap gap-2">
          {question.suggest ? (
            <button type="button" className={ghost} disabled={pending} onClick={() => run("suggest", () => shapeAction(form("suggest")))}>
              Suggest for me
            </button>
          ) : null}
          <button type="button" className={primary} disabled={pending} onClick={() => run("next", () => shapeAction(form("next")))}>
            {busy === "next" && step === "details" ? "Writing the brief…" : step === "details" ? "See the brief" : "Next"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Details({
  answers,
  setAnswers,
  pending,
  run,
  form,
  onResult,
}: {
  answers: ShapeAnswers;
  setAnswers: (answers: ShapeAnswers) => void;
  pending: boolean;
  run: (intent: string, task: () => Promise<ShapeActionResult>) => void;
  form: (intent: string) => FormData;
  onResult: (result: ShapeActionResult) => void;
}) {
  function toggle(field: "goal" | "callToAction", value: string) {
    setAnswers({ ...answers, [field]: answers[field] === value ? "" : value });
  }

  return (
    <div className="grid gap-5">
      <div>
        <span className="text-sm font-semibold" id="goal-label">
          Goal
        </span>
        <div className="mt-2 flex flex-wrap gap-2" role="group" aria-labelledby="goal-label">
          {GOALS.map((goal) => (
            <button key={goal} type="button" className={chipClass(answers.goal === goal)} aria-pressed={answers.goal === goal} onClick={() => toggle("goal", goal)}>
              {goal}
            </button>
          ))}
        </div>
      </div>
      <div>
        <label className="text-sm font-semibold" htmlFor="tk">
          The one thing people should take away
        </label>
        <input
          id="tk"
          value={answers.takeaway}
          maxLength={280}
          onChange={(event) => setAnswers({ ...answers, takeaway: event.target.value })}
          placeholder="Leave blank and the idea decides"
          className={`${control} mt-2`}
        />
      </div>
      <div>
        <label className="text-sm font-semibold" htmlFor="must">
          Must-include facts, offer, link or hashtags
        </label>
        <input id="must" value={answers.mustInclude} maxLength={280} onChange={(event) => setAnswers({ ...answers, mustInclude: event.target.value })} className={`${control} mt-2`} />
      </div>
      <div>
        <span className="text-sm font-semibold" id="cta-label">
          Call to action
        </span>
        <div className="mt-2 flex flex-wrap gap-2" role="group" aria-labelledby="cta-label">
          {CALLS_TO_ACTION.map((call) => (
            <button
              key={call}
              type="button"
              className={chipClass(answers.callToAction === call)}
              aria-pressed={answers.callToAction === call}
              onClick={() => toggle("callToAction", call)}
            >
              {call}
            </button>
          ))}
        </div>
      </div>
      <div>
        <label className="text-sm font-semibold" htmlFor="when">
          Timing or occasion
        </label>
        <input
          id="when"
          value={answers.timing}
          maxLength={280}
          onChange={(event) => setAnswers({ ...answers, timing: event.target.value })}
          placeholder="For example: game day, Mother's Day, this weekend"
          className={`${control} mt-2`}
        />
      </div>
      <div>
        <label className="text-sm font-semibold" htmlFor="photo">
          Use your own photo
        </label>
        <input
          id="photo"
          type="file"
          accept="image/png,image/jpeg,image/webp"
          disabled={pending}
          className="mt-2 block w-full text-sm"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            const problem = photoFileProblem(file.type, file.size);
            if (problem) {
              onResult({ error: problem });
              return;
            }
            const body = form("photo");
            body.set("photo", file);
            run("photo", () => shapeAction(body));
          }}
        />
        {answers.ownPhoto ? <p className="mt-2 text-sm">Using {answers.ownPhoto.fileName}</p> : null}
      </div>
      <div>
        <span className="text-sm font-semibold" id="versions-label">
          How many versions?
        </span>
        <div className="mt-2 flex flex-wrap items-center gap-3" role="group" aria-labelledby="versions-label">
          <button
            type="button"
            className={`${button} ${small}`}
            aria-label="Fewer"
            onClick={() => setAnswers({ ...answers, variations: Math.max(1, answers.variations - 1) })}
          >
            −
          </button>
          <b className="min-w-[2ch] text-center">{answers.variations}</b>
          <button
            type="button"
            className={`${button} ${small}`}
            aria-label="More"
            onClick={() => setAnswers({ ...answers, variations: Math.min(5, answers.variations + 1) })}
          >
            +
          </button>
          <span className="text-sm text-muted">{VERSION_COST_NOTE}</span>
        </div>
      </div>
    </div>
  );
}

function Saved({ brief, pending, onRevise }: { brief: CreativeBrief | null; pending: boolean; onRevise: () => void }) {
  if (!brief) return <p role="alert">The saved brief didn&apos;t load. Go back and try again.</p>;
  const versions = `${brief.variations} version${brief.variations === 1 ? "" : "s"}`;
  return (
    <div>
      <h1>Brief saved</h1>
      <p id="brief-later" className="mt-2 text-muted">
        {BRIEF_LATER_MESSAGE}
      </p>
      <button type="button" className={`${button} mt-4`} disabled aria-describedby="brief-later">
        Check the brief <LaterTag />
      </button>
      <button type="button" className={`${ghost} mt-3 ml-2`} disabled={pending} onClick={onRevise}>
        Back to the questions
      </button>
      <h2 className="mt-8 text-lg">Saved for the brief</h2>
      <dl className="mt-3 grid gap-3">
        <Field label="Idea" value={`${brief.idea.title}. “${brief.idea.hook}”`} />
        <Field label="Tone" value={brief.tones.join(", ")} />
        <Field label="Post type" value={brief.postType} />
        <Field label="Look" value={brief.look} />
        <Field label="Goal" value={brief.goal} />
        <Field label="Takeaway" value={brief.takeaway} />
        <Field label="Must include" value={brief.mustInclude} />
        <Field label="Call to action" value={brief.callToAction} />
        <Field label="Timing" value={brief.timing} />
        <Field label="Your photo" value={brief.ownPhoto?.fileName ?? ""} />
        <Field label="Versions" value={versions} />
        {brief.handles.length > 0 ? (
          <div>
            <dt className="text-sm font-semibold">Handles</dt>
            {brief.handles.map((handle) => (
              <dd key={handle.id} className="mt-1 text-sm">
                <b>
                  {handle.name} · {handle.platform}
                </b>
                <br />
                {handle.learnedStyle}
                {handle.wordsToAvoid.length > 0 ? ` Avoid: ${handle.wordsToAvoid.join(", ")}.` : ""}
              </dd>
            ))}
          </div>
        ) : null}
      </dl>
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  if (!value) return null;
  return (
    <div>
      <dt className="text-sm font-semibold">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
