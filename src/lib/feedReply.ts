import type { FeedPost } from "../data/portalSocial";

export function feedReply(post: FeedPost, viewerId: string | null) {
  const userId = post.authorUserId?.trim();
  if (!userId || !viewerId || userId === viewerId) return null;

  const place = post.courseName.trim().replace(/\s+/g, " ").slice(0, 90);
  const name = post.author.name.trim().split(/\s+/)[0] || "there";
  const greeting = "Hi " + name + ", ";
  if (post.composerPostType === "looking-for-game") {
    const where = place && !/^looking for (a )?game$/i.test(place) ? " at " + place : "";
    return { userId, label: "Ask about this game", draft: greeting + "are you still looking for someone to play" + where + "?" };
  }
  if (post.composerPostType === "traveling") {
    const where = place && !/^travel(ing| plans)$/i.test(place) ? " to " + place : "";
    return { userId, label: "Ask about this trip", draft: greeting + "I saw your trip" + where + " on EliteTee. Would you like to meet for a round?" };
  }
  return { userId, label: "Message", draft: "" };
}

export function distinctHeadline(title: string, badge: string) {
  const trimmed = title.trim();
  return trimmed.toLowerCase() === badge.trim().toLowerCase() ? "" : trimmed;
}
