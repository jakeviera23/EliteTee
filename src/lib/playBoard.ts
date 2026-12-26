import type { FeedPost } from "../data/portalSocial";

export function gameMatches(posts: FeedPost[], query: string, days: number, kind: string, now = Date.now()) {
  const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  const terms = normalize(query.trim()).split(/\s+/);
  return posts.filter(post => {
    const type = post.composerPostType;
    if (type !== "looking-for-game" && type !== "traveling") return false;
    if (kind && kind !== type) return false;
    const age = now - Date.parse(post.createdAt ?? "");
    if (!(age >= 0 && age < days * 86400000)) return false;
    const haystack = normalize([post.courseName, post.courseLocation, post.caption, post.author.name,
      ...(post.details ?? []).map(field => field.value)].join(" "));
    return terms.every(term => haystack.includes(term));
  });
}
