import { describe, expect, it } from "vitest";
import {
  isPublicSiteEventName,
  sanitizeClientErrorMessage,
  sanitizeReferrerHost,
  sanitizeTelemetryPath,
} from "./publicLaunchTelemetry";

describe("public launch telemetry sanitizers", () => {
  it("strips invite, referral, and member identifiers from paths", () => {
    expect(sanitizeTelemetryPath("/invite/abc123")).toBe("/invite");
    expect(sanitizeTelemetryPath("/join/deadbeef")).toBe("/join");
    expect(sanitizeTelemetryPath("/members/user-1")).toBe("/members");
    expect(sanitizeTelemetryPath("/login")).toBe("/login");
  });

  it("keeps only the referrer host", () => {
    expect(sanitizeReferrerHost("https://www.instagram.com/p/xyz")).toBe("www.instagram.com");
    expect(sanitizeReferrerHost("not-a-url")).toBeNull();
  });

  it("redacts emails from client error messages", () => {
    expect(sanitizeClientErrorMessage("Login failed for golfer@example.com")).toBe(
      "Login failed for [redacted]",
    );
  });

  it("accepts only the launch conversion event names", () => {
    expect(isPublicSiteEventName("apply_submit")).toBe(true);
    expect(isPublicSiteEventName("purchase")).toBe(false);
  });
});
