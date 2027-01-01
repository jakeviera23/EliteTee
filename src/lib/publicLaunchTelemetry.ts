import { supabase } from "./supabase";

export const PUBLIC_SITE_EVENT_NAMES = [
  "page_view",
  "apply_start",
  "apply_submit",
  "invite_open",
  "account_created",
  "portal_entered",
] as const;

export type PublicSiteEventName = (typeof PUBLIC_SITE_EVENT_NAMES)[number];

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;

export function sanitizeTelemetryPath(pathname: string): string {
  const trimmed = pathname.trim() || "/";
  if (trimmed.startsWith("/invite/")) return "/invite";
  if (trimmed.startsWith("/join/")) return "/join";
  if (trimmed.startsWith("/members/")) return "/members";
  return trimmed.slice(0, 120);
}

export function sanitizeReferrerHost(referrer: string | null | undefined): string | null {
  if (!referrer?.trim()) return null;
  try {
    const host = new URL(referrer).host.trim().toLowerCase();
    return host ? host.slice(0, 120) : null;
  } catch {
    return null;
  }
}

export function sanitizeClientErrorMessage(message: string): string {
  return message.replace(EMAIL_PATTERN, "[redacted]").trim().slice(0, 300) || "Unknown client error";
}

export function isPublicSiteEventName(value: string): value is PublicSiteEventName {
  return (PUBLIC_SITE_EVENT_NAMES as readonly string[]).includes(value);
}

export async function trackPublicSiteEvent(
  eventName: PublicSiteEventName,
  path = typeof window === "undefined" ? "/" : window.location.pathname,
) {
  if (!supabase || !isPublicSiteEventName(eventName)) return;

  const referrerHost =
    typeof document === "undefined" ? null : sanitizeReferrerHost(document.referrer);

  const { error } = await supabase.from("public_site_events").insert({
    event_name: eventName,
    path: sanitizeTelemetryPath(path),
    referrer_host: referrerHost,
  });

  if (error && import.meta.env.DEV) {
    console.warn("[public_site_events] insert failed", error.code);
  }
}

export async function reportClientError(message: string, path?: string) {
  if (!supabase) return;

  const { error } = await supabase.from("client_error_events").insert({
    message: sanitizeClientErrorMessage(message),
    path: path ? sanitizeTelemetryPath(path) : null,
  });

  if (error && import.meta.env.DEV) {
    console.warn("[client_error_events] insert failed", error.code);
  }
}

export function installClientErrorReporting() {
  if (typeof window === "undefined") return () => undefined;

  const onError = (event: ErrorEvent) => {
    void reportClientError(event.message || "Unhandled window error", window.location.pathname);
  };
  const onRejection = (event: PromiseRejectionEvent) => {
    const reason = event.reason instanceof Error ? event.reason.message : String(event.reason ?? "");
    void reportClientError(reason || "Unhandled promise rejection", window.location.pathname);
  };

  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);

  return () => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
  };
}
