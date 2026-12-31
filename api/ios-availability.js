// Public Apple catalog only. Keep the download link off the site until release.
export default async function availability(_request, response) {
  let available = false;
  try {
    const result = await fetch("https://itunes.apple.com/lookup?id=6812534625&country=us", {
      signal: AbortSignal.timeout(3500)
    });
    if (result.ok) {
      const data = await result.json();
      available = data.results.some(app =>
        app.trackId === 6812534625 && app.kind === "software" &&
        /^EliteTee Club\b/i.test(app.trackName)
      );
    }
  } catch {
    // An unavailable catalog must never block membership applications.
  }
  response.setHeader("Cache-Control", "public, max-age=60, s-maxage=600");
  response.status(200).json({ available });
}
