import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Board } from "./board";
import { signOut } from "./sign-in/actions";
import { createClient } from "@/lib/supabase/server";

export async function SignedIn() {
  await connection();
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/sign-in");

  const memberships = await supabase
    .from("workspace_members")
    .select("workspace_id")
    .eq("user_id", data.user.id);
  const ids = memberships.data?.map((row) => row.workspace_id) ?? [];
  const rooms = ids.length
    ? await supabase.from("workspaces").select("id, name").in("id", ids).order("name")
    : { data: [] as { id: string; name: string }[] };

  return (
    <>
      <header className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-6 pt-12">
        <p className="text-sm font-medium uppercase tracking-wide text-zinc-500">Mad Acorns</p>
        <h1 className="text-3xl font-semibold tracking-tight">Your workspaces</h1>
        <p className="text-zinc-600 dark:text-zinc-400">Signed in as {data.user.email}</p>
        {rooms.data && rooms.data.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {rooms.data.map((room) => (
              <li key={room.id}>
                <h2 className="text-lg font-semibold">{room.name}</h2>
              </li>
            ))}
          </ul>
        ) : (
          <p>You&apos;re signed in, and you&apos;re not in a workspace yet.</p>
        )}
        <form action={signOut}>
          <button
            type="submit"
            className="self-start rounded-full border border-zinc-300 px-4 py-2 text-sm font-medium dark:border-zinc-700"
          >
            Sign out
          </button>
        </form>
      </header>
      <Board rooms={rooms.data ?? []} />
    </>
  );
}
