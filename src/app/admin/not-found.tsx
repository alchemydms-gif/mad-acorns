import Link from "next/link";

export default function AdminNotFound() {
  return (
    <main className="mx-auto flex w-full max-w-[1180px] flex-col gap-4 px-[max(1rem,3vw)] pt-8 pb-16">
      <h1>Page not found</h1>
      <p className="text-muted">This page isn&apos;t available.</p>
      <Link href="/" className="font-semibold text-oak">
        Back to New post
      </Link>
    </main>
  );
}
