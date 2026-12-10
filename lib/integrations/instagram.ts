import { prisma } from "@/lib/db/client";
import {
  createInstagramContext,
  getAllUserMedia,
  getMediaInsights,
  type InstagramContext,
  type InstagramMedia,
} from "@/lib/instagram/provider";
import { getAccountInsightTotals, getMediaPreview, type InstagramMediaInsights } from "@/lib/meta/client";
import { ensureFollowerHistory, getFollowerHistory } from "@/lib/reports/follower-history";
import { ApiError } from "./http";
import { requireScope, type ServiceContext } from "./auth";

// Read-only Instagram reporting for service keys with `instagram:read`.
// Nothing here returns tokens or can post, reply or message.

async function accountContext(context: ServiceContext) {
  requireScope(context, "instagram:read");
  const account = await prisma.instagramAccount.findFirst({
    where: { workspaceId: context.workspaceId },
    orderBy: { connectedAt: "desc" },
  });
  if (!account) throw new ApiError("No Instagram account connected in this workspace", 404);
  const ig = await createInstagramContext(account);
  return { account, ig };
}

function requireMeta(ig: InstagramContext) {
  if (ig.provider !== "META") throw new ApiError("Only available for accounts connected with a Meta app", 400);
  return ig;
}

const isVideoLike = (m: InstagramMedia) => m.media_product_type === "REELS" || m.media_type === "VIDEO";

export async function getInstagramOverview(context: ServiceContext, count = 24) {
  const { account, ig } = await accountContext(context);
  const media = await getAllUserMedia({ context: ig, max: Math.min(Math.max(count, 1), 60) });
  const insights: Array<InstagramMediaInsights | null> = [];
  for (let i = 0; i < media.length; i += 6) {
    insights.push(...(await Promise.all(media.slice(i, i + 6).map(async (m) => {
      try {
        return await getMediaInsights({ context: ig, mediaId: m.id,
          metrics: isVideoLike(m) ? ["views", "reach", "saved", "shares", "total_interactions"] : ["reach", "saved", "shares", "total_interactions"] });
      } catch { return null; }
    }))));
  }
  let followers: number | null = null;
  let followerHistory: Awaited<ReturnType<typeof getFollowerHistory>> = [];
  try {
    followers = await ensureFollowerHistory({ id: account.id, instagramId: account.instagramId }, ig);
    followerHistory = await getFollowerHistory(account.id, 90);
  } catch { /* history is optional */ }
  return {
    username: account.username,
    followers,
    followerHistory,
    posts: media.map((m, i) => ({
      id: m.id,
      type: m.media_product_type === "REELS" ? "REEL" : m.media_type,
      timestamp: m.timestamp,
      permalink: m.permalink ?? null,
      caption: m.caption?.trim().slice(0, 200) ?? null,
      likes: m.like_count ?? 0,
      comments: m.comments_count ?? 0,
      views: insights[i]?.views ?? null,
      reach: insights[i]?.reach ?? null,
      saved: insights[i]?.saved ?? null,
      shares: insights[i]?.shares ?? null,
    })),
  };
}

export async function getInstagramAccountInsights(context: ServiceContext, days = 7) {
  const { account, ig } = await accountContext(context);
  const totals = await getAccountInsightTotals(requireMeta(ig), account.instagramId, days);
  return { username: account.username, days: Math.min(Math.max(Math.round(days), 1), 30), totals };
}

export async function getInstagramPostImage(context: ServiceContext, mediaId: string) {
  const { ig } = await accountContext(context);
  const image = await getMediaPreview(requireMeta(ig), mediaId);
  if (!image) throw new ApiError("Image not available for this post", 404);
  return { mediaId, ...image };
}
