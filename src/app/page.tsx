import { Suspense } from "react";
import { Board } from "./board";
import { SignedIn } from "./signed-in";

export default function Home() {
  return (
    <>
      <Suspense fallback={<p className="px-6 py-12 text-sm text-zinc-500">Loading your workspace…</p>}>
        <SignedIn />
      </Suspense>
      <Board />
    </>
  );
}
