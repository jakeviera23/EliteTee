export function courseWebsite(raw?: string | null) {
  const address = raw?.trim();
  if (!address) return null;
  try {
    const url = new URL(address.includes(":") ? address : "https://" + address);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || !url.hostname.includes(".")) return null;
    return url.href;
  } catch {
    return null;
  }
}

function escapeText(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/\r\n?|\n/g, "\\n").replace(/[;,]/g, "\\$&");
}

// RFC 5545 limits each physical line to 75 octets, including continuation spaces.
function fold(line: string) {
  const encoder = new TextEncoder();
  let result = "";
  let length = 0;
  for (const character of line) {
    const size = encoder.encode(character).length;
    if (length + size > 75) {
      result += "\r\n ";
      length = 1;
    }
    result += character;
    length += size;
  }
  return result;
}

export function visitCalendar(day: string, name: string, place: string, link: string) {
  const start = new Date(day + "T00:00:00Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(start.valueOf()) ||
      start.toISOString().slice(0,10) !== day) throw new Error("Invalid visit date");
  const end = new Date(start.valueOf() + 86400000);
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//EliteTee//Course guide//EN",
    "BEGIN:VEVENT", "UID:" + crypto.randomUUID() + "@elitetee.club", "DTSTAMP:" + stamp,
    "DTSTART;VALUE=DATE:" + day.replace(/-/g, ""),
    "DTEND;VALUE=DATE:" + end.toISOString().slice(0,10).replace(/-/g, ""),
    "SUMMARY:" + escapeText("Tentative round · " + name),
    "LOCATION:" + escapeText([name,place].filter(Boolean).join(", ")),
    "DESCRIPTION:" + escapeText("Planning reminder only. Confirm access and tee time with the course.\n" + link),
    "STATUS:TENTATIVE", "CLASS:PRIVATE", "TRANSP:TRANSPARENT", "END:VEVENT", "END:VCALENDAR"
  ].map(fold).join("\r\n") + "\r\n";
}
