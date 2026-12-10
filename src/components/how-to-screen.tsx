import Image from "next/image";
import { HOW_TO_TOPICS, howToPieces } from "@/lib/how-to";

function RichText({ text }: { text: string }) {
  return howToPieces(text).map((piece, index) =>
    piece.kind === "label" ? <strong key={index}>{piece.text}</strong> : <span key={index}>{piece.text}</span>,
  );
}

export function HowToScreen() {
  return (
    <main className="mx-auto w-full max-w-[720px] px-[max(1rem,3vw)] pt-8 pb-16">
      <h1>How-to</h1>
      <p className="mt-2 text-muted">
        Short steps for each part of MadAcorns. Tap a topic, or scroll. The pictures are from a practice account, not a
        real one. The site is{" "}
        <a href="https://www.madacorns.com" className="font-semibold text-oak">
          https://www.madacorns.com
        </a>
        .
      </p>
      <nav aria-label="Topics" className="mt-6">
        <ol className="grid gap-1">
          {HOW_TO_TOPICS.map((topic, index) => (
            <li key={topic.id}>
              <a
                href={`#${topic.id}`}
                className="inline-flex min-h-11 items-center rounded-lg px-2 font-semibold text-oak"
              >
                {index + 1}. {topic.title}
              </a>
            </li>
          ))}
        </ol>
      </nav>
      {HOW_TO_TOPICS.map((topic) => (
        <section key={topic.id} id={topic.id} aria-labelledby={`${topic.id}-title`} className="mt-10 scroll-mt-6">
          <h2 id={`${topic.id}-title`}>{topic.title}</h2>
          <ol className="mt-3 grid list-decimal gap-2 pl-5">
            {topic.steps.map((step) => (
              <li key={step} className="pl-1">
                <RichText text={step} />
              </li>
            ))}
          </ol>
          {topic.images.map((item) => (
            <figure key={item.src} className="mt-4">
              <Image
                src={item.src}
                alt={item.alt}
                width={item.width}
                height={item.height}
                loading="lazy"
                unoptimized
                className="h-auto w-full rounded-[14px] border border-line"
              />
              <figcaption className="mt-2 text-sm text-muted">{item.caption}</figcaption>
            </figure>
          ))}
        </section>
      ))}
    </main>
  );
}
