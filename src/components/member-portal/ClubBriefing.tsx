import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { photos } from "../../assets/photos";
import { getGreeting, type FeedPost } from "../../data/portalSocial";
import { buildMatchReasons, sortDiscoverMembers } from "../../lib/discoverDirectory";
import { membersAreBlocked } from "../../lib/memberBlocks";
import { fetchDiscoverablePortalMembers } from "../../lib/memberProfiles";
import type { MemberProfileRecord } from "../../types/memberProfileRecord";

type Match = { id: string; name: string; reason: string };

async function findPartner(viewer: MemberProfileRecord, excluded: string[]) {
  const id = viewer.user_id;
  if (!id) return null;
  const { data, error } = await fetchDiscoverablePortalMembers();
  if (error) return null;
  const candidates: Match[] = [];
  for (const member of sortDiscoverMembers(data, "most-relevant", viewer)) {
    const other = member.user_id;
    const name = member.full_name.trim();
    if (!other || other === id || excluded.includes(other) || !name ||
        /^apple review/i.test(name)) continue;
    const reason = buildMatchReasons(viewer, member).find(r => !r.startsWith("Traveling to"));
    if (!reason) continue;
    candidates.push({id: other, name, reason});
    if (candidates.length === 3) break;
  }
  const checked = await Promise.all(candidates.map(async candidate =>
    await membersAreBlocked(id, candidate.id).catch(() => true) ? null : candidate
  ));
  return checked.find(Boolean) ?? null;
}

function recentPlan(posts: FeedPost[], userId: string) {
  const now = Date.now();
  return posts.find(post => {
    if (!post.authorUserId || post.authorUserId === userId || !post.createdAt) return false;
    const age = now - Date.parse(post.createdAt);
    return age >= 0 && age < 7 * 86400000 &&
      (post.composerPostType === "looking-for-game" || post.composerPostType === "traveling");
  });
}

export function ClubBriefing({ viewer, posts, excluded, discover, profile, read }: {
  viewer: MemberProfileRecord | null;
  posts: FeedPost[];
  excluded: string[];
  discover: () => void;
  profile: (id: string, name: string) => void;
  read: (id: string) => void;
}) {
  const navigate = useNavigate();
  const [match, setMatch] = useState<Match | null>(null);
  useEffect(() => {
    let stale = false;
    setMatch(null);
    if (viewer) void findPartner(viewer, excluded).then(result => {
      if (!stale) setMatch(result);
    }).catch(() => {});
    return () => { stale = true; };
  }, [viewer, excluded]);

  const first = viewer?.full_name.trim().split(/\s+/)[0];
  const destination = viewer?.traveling_to.trim() || viewer?.based_in.trim();
  const plan = viewer?.user_id ? recentPlan(posts, viewer.user_id) : undefined;
  const partner = match && !excluded.includes(match.id) ? match : null;
  const date = new Intl.DateTimeFormat("en-US", {weekday:"long", month:"long", day:"numeric"}).format(new Date());
  const question = destination
    ? "Which golf courses around " + destination + " have member reviews? Help me choose where to play."
    : "Which courses would members recommend for a golf trip based on their reviews?";

  return (
    <section className="et-briefing" aria-label="Your clubhouse">
      <header style={{backgroundImage: `linear-gradient(100deg,rgba(7,35,28,.98),rgba(7,35,28,.8) 42%,rgba(7,35,28,.13)),url("${photos.coastAerial}")`}}>
        <p>The Clubhouse <span>·</span> {date}</p>
        <h2 id="feed-heading">{getGreeting()}{first ? ", " + first : ""}.</h2>
        <div>{destination ? "Explore courses around " + destination + " with help from member reviews." : "Let member reviews guide your next golf trip."}</div>
        <button type="button" onClick={() => navigate("/member-portal", {state:{openAskWith:{question}}})}>
          Ask EliteTee for course ideas <span aria-hidden="true">↗</span>
        </button>
      </header>
      <div className="et-briefing-links">
        <button type="button" onClick={() => partner ? profile(partner.id, partner.name) : discover()}>
          <small>{partner ? "Suggested for you" : "Member directory"}</small>
          <strong>{partner ? partner.name : "Find a playing partner"}</strong>
          <span>{partner ? partner.reason : "Search by club, location or interest"}</span>
        </button>
        <button type="button" onClick={() => plan ? read(plan.id) : navigate("/courses?view=map")}>
          <small>{plan ? (plan.composerPostType === "traveling" ? "Recent travel post" : "Recent game request") : "Course atlas"}</small>
          <strong>{plan ? plan.author.name : "Explore destinations"}</strong>
          <span>{plan ? plan.caption || "Read the post" : "Browse courses on the world map"}</span>
        </button>
      </div>
    </section>
  );
}
