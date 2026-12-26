import { describe, expect, it } from "vitest";
import { feedReply, distinctHeadline } from "./feedReply";
import type { FeedPost } from "../data/portalSocial";

const game = {
  author: { name: "Casey Lewis" }, authorUserId: "host", courseName: "The Park",
  composerPostType: "looking-for-game",
} as FeedPost;

describe("private feed replies", () => {
  it("only targets another identified member", () => {
    expect(feedReply(game, "host")).toBe(null);
    expect(feedReply(game, null)).toBe(null);
    expect(feedReply({ ...game, authorUserId: "" }, "viewer")).toBe(null);
  });
  it("asks about availability without claiming a place", () => {
    expect(feedReply(game, "viewer")?.userId).toBe("host");
    expect(feedReply(game, "viewer")?.draft).toContain("still looking for someone to play at The Park?");
  });
  it("uses the destination for travel", () => {
    expect(feedReply({ ...game, composerPostType: "traveling", courseName: "Scotland" }, "viewer")?.draft).toContain("trip to Scotland");
  });
  it("leaves ordinary replies blank", () => {
    expect(feedReply({ ...game, composerPostType: "general" }, "viewer")?.draft).toBe("");
  });
  it("keeps meaningful headlines", () => {
    expect(distinctHeadline(" Update ", "UPDATE")).toBe("");
    expect(distinctHeadline("The Park", "Experience")).toBe("The Park");
  });
});
