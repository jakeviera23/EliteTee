export type PortalPrimaryTab =
  | "feed"
  | "discover"
  | "ask"
  | "compose"
  | "courses"
  | "introductions"
  | "messages"
  | "profile";

export const PORTAL_DESKTOP_PRIMARY_TABS: { id: PortalPrimaryTab; label: string }[] = [
  { id: "feed", label: "Feed" },
  { id: "discover", label: "Discover" },
  { id: "ask", label: "Ask · Beta" },
  { id: "courses", label: "Courses" },
  { id: "messages", label: "Messages" },
  { id: "profile", label: "Profile" },
];

export const PORTAL_MOBILE_BOTTOM_TABS: { id: PortalPrimaryTab; label: string }[] = [
  { id: "feed", label: "Feed" },
  { id: "discover", label: "Discover" },
  { id: "messages", label: "Messages" },
  { id: "ask", label: "Ask · Beta" },
  { id: "courses", label: "Courses" },
  { id: "profile", label: "Profile" },
];

export const PORTAL_HEADER_ACTIONS = ["notifications", "signOut"] as const;

export type PortalHeaderAction = (typeof PORTAL_HEADER_ACTIONS)[number];

export function portalPrimaryTabIds(tabs: { id: PortalPrimaryTab; label: string }[]) {
  return tabs.map((tab) => tab.id);
}
