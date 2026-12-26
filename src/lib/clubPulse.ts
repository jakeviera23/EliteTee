export type Activity = {user_id: string | null; created_at: string};
export type Signup = {created_at: string};

export function clubPulse(profiles: Signup[], posts: Activity[], comments: Activity[], days: number, now: number) {
  const duration = days * 86400000;
  function period(index: number) {
    const inside = (row: Signup) => {
      const age = now - Date.parse(row.created_at);
      return age >= duration*index && age < duration*(index+1);
    };
    const articles = posts.filter(inside);
    const replies = comments.filter(inside);
    const authors = new Set([...articles,...replies].map(row=>row.user_id).filter(Boolean));
    return {newProfiles: profiles.filter(inside).length, posts: articles.length,
      comments: replies.length, authors};
  }
  const current = period(0);
  const previous = period(1);
  const repeat = [...previous.authors].filter(id=>current.authors.has(id)).length;
  return {current, previous, repeat, rate: previous.authors.size
    ? Math.round(100*repeat/previous.authors.size) : null};
}
