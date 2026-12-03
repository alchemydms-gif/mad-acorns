export function planInvite({ workspaceId, workspaceName, role }) {
  const id = typeof workspaceId === "string" ? workspaceId.trim() : "";
  const name = typeof workspaceName === "string" ? workspaceName.trim() : "";
  if (id && name) {
    return { ok: false, error: "Choose a new workspace or an existing one, not both." };
  }
  if (!id && !name) {
    return { ok: false, error: "Pass a workspace name, or the id of a workspace to join." };
  }
  if (id) {
    const memberRole = role || "member";
    if (memberRole !== "owner" && memberRole !== "member") {
      return { ok: false, error: "Role must be owner or member." };
    }
    return { ok: true, workspaceId: id, workspaceName: null, role: memberRole };
  }
  if (name.length > 80) {
    return { ok: false, error: "Workspace names can be at most 80 characters." };
  }
  return { ok: true, workspaceId: null, workspaceName: name, role: "owner" };
}
