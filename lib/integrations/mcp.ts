import { z } from "zod";
import { getCampaign, getCampaignStats, listCampaigns } from "./campaigns";
import { getInstagramAccountInsights, getInstagramOverview, getInstagramPostImage } from "./instagram";
import { requireScope, type ServiceContext } from "./auth";
import { ApiError } from "./http";

const idSchema = { type: "object", properties: { id: { type: "string", minLength: 1, maxLength: 100 } }, required: ["id"], additionalProperties: false };
const campaignTools = [
  { name: "list_campaigns", description: "List up to 100 campaigns in this workspace; use get_campaign for complete settings and destination links.", inputSchema: { type: "object", properties: {}, additionalProperties: false } },
  { name: "get_campaign", description: "Read campaign settings and ordered destination links. Missing links are null, not invented.", inputSchema: idSchema },
  { name: "get_campaign_stats", description: "Read aggregate send outcomes and raw link requests, not recipient conversions.", inputSchema: idSchema },
];
const instagramTools = [
  { name: "instagram_overview", description: "Read the connected Instagram account: follower total, daily follower history (up to 90 days) and the most recent posts, newest first, with likes, comments and, where Instagram provides them, views, reach, saves and shares.", inputSchema: { type: "object", properties: { count: { type: "integer", minimum: 1, maximum: 60, description: "How many recent posts (default 24)." } }, additionalProperties: false } },
  { name: "instagram_account_insights", description: "Read account totals for the last N days (default 7, max 30): reach, views, accounts engaged, interactions, likes, comments, saves, shares, profile views, website clicks and net follows. Unavailable metrics are null.", inputSchema: { type: "object", properties: { days: { type: "integer", minimum: 1, maximum: 30 } }, additionalProperties: false } },
  { name: "instagram_post_image", description: "Download one post's preview image (a reel's cover) as base64, for showing the feed grid.", inputSchema: idSchema },
];
const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

export function listTools(context: ServiceContext) {
  return [
    ...(context.scopes.includes("campaigns:read") ? campaignTools : []),
    ...(context.scopes.includes("instagram:read") ? instagramTools : []),
  ].map(tool => ({ ...tool, annotations }));
}

export async function callTool(context: ServiceContext, name: string, args: unknown) {
  if (instagramTools.some(tool => tool.name === name)) {
    requireScope(context, "instagram:read");
    if (name === "instagram_overview") {
      const input = z.object({ count: z.number().int().min(1).max(60).optional() }).strict().safeParse(args);
      if (!input.success) throw new ApiError("Invalid tool arguments");
      return getInstagramOverview(context, input.data.count ?? 24);
    }
    if (name === "instagram_account_insights") {
      const input = z.object({ days: z.number().int().min(1).max(30).optional() }).strict().safeParse(args);
      if (!input.success) throw new ApiError("Invalid tool arguments");
      return getInstagramAccountInsights(context, input.data.days ?? 7);
    }
    const input = z.object({ id: z.string().regex(/^\d{1,40}$/) }).strict().safeParse(args);
    if (!input.success) throw new ApiError("Post id required");
    return getInstagramPostImage(context, input.data.id);
  }
  requireScope(context, "campaigns:read");
  if (name === "list_campaigns") {
    if (!z.object({}).strict().safeParse(args).success) throw new ApiError("Invalid tool arguments");
    return listCampaigns(context);
  }
  if (!campaignTools.some(tool => tool.name === name)) throw new ApiError("Unknown tool", 404);
  const input = z.object({ id: z.string().min(1).max(100) }).strict().safeParse(args);
  if (!input.success) throw new ApiError("Campaign id required");
  return name === "get_campaign" ? getCampaign(context, input.data.id) : getCampaignStats(context, input.data.id);
}
