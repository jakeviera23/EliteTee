import { useState } from "react";
import { visitCalendar } from "../../../lib/courseVisit";

type VisitProps = {
  name: string;
  place: string;
  mapQuery: string;
  website: string | null;
  onAsk: (question: string) => void;
};

function today() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0,10);
}

export function CourseVisit({name, place, mapQuery, website, onAsk}: VisitProps) {
  const [day, setDay] = useState("");
  const [notice, setNotice] = useState("");
  const where = place ? name + " in " + place : name;
  function download() {
    try {
      const content = visitCalendar(day, name, place, window.location.origin + window.location.pathname);
      const url = URL.createObjectURL(new Blob([content], {type:"text/calendar;charset=utf-8"}));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "EliteTee-" + day + ".ics";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
      setNotice("Open the calendar file to add your reminder.");
    } catch {
      setNotice("Couldn’t create the file. Check the date and try again.");
    }
  }
  return (
    <section className="et-visit" aria-labelledby="et-visit-title">
      <div>
        <h2 id="et-visit-title">Plan a visit</h2>
        <p>Check guest policies and tee times directly with the course.</p>
      </div>
      <div className="et-visit-links">
        <a target="_blank" rel="noopener noreferrer"
          href={"https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(mapQuery)}>Google Maps ↗</a>
        {website && <a target="_blank" rel="noopener noreferrer" href={website}>Course website ↗</a>}
        <button type="button" onClick={() => onAsk("What have members shared about " + where +
          "? Which other courses in the area have member reviews?")}>Ask EliteTee ↗</button>
      </div>
      <details>
        <summary>Save a tentative date</summary>
        <p>Download an all-day calendar reminder. This won’t book a tee time or invite anyone.</p>
        <form onSubmit={event => { event.preventDefault(); download(); }}>
          <label>Visit date
            <input type="date" required min={today()} max="9999-12-30" value={day}
              onChange={event => {setDay(event.target.value); setNotice("");}} />
          </label>
          <button type="submit">Download calendar file</button>
        </form>
        <div role="status">{notice}</div>
      </details>
    </section>
  );
}
