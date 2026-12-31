import { Link } from "react-router-dom";
import { useState } from "react";
import type { MemberCourseRoundRecord } from "../../types/memberCourseRound";
import { buildUniqueCoursesPlayed, type ProfileExperienceStats } from "../../lib/profilePageDisplay";
import { formatPlayedOnDate } from "../../lib/memberCourseRounds";
import "./benefits.css";

export function GolfPortfolio({ rounds, stats, travel, saved, home }: {
  rounds: MemberCourseRoundRecord[];
  stats: ProfileExperienceStats;
  travel: string;
  saved: number | null;
  home: string;
}) {
  const [season, change] = useState("");
  const years = [...new Set(rounds.map(r => r.played_on.slice(0,4)).filter(y => /^\d{4}$/.test(y)))].sort().reverse();
  const year = years.includes(season) ? season : "";
  const played = rounds.filter(r => !year || r.played_on.startsWith(year))
    .sort((a,b) => b.played_on.localeCompare(a.played_on));
  const courses = buildUniqueCoursesPlayed(played);
  const places = new Set(played.map(r => r.location?.trim().toLowerCase()).filter(Boolean));
  const recent = played[0];
  const image = recent?.photos?.find(photo => photo.signed_url)?.signed_url;
  const destination = travel || home;
  return <section className="et-book et-portfolio" aria-label="Golf portfolio">
    <div className="et-book-heading">
      <h2>Golf portfolio</h2>
      {years.length > 0 && <select aria-label="Filter shared rounds by year" value={year} onChange={event=>change(event.target.value)}>
        <option value="">All seasons</option>
        {years.map(y=><option key={y}>{y}</option>)}
      </select>}
    </div>
    <dl className="et-book-numbers">
      <div><dt>Rounds shared</dt><dd>{played.length}</dd></div>
      <div><dt>Courses</dt><dd>{courses.length}</dd></div>
      <div><dt>Locations</dt><dd>{places.size}</dd></div>
    </dl>
    {recent && <div className="et-book-round">
      {image && <img src={image} alt="" loading="lazy" />}
      <div><small>Last played · {formatPlayedOnDate(recent.played_on)}</small>
        <h3>{recent.course_slug ? <Link to={"/courses/"+recent.course_slug}>{recent.course_name}</Link> : recent.course_name}</h3>
        {recent.location}
      </div>
    </div>}
    <div className="et-book-foot">
      {travel && <span>Travel plans · {travel}</span>}
      <span>All time · {stats.feedPosts} posts · {stats.connections} connections</span>
    </div>
    {saved !== null && <div className="et-benefit-links">
      <Link to="/courses?view=saved">Bucket list ({saved}) →</Link>
      <Link to="/member-portal" state={{openAskWith:{question: destination
        ? "Which courses around " + destination + " have member reviews?" : "Find highly rated courses with member reviews."}}}>Plan a round ↗</Link>
    </div>}
  </section>;
}
