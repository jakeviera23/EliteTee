import { describe, expect, it } from "vitest";
import {
  PORTAL_DESKTOP_PRIMARY_TABS,
  PORTAL_HEADER_ACTIONS,
  PORTAL_MOBILE_BOTTOM_TABS,
  portalPrimaryTabIds,
} from "./portalNavigation";

describe("portal navigation", () => {
  it("keeps exactly six items in mobile bottom navigation", () => {
    expect(PORTAL_MOBILE_BOTTOM_TABS).toHaveLength(6);
    expect(portalPrimaryTabIds(PORTAL_MOBILE_BOTTOM_TABS)).toEqual([
      "feed",
      "discover",
      "messages",
      "ask",
      "courses",
      "profile",
    ]);
    expect(PORTAL_MOBILE_BOTTOM_TABS[2]).toEqual({
      id: "messages",
      label: "Messages",
    });
  });

  it("labels Ask as beta in desktop and mobile navigation", () => {
    expect(PORTAL_DESKTOP_PRIMARY_TABS.find((tab) => tab.id === "ask")).toEqual({
      id: "ask",
      label: "Ask · Beta",
    });
    expect(PORTAL_MOBILE_BOTTOM_TABS.find((tab) => tab.id === "ask")).toEqual({
      id: "ask",
      label: "Ask · Beta",
    });
  });

  it("excludes formal requests from desktop primary and mobile bottom navigation", () => {
    expect(portalPrimaryTabIds(PORTAL_DESKTOP_PRIMARY_TABS)).not.toContain("introductions");
    expect(portalPrimaryTabIds(PORTAL_MOBILE_BOTTOM_TABS)).not.toContain("introductions");
  });

  it("avoids duplicate header messaging controls", () => {
    expect(PORTAL_HEADER_ACTIONS).toEqual(["notifications", "signOut"]);
  });

  it("includes messages on desktop and mobile navigation", () => {
    expect(portalPrimaryTabIds(PORTAL_DESKTOP_PRIMARY_TABS)).toContain("messages");
    expect(portalPrimaryTabIds(PORTAL_MOBILE_BOTTOM_TABS)).toContain("messages");
  });
});
