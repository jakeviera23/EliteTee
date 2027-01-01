import { describe, expect, it } from "vitest";
import {
  MEMBERSHIP_CATALOG_DISPLAY_USD,
  parseMembershipCheckoutRequest,
} from "./membershipCheckout";
import {
  buildMembershipPlanCatalog,
  resolvePlanCatalogFromServerTier,
} from "./membershipPlanCatalog";
import {
  checkoutSuccessGrantsAccess,
  parseCheckoutReturnParam,
} from "./membershipCheckoutReturn";

describe("membership plan catalog display", () => {
  it("shows founding members $40/$299 only", () => {
    const catalog = buildMembershipPlanCatalog("founding");
    expect(catalog?.options.map((o) => o.amountUsd)).toEqual([
      MEMBERSHIP_CATALOG_DISPLAY_USD.founding_month,
      MEMBERSHIP_CATALOG_DISPLAY_USD.founding_year,
    ]);
    expect(catalog?.foundingLabel).toBe("Founding Member Pricing");
    expect(catalog?.options.some((o) => o.amountUsd === 400)).toBe(false);
    expect(catalog?.options.find((o) => o.interval === "year")?.annualSavingsLabel).toContain(
      "$181",
    );
  });

  it("shows standard applicants $40/$400 only", () => {
    const catalog = buildMembershipPlanCatalog("standard");
    expect(catalog?.options.map((o) => o.amountUsd)).toEqual([
      MEMBERSHIP_CATALOG_DISPLAY_USD.standard_month,
      MEMBERSHIP_CATALOG_DISPLAY_USD.standard_year,
    ]);
    expect(catalog?.foundingLabel).toBeNull();
    expect(catalog?.options.some((o) => o.amountUsd === 299)).toBe(false);
    expect(catalog?.options.find((o) => o.interval === "year")?.annualSavingsLabel).toContain(
      "$80",
    );
  });

  it("does not expose Founding pricing when server tier is standard", () => {
    expect(resolvePlanCatalogFromServerTier("standard")?.pricingTier).toBe("standard");
    expect(resolvePlanCatalogFromServerTier("founding")?.pricingTier).toBe("founding");
    // URL/client manipulation must not invent a tier:
    expect(resolvePlanCatalogFromServerTier("founding&hack=1")).toBeNull();
    expect(resolvePlanCatalogFromServerTier(undefined)).toBeNull();
    expect(buildMembershipPlanCatalog(null)).toBeNull();
  });
});

describe("checkout interval handoff payloads", () => {
  it("monthly CTA sends interval=month only", () => {
    expect(parseMembershipCheckoutRequest({ interval: "month" })).toEqual({
      ok: true,
      interval: "month",
    });
  });

  it("yearly CTA sends interval=year only", () => {
    expect(parseMembershipCheckoutRequest({ interval: "year" })).toEqual({
      ok: true,
      interval: "year",
    });
  });
});

describe("checkout return UX rules", () => {
  it("parses success/cancel and never grants access from the query param", () => {
    expect(parseCheckoutReturnParam("?checkout=success")).toBe("success");
    expect(parseCheckoutReturnParam("checkout=cancel")).toBe("cancel");
    expect(parseCheckoutReturnParam("")).toBe("none");
    expect(checkoutSuccessGrantsAccess()).toBe(false);
  });
});
