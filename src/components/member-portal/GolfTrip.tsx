import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { fetchOwnMemberProfile } from "../../lib/memberProfiles";
import { visitCalendar } from "../../lib/courseVisit";
import type { AskEliteTeeCourseResult } from "../../types/askEliteTee";
import "./benefits.css";

export type Trip = { start: string; days: number; place: string };

function localDay() {
  const date = new Date();
  return new Date(date.valueOf()-date.getTimezoneOffset()*60000).toISOString().slice(0,10);
}

export function GolfTrip({busy, run}: {
  busy: boolean;
  run: (question: string, trip: Trip, intent: "find_courses" | "find_members") => void;
}) {
  const [place, setPlace] = useState("");
  const [start, setStart] = useState(localDay);
  const [days, setDays] = useState(2);
  const [preference, setPreference] = useState("member recommendations");
  const [choices, setChoices] = useState<string[]>([]);
  useEffect(() => {
    let active = true;
    void fetchOwnMemberProfile().then(({ data }) => {
      if (active && data) setChoices([...new Set([data.traveling_to, data.based_in].map(v=>v.trim()).filter(Boolean))]);
    }).catch(() => {});
    return () => { active = false; };
  }, []);
  return <details className="et-book et-trip">
    <summary>Plan a golf trip</summary>
    <p>Choose a destination to find courses or golfers. Each search uses one Ask EliteTee request. Dates stay in your browser.</p>
    <form onSubmit={event => {
      event.preventDefault();
      if (!place.trim() || busy) return;
      const members = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "members";
      const destination = place.trim();
      const question = members
        ? "Find members in " + destination + " who are interested in playing with others."
        : "Find golf courses in " + destination + " for a " + days + "-day trip. Prioritize " + preference + ".";
      run(question, {place:destination, start, days}, members ? "find_members" : "find_courses");
    }}>
      <fieldset disabled={busy}>
        <div className="et-benefit-fields">
          <label>Destination<input required value={place} maxLength={120} placeholder="Town or region"
            onChange={event=>setPlace(event.target.value)}/></label>
          <label>First round<input type="date" min={localDay()} max="9999-12-23" required value={start}
            onChange={event=>setStart(event.target.value)}/></label>
          <label>Golf days<select value={days} onChange={event=>setDays(Number(event.target.value))}>
            {[1,2,3,4,5,6,7].map(n=><option key={n}>{n}</option>)}
          </select></label>
          <label>Prioritize<select value={preference} onChange={event=>setPreference(event.target.value)}>
            {["member recommendations","public courses","links golf","highly rated courses"].map(p=><option key={p}>{p}</option>)}
          </select></label>
        </div>
        <div className="et-benefit-links">
          {choices.map(choice=><button type="button" key={choice} onClick={()=>setPlace(choice.slice(0,120))}>{choice}</button>)}
        </div>
        <div className="et-benefit-links">
          <button type="submit" disabled={!place.trim()}>Build itinerary</button>
          <button type="submit" value="members" disabled={!place.trim()}>Find golfers</button>
        </div>
      </fieldset>
    </form>
  </details>;
}

export function Itinerary({trip,courses}: {trip: Trip; courses: AskEliteTeeCourseResult[]}) {
  const [ids, choose] = useState(() => Array.from({length:trip.days},(_,i)=>courses[i]?.id ?? ""));
  const [notice, notify] = useState("");
  return <section className="et-book et-route" aria-label="Suggested itinerary">
    <h2>{trip.place} · Your itinerary</h2>
    <p>One suggestion per day in result order. Change any round below. Check location, guest policies and availability before booking.</p>
    {ids.map((id,i)=>{
      const day = new Date(Date.parse(trip.start+"T00:00:00Z")+86400000*i);
      const label = day.toLocaleDateString("en-US",{weekday:"short", month:"short",day:"numeric",timeZone:"UTC"});
      const course = courses.find(c=>c.id===id);
      return <div key={i} className="et-route-day">
        <label>{label}
          <select value={id} onChange={event=>{choose(ids.map((v,j)=>i===j ? event.target.value : v));notify("");}}>
            <option value="">Leave open</option>
            {courses.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        {course && <div className="et-benefit-links">
          <Link target="_blank" rel="noopener" to={"/courses/"+course.slug}>Course guide ↗</Link>
          <button type="button" onClick={()=>{
            try {
              const date = day.toISOString().slice(0,10);
              const data = visitCalendar(date,course.name,[course.city,course.region,course.country].filter(Boolean).join(", "),window.location.origin+"/courses/"+course.slug);
              const anchor=document.createElement("a");
              const url=URL.createObjectURL(new Blob([data],{type:"text/calendar;charset=utf-8"}));
              anchor.href=url;
              anchor.download="EliteTee-"+date+".ics";
              document.body.appendChild(anchor);
              anchor.click();
              anchor.remove();
              setTimeout(()=>URL.revokeObjectURL(url),60000);
              notify("Open the file for " + label + " to add a tentative reminder.");
            } catch { notify("Could not download this reminder. Please try again."); }
          }}>Calendar reminder</button>
        </div>}
      </div>;
    })}
    <p role="status">{notice || "Download reminders before leaving this page. Plans are temporary and do not reserve tee times."}</p>
  </section>;
}
