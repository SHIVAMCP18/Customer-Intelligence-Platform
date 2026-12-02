"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentMembership } from "@/lib/org";
import { tryProcessFeedbackItem } from "@/lib/clustering";
import { isGroqConfigured } from "@/lib/groq";
import { isEmbeddingConfigured } from "@/lib/embeddings";

const BATCH_SIZE = 20;

/**
 * CSV import can add far more rows than a single serverless request can
 * afford to embed/analyze synchronously (each is a separate external API
 * call), so those items land unprocessed and get picked up here in small
 * batches instead -- manual entry and the widget still process at ingest
 * time since they're one item at a time. Also catches items where only
 * *some* enrichment succeeded (e.g. embedding worked but sentiment hit a
 * rate limit) via the OR, not just fully-unprocessed rows -- tryProcessFeedbackItem
 * itself skips whichever step already succeeded, so re-running it here is safe.
 */
export type BacklogResult = { completed: number; failed: number; hint?: string };

export async function processUnclusteredBacklog(): Promise<BacklogResult> {
  const membership = await getCurrentMembership();
  if (!membership) throw new Error("Not authenticated");

  const supabase = await createClient();
  const { data: items } = await supabase
    .from("feedback_items")
    .select("id, content")
    .eq("org_id", membership.orgId)
    .or("theme_id.is.null,sentiment.is.null")
    .limit(BATCH_SIZE);

  let completed = 0;
  let failed = 0;
  for (const item of items ?? []) {
    const done = await tryProcessFeedbackItem(supabase, membership.orgId, item.id, item.content as string);
    if (done) completed++;
    else failed++;
  }

  revalidatePath("/dashboard");

  // Tell the user why nothing moved instead of silently "processing" the
  // same items on every click.
  let hint: string | undefined;
  if (failed > 0) {
    const missing = [
      !isEmbeddingConfigured() && "HUGGINGFACE_API_TOKEN",
      !isGroqConfigured() && "GROQ_API_KEY",
    ].filter(Boolean);
    hint = missing.length
      ? `AI processing is off: ${missing.join(" and ")} ${missing.length > 1 ? "are" : "is"} not set.`
      : "The AI services didn't respond for some items. Try again in a minute; /api/health shows what's wrong.";
  }
  return { completed, failed, hint };
}
