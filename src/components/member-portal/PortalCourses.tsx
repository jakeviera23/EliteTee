import { photos } from "../../assets/photos";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { experienceCopy } from "../../data/portalSocial";
import { useDebouncedValue } from "../../hooks/useDebouncedValue";
import {
  COURSE_SORT_LABELS, DEFAULT_COURSE_FILTERS, countActiveFilters,
  dedupeCoursesForDirectory, extractFilterOptions, filterCourses, sortCourses,
  type CourseDirectoryFilters, type CourseGeoCountRow, type CourseSortOption,
} from "../../lib/courseDirectory";
import { buildLocationBrowseCountries } from "../../lib/courseDirectoryLocation";
import { fetchGolfCourseDirectoryGeoCounts, searchGolfCourses } from "../../lib/golfCourses";
import { ensureBucketListHydrated, getBucketListCourseIds, isBucketListHydrated } from "../../lib/portalCourseState";
import type { GolfCourseSearchResult } from "../../types/golfCourse";
import { AddCoursePlayedModal } from "./AddCoursePlayedModal";
import { CourseAtlas } from "./CourseAtlas";
import { CourseDirectoryCard } from "./CourseDirectoryCard";
import { CourseFiltersBar } from "./CourseFiltersBar";
import "./library.css";

const views = [
  ["all", "All courses"], ["reviews", "Member reviews"],
  ["map", "World map"], ["saved", "Bucket list"],
] as const;
const batch = 50;
const pageSize = 12;
type Page = { key: string; rows: GolfCourseSearchResult[]; offset: number; more: boolean };
const emptyPage: Page = {key: "", rows: [], offset: 0, more: true};

type PortalCoursesProps = {
  openShareExperience?: boolean;
  onOpenShareExperienceConsumed?: () => void;
};

