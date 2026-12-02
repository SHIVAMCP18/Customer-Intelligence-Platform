"use server";

import { getAppUrl } from "@/lib/env";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const inviteSchema = z.object({
  orgId: z.string().uuid(),
  email: z.string().trim().email("Enter a valid email address"),
  role: z.enum(["admin", "member", "viewer"]),
});

export type CreateInviteState =
  | { error: string; link?: undefined }
  | { error?: undefined; link: string }
  | undefined;

export async function createInvite(
  _prevState: CreateInviteState,
  formData: FormData
): Promise<CreateInviteState> {
  const parsed = inviteSchema.safeParse({
    orgId: formData.get("orgId"),
    email: formData.get("email"),
    role: formData.get("role"),
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const supabase = await createClient();
  const email = parsed.data.email.toLowerCase();

  // Don't invite someone who is already in the workspace.
  const { data: existingMember } = await supabase
    .from("org_members")
    .select("user_id, profiles!inner(email)")
    .eq("org_id", parsed.data.orgId)
    .eq("status", "active")
    .ilike("profiles.email", email.replace(/[\\%_]/g, "\\$&"))
    .limit(1)
    .maybeSingle();
  if (existingMember) {
    return { error: `${parsed.data.email} is already a member of this workspace.` };
  }

  // Re-sharing is common ("I lost the link"): hand back the pending invite
  // instead of piling up duplicates that stay "pending" after one is used.
  const { data: pending } = await supabase
    .from("invites")
    .select("token")
    .eq("org_id", parsed.data.orgId)
    .eq("status", "pending")
    .ilike("email", email.replace(/[\\%_]/g, "\\$&"))
    .limit(1)
    .maybeSingle();
  if (pending) {
    const appUrl = await getAppUrl();
    return { link: `${appUrl}/invite/${pending.token}` };
  }

  const { data, error } = await supabase
    .from("invites")
    .insert({
      org_id: parsed.data.orgId,
      email,
      role: parsed.data.role,
    })
    .select("id, token")
    .single();

  if (error) {
    return { error: error.message };
  }

  await supabase.rpc("log_audit_event", {
    p_org_id: parsed.data.orgId,
    p_action: "invite.created",
    p_target_type: "invite",
    p_target_id: data.id,
    p_metadata: { email: parsed.data.email, role: parsed.data.role },
  });

  revalidatePath("/settings");
  const appUrl = await getAppUrl();
  return { link: `${appUrl}/invite/${data.token}` };
}

export async function revokeInvite(formData: FormData) {
  const inviteId = formData.get("inviteId");
  const orgId = formData.get("orgId");
  if (typeof inviteId !== "string" || typeof orgId !== "string") return;

  const supabase = await createClient();
  await supabase.from("invites").update({ status: "revoked" }).eq("id", inviteId);

  await supabase.rpc("log_audit_event", {
    p_org_id: orgId,
    p_action: "invite.revoked",
    p_target_type: "invite",
    p_target_id: inviteId,
  });

  revalidatePath("/settings");
}

const ROLES = ["admin", "member", "viewer"];

/**
 * Member changes are plain form actions, so a refusal can't be returned as
 * state; send the admin back to Settings with a readable message instead of
 * throwing (which would replace the page with the generic error screen).
 */
function memberChangeFailed(message: string): never {
  const code = /last admin/i.test(message) ? "last_admin" : "member_update_failed";
  redirect(`/settings?error=${code}`);
}

export async function updateMemberRole(formData: FormData) {
  const orgId = formData.get("orgId");
  const userId = formData.get("userId");
  const role = formData.get("role");
  if (
    typeof orgId !== "string" ||
    typeof userId !== "string" ||
    typeof role !== "string" ||
    !ROLES.includes(role)
  )
    return;

  const supabase = await createClient();
  const { error } = await supabase
    .from("org_members")
    .update({ role })
    .eq("org_id", orgId)
    .eq("user_id", userId);

  // Surfaces the last-admin-protection trigger (and any other DB-level
  // rejection) as a visible error instead of a silent no-op that just
  // reverts on the next render with no explanation.
  if (error) throw new Error(error.message);

  await supabase.rpc("log_audit_event", {
    p_org_id: orgId,
    p_action: "member.role_changed",
    p_target_type: "org_member",
    p_target_id: userId,
    p_metadata: { role },
  });

  revalidatePath("/settings");
}

export async function removeMember(formData: FormData) {
  const orgId = formData.get("orgId");
  const userId = formData.get("userId");
  if (typeof orgId !== "string" || typeof userId !== "string") return;

  const supabase = await createClient();
  const { error } = await supabase
    .from("org_members")
    .delete()
    .eq("org_id", orgId)
    .eq("user_id", userId);

  if (error) memberChangeFailed(error.message);

  await supabase.rpc("log_audit_event", {
    p_org_id: orgId,
    p_action: "member.removed",
    p_target_type: "org_member",
    p_target_id: userId,
  });

  revalidatePath("/settings");
}
