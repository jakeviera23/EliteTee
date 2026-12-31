import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import { clubPulse, type Activity, type Signup } from "../../lib/clubPulse";
import "../member-portal/benefits.css";

type Snapshot = {profiles: Signup[]; posts: Activity[]; comments: Activity[]; now: number};

async function readWindow(now: number, cancelled: () => boolean) {
  const client = supabase;
  if (!client) throw new Error("Unavailable");
  const since = new Date(now - 60 * 86400000).toISOString();
  const until = new Date(now).toISOString();
  async function rows(table: "member_profiles" | "member_feed_posts" | "feed_post_comments") {
    const result: Activity[] = [];
    for (let offset=0; !cancelled(); offset+=500) {
      let query = client!.from(table).select("user_id,created_at")
        .gte("created_at",since).lte("created_at",until);
      if (table !== "member_profiles") query = query.eq("moderation_status","active").is("hidden_at",null);
      const {data,error} = await query.order("created_at").order("id").range(offset,offset+499);
      if (error || !data) throw new Error("Unavailable");
      result.push(...data);
      if (data.length < 500) break;
    }
    return result;
  }
  const [profiles,posts,comments] = await Promise.all([
    rows("member_profiles"), rows("member_feed_posts"), rows("feed_post_comments")
  ]);
  return {profiles,posts,comments,now};
}

export function ClubPulse() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [days, setDays] = useState(30);
  const [failed, setFailed] = useState(false);
  const [reload, refresh] = useState(0);
  useEffect(()=>{
    let active=true;
    setFailed(false);
    setSnapshot(null);
    void readWindow(Date.now(),()=>!active).then(value=>{if(active)setSnapshot(value);})
      .catch(()=>{if(active)setFailed(true);});
    return ()=>{active=false;};
  },[reload]);
  const pulse = snapshot && clubPulse(snapshot.profiles,snapshot.posts,snapshot.comments,days,snapshot.now);
  const metrics = pulse ? [
    ["New profiles",pulse.current.newProfiles,pulse.previous.newProfiles],
    ["Contributors",pulse.current.authors.size,pulse.previous.authors.size],
    ["Posts",pulse.current.posts,pulse.previous.posts],
    ["Comments",pulse.current.comments,pulse.previous.comments],
  ] as const : [];
  return <section className="et-book et-pulse" aria-label="Community trends">
    <div className="et-book-heading">
      <h2>Community trends</h2>
      <select aria-label="Reporting period" value={days} onChange={event=>setDays(Number(event.target.value))}>
        <option value={7}>Last 7 days</option><option value={30}>Last 30 days</option>
      </select>
      <button type="button" className="et-benefit-action" onClick={()=>refresh(n=>n+1)}>Refresh</button>
    </div>
    {!pulse ? <p role="status">{failed ? "Couldn’t read community trends. Try refreshing." : "Loading trends…"}</p> : <>
      <p>Compared with the previous {days} days · {new Date(snapshot!.now).toLocaleString()}</p>
      <dl className="et-book-numbers">
        {metrics.map(([label,value,before])=><div key={label}><dt>{label}</dt><dd>{value}</dd>
          <small>Previous {before} · {value>before?"+":""}{value-before}</small></div>)}
      </dl>
      <h3>Returning contributors</h3>
      <p>{pulse.rate === null ? "No contributors in the previous period to compare yet." :
        pulse.repeat + " of " + pulse.previous.authors.size + " (" + pulse.rate + "%) posted or commented in both periods."}</p>
      <p>Counts include profiles created and active feed posts and comments. Reading, private messages and subscription renewals are excluded.</p>
    </>}
  </section>;
}
