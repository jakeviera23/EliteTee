import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { installClientErrorReporting, trackPublicSiteEvent } from "../lib/publicLaunchTelemetry";

export function PublicLaunchTelemetry() {
  const { pathname } = useLocation();

  useEffect(() => installClientErrorReporting(), []);

  useEffect(() => {
    void trackPublicSiteEvent("page_view", pathname);
    if (pathname.startsWith("/invite/")) {
      void trackPublicSiteEvent("invite_open", pathname);
    }
  }, [pathname]);

  return null;
}