export function PortalCourses({
  openShareExperience = false,
  onOpenShareExperienceConsumed,
}: PortalCoursesProps) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const view = views.find(([key]) => key === params.get("view"))?.[0] ?? "all";
  const map = view === "map";
  const saved = view === "saved";
  const query = params.get("q") ?? "";
  const search = useDebouncedValue(query, 280);
  const sort = params.get("sort") ?? "";
  const sortBy: CourseSortOption = Object.prototype.hasOwnProperty.call(COURSE_SORT_LABELS, sort)
    ? sort as CourseSortOption : view === "reviews" ? "recently-reviewed" : "most-played";
  const filters = useMemo(() => {
    const value = {...DEFAULT_COURSE_FILTERS};
    for (const key of Object.keys(value) as (keyof CourseDirectoryFilters)[])
      value[key] = params.get(key) ?? "";
    return value;
  }, [params]);
  const filtered = countActiveFilters(filters) > 0;
  const limit = Math.max(1, Math.min(500, Math.floor(Number(params.get("page")) || 1))) * pageSize;
  const [expanded, setExpanded] = useState(false);
  const [showAddCourseModal, setShowAddCourseModal] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [geo, setGeo] = useState<CourseGeoCountRow[] | null>(null);
  const [page, setPage] = useState<Page>(emptyPage);
  const [failed, setFailed] = useState("");
  const [savedIds, setSavedIds] = useState(getBucketListCourseIds);
  const [savedReady, setSavedReady] = useState(isBucketListHydrated);
  const [savedError, setSavedError] = useState(false);

  function update(values: Record<string, string>, reset = false) {
    const next = reset ? new URLSearchParams() : new URLSearchParams(params);
    next.delete("page");
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    navigate("/courses?" + next.toString(), {replace: !reset, preventScrollReset: true});
  }

  useEffect(() => {
    if (!openShareExperience) return;
    setShowAddCourseModal(true);
    onOpenShareExperienceConsumed?.();
  }, [openShareExperience, onOpenShareExperienceConsumed]);

  useEffect(() => {
    let active = true;
    function sync() {
      if (!active) return;
      setSavedIds(getBucketListCourseIds());
      setSavedReady(isBucketListHydrated());
      setSavedError(!isBucketListHydrated());
    }
    setSavedError(false);
    void ensureBucketListHydrated().then(sync, sync);
    window.addEventListener("elitetee:course-state-changed", sync);
    return () => {
      active = false;
      window.removeEventListener("elitetee:course-state-changed", sync);
    };
  }, [refresh]);

  useEffect(() => {
    let active = true;
    void fetchGolfCourseDirectoryGeoCounts("").then(({data, error}) => {
      if (active) setGeo(error ? [] : data ?? []);
    }).catch(() => { if (active) setGeo([]); });
    return () => { active = false; };
  }, [refresh]);
  const countries = useMemo(() => buildLocationBrowseCountries(geo ?? []), [geo]);

  // Keep the first paint small. Complete the matching set for cross-page sorts and filters.
  const key = JSON.stringify([refresh, search.trim()]);
  const current = page.key === key ? page : emptyPage;
  const allRows = filtered || expanded || sortBy !== "most-played" || view !== "all";
  const savedSet = useMemo(() => new Set(savedIds), [savedIds]);
  const rows = useMemo(() => {
    const subset = current.rows.filter(course =>
      (!saved || savedSet.has(course.id)) &&
      (view !== "reviews" || (course.round_count ?? 0) > 0));
    const matches = filterCourses(saved ? subset : dedupeCoursesForDirectory(subset), filters);
    return sortCourses(matches, sortBy);
  }, [current.rows, filters, saved, savedSet, view, sortBy]);
  const options = useMemo(() => extractFilterOptions(current.rows, filters), [current.rows, filters]);
  const waiting = search !== query;
  const needPage = !map && !waiting && failed !== key && current.more &&
    (!saved || (savedReady && savedIds.length > 0)) && (allRows || rows.length <= limit);
  useEffect(() => {
    if (!needPage) return;
    let active = true;
    void searchGolfCourses({query: search, offset: current.offset, limit: batch})
      .then(({data, error}) => {
        if (!active) return;
        if (error || !data) { setFailed(key); return; }
        const known = new Set(current.rows.map(course => course.id));
        const fresh = (data as GolfCourseSearchResult[]).filter(course => !known.has(course.id));
        setPage({key, rows: [...current.rows, ...fresh], offset: current.offset + data.length,
          more: data.length === batch && fresh.length > 0});
      }).catch(() => { if (active) setFailed(key); });
    return () => { active = false; };
  }, [current, key, needPage, search]);

  const busy = waiting || needPage || (saved && !savedReady && !savedError);
  const error = failed === key || (saved && savedError);
  const more = rows.length > limit;
  const hasSearch = filtered || Boolean(query.trim());
  const resetView = () => update({view,sort}, true);

  return (
    <section className="et-courses et-library" aria-labelledby="courses-heading">
      <header className="et-lib-heading" style={{backgroundImage: `linear-gradient(100deg,#102e27 2%,#102e2799 50%,#102e2733),url("${photos.coastAerial}")`}}>
        <div>
          <p>EliteTee · Course library</p>
          <h2 id="courses-heading">Courses</h2>
        </div>
        <button type="button" onClick={() => setShowAddCourseModal(true)}>
          + {experienceCopy.shareTitle}
        </button>
      </header>
      <nav className="et-lib-nav" aria-label="Browse courses">
        {views.map(([id, label]) => (
          <button key={id} type="button" aria-current={view === id ? "page" : undefined}
            onClick={() => { setExpanded(false); update({view: id}, true); }}>
            {label}{id === "saved" && savedReady ? <span>{savedIds.length}</span> : null}
          </button>
        ))}
      </nav>
      {map ? (
        countries.length ? <>
          <CourseAtlas countries={countries} onBrowse={country => update({view:"all",country}, true)} />
          <h3>Destinations</h3>
          <div className="et-lib-places">
            {countries.map(({country, courseCount}) => (
              <button type="button" key={country} onClick={() => update({view:"all",country}, true)}>
                {country}<span>{courseCount}</span>
              </button>
            ))}
          </div>
        </> : <p role="status">{geo ? "No map destinations available. Try All courses." : "Loading destinations…"}</p>
      ) : <>
        <CourseFiltersBar query={query} onQueryChange={q => update({q})}
          filters={filters} onFiltersChange={next => update({...next})}
          filterOptions={options} sortBy={sortBy} onSortChange={next => update({sort: next})}
          expanded={expanded} onExpand={() => setExpanded(value => !value)} />
        <div className="et-lib-status" role="status">
          <span>{busy ? "Finding courses…" : error ? "Couldn’t load the full list." :
            (current.more && !saved ? "Showing " + Math.min(limit,rows.length) :
              more ? "Showing " + limit + " of " + rows.length : rows.length) +
            (rows.length === 1 ? " course" : " courses")}</span>
          {hasSearch && <button type="button" onClick={resetView}>Clear search &amp; filters</button>}
          {error && <button type="button" onClick={() => setRefresh(n => n+1)}>Retry</button>}
        </div>
        {!waiting && rows.length > 0 ? (
          <ul className="et-courses-grid">
            {rows.slice(0, limit).map(course =>
              <li key={course.id}>
                <CourseDirectoryCard course={course} isOnBucketList={savedSet.has(course.id)}
                  onOpen={slug => navigate("/courses/" + slug, {state:{librarySearch: params.toString()}})} />
              </li>)}
          </ul>
        ) : !busy && !error && (
          <div className="et-lib-empty">
            <h3>{hasSearch ? "No matching courses" : saved ? "Start your bucket list" :
              view === "reviews" ? "No member reviews yet" : "No courses available"}</h3>
            <p>{hasSearch ? "Try a shorter name or remove a filter." : saved ?
              "Use the bookmark on any course to keep it here for your next trip." :
              "Share a round to help other members plan theirs."}</p>
            <button type="button" onClick={() => update({view:"all"}, true)}>Browse all courses →</button>
          </div>
        )}
        {!waiting && more && <button type="button" className="et-lib-more"
          onClick={() => update({page:String(limit / pageSize + 1)})}>Show more courses</button>}
      </>}
      {showAddCourseModal && <AddCoursePlayedModal onClose={() => setShowAddCourseModal(false)}
        onSubmitted={() => setRefresh(n => n+1)} />}
    </section>
  );
}
