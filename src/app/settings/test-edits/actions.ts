"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import {
  editsUseFixture,
  imageFromBytes,
  loadTestEditPicture,
  runTestEdits,
  type TestEditTile,
} from "@/lib/test-edits";
import { TEST_EDITS_DENIED, noteProblem } from "@/lib/test-edits-view";
import { parseWorkspaceId } from "@/lib/workspace-choice";
import { viewerIsAdmin } from "@/lib/workspaces";

export type TestEditState = {
  error: string;
  tiles: TestEditTile[];
};

export async function runTestEditsAction(_prev: TestEditState, formData: FormData): Promise<TestEditState> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/sign-in");
  if (!(await viewerIsAdmin(supabase))) return { error: TEST_EDITS_DENIED, tiles: [] };

  const workspaceId = parseWorkspaceId(String(formData.get("workspaceId") ?? ""));
  if (!workspaceId) return { error: "Pick a workspace first.", tiles: [] };
  const member = await supabase
    .from("workspace_members")
    .select("workspace_id")
    .eq("workspace_id", workspaceId)
    .eq("user_id", data.user.id)
    .maybeSingle();
  if (member.error || !member.data) return { error: "You are not a member of that workspace.", tiles: [] };

  const note = String(formData.get("note") ?? "");
  const problem = noteProblem(note);
  if (problem) return { error: problem, tiles: [] };

  const file = formData.get("picture");
  let imageResult: { image: { mediaType: "image/png" | "image/jpeg" | "image/webp"; base64: string } } | { error: string };
  if (file instanceof File && file.size > 0) {
    imageResult = imageFromBytes(new Uint8Array(await file.arrayBuffer()), file.type);
  } else {
    imageResult = await loadTestEditPicture(supabase, workspaceId, String(formData.get("sourceId") ?? ""));
  }
  if ("error" in imageResult) return { error: imageResult.error, tiles: [] };

  return runTestEdits({
    isAdmin: true,
    workspaceId,
    userId: data.user.id,
    note,
    image: imageResult.image,
    logoCorners: "logoCorners" in imageResult && Array.isArray(imageResult.logoCorners) ? imageResult.logoCorners : [],
    hasAppText: "hasAppText" in imageResult && imageResult.hasAppText === true,
    fixture: editsUseFixture(),
  });
}
