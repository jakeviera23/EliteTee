import { gameMatches } from "../../lib/playBoard";
import "./benefits.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ClubBriefing } from "./ClubBriefing";
import type { MemberProfileRecord } from "../../types/memberProfileRecord";
import type { FeedPost } from "../../data/portalSocial";
import { earlyStageCopy } from "../../data/portalSocial";
import { getFounderWelcomePost } from "../../data/feedMockData";
import {
  dedupeFeedPosts,
  fetchMemberFeedPage,
  type MemberFeedCursor,
} from "../../lib/memberFeedPosts";
import { shouldSuppressFeedPostFromMemberStream } from "../../lib/feedContentAudit";
import { mergeFeedPostAfterEdit } from "../../lib/feedPostEditing";
import { fetchOwnMemberProfile } from "../../lib/memberProfiles";
import { getCurrentAuthUserId } from "../../lib/authUserLinking";
import { isAdminEmail } from "../../lib/admin";
import { buildComposerAuthor } from "../../lib/portalProfileDisplay";
import { resolveMemberProfileMedia } from "../../lib/memberProfileMedia";
import { isSupabaseConfigured, supabase } from "../../lib/supabase";
import type { ViewMemberProfileHandler } from "../../types/memberProfileNavigation";
import { FeedCard } from "./FeedCard";
import { FeedComposer } from "./FeedComposer";
import { FeedGettingStarted } from "./FeedGettingStarted";
import { usePortalToast } from "./PortalToastProvider";
import type { FirstSessionActionId } from "../../lib/firstSessionActivation";

import "./clubhouse.css";

const feedViews = [
  ["all", "All posts"],
  ["play", "Find a game"],
  ["looking-for-game", "Game requests"],
  ["traveling", "Travel plans"],
  ["round-review", "Rounds"],
] as const;

type PortalFeedProps = {
  showComposer?: boolean;
  composerId?: string;
  isActive?: boolean;
  focusPostId?: string | null;
  onFocusPostConsumed?: () => void;
  onMessageAuthor?: (userId: string, name: string, draft: string) => void;
  onViewMemberProfile?: ViewMemberProfileHandler;
  onFirstSessionAction?: (actionId: FirstSessionActionId) => void;
};

export function PortalFeed({
  showComposer = true,
  composerId = "feed-composer",
  isActive = true,
  focusPostId = null,
  onFocusPostConsumed,
  onMessageAuthor,
  onViewMemberProfile,
  onFirstSessionAction,
}: PortalFeedProps) {
  const { showToast } = usePortalToast();
  const [viewer, setViewer] = useState<MemberProfileRecord | null>(null);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [composerAuthor, setComposerAuthor] = useState(() => buildComposerAuthor(null));
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [viewerIsAdmin, setViewerIsAdmin] = useState(false);
  const [view, setView] = useState<(typeof feedViews)[number][0]>("all");
  const [area, setArea] = useState("");
  const [days, setDays] = useState(30);
  const [kind, setKind] = useState("");
  const [memberPosts, setMemberPosts] = useState<FeedPost[]>([]);
  const [nextCursor, setNextCursor] = useState<MemberFeedCursor | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [isLoadingPosts, setIsLoadingPosts] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [postsError, setPostsError] = useState<string | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const hasLoadedInitialRef = useRef(false);

  const loadAuthor = useCallback(async () => {
    const [{ data }, { userId }] = await Promise.all([
      fetchOwnMemberProfile(),
      getCurrentAuthUserId(),
    ]);
    setCurrentUserId(userId ?? null);
    setViewer(data ?? null);

    if (isSupabaseConfigured && supabase) {
      const { data: sessionData } = await supabase.auth.getSession();
      setViewerIsAdmin(isAdminEmail(sessionData.session?.user.email));
    } else {
      setViewerIsAdmin(false);
    }

    const media = await resolveMemberProfileMedia(data);
    setComposerAuthor(buildComposerAuthor(data, undefined, media));
  }, []);

  const loadInitialPage = useCallback(async () => {
    setIsLoadingPosts(true);
    setPostsError(null);
    setLoadMoreError(null);

    const { data, nextCursor: cursor, hasMore: moreAvailable, error } =
      await fetchMemberFeedPage();

    if (error) {
      console.error("[PortalFeed] failed to load posts", error.message);
      setPostsError("Member posts could not be loaded right now.");
      setMemberPosts([]);
      setNextCursor(null);
      setHasMore(false);
      setIsLoadingPosts(false);
      return;
    }

    setMemberPosts(data);
    setNextCursor(cursor);
    setHasMore(moreAvailable);
    setIsLoadingPosts(false);
  }, []);

  useEffect(() => {
    void loadAuthor();
  }, [loadAuthor]);

  useEffect(() => {
    if (!isActive) return;
    if (hasLoadedInitialRef.current) return;

    hasLoadedInitialRef.current = true;
    void loadInitialPage();
  }, [isActive, loadInitialPage]);

  useEffect(() => {
    if (!isActive || !focusPostId) return;

    setView("all");
    const focusElement = () => {
      const element = document.getElementById(`feed-post-${focusPostId}`);
      if (!element) return false;

      element.scrollIntoView({ behavior: "smooth", block: "center" });
      element.classList.add("feed-card--focused");
      window.setTimeout(() => element.classList.remove("feed-card--focused"), 2400);
      onFocusPostConsumed?.();
      return true;
    };

    if (focusElement()) return;

    const timer = window.setTimeout(() => {
      focusElement();
    }, 400);

    return () => window.clearTimeout(timer);
  }, [focusPostId, isActive, memberPosts, onFocusPostConsumed]);

  async function loadMorePosts() {
    if (!hasMore || isLoadingMore || !nextCursor) return;

    setIsLoadingMore(true);
    setLoadMoreError(null);

    const { data, nextCursor: cursor, hasMore: moreAvailable, error } =
      await fetchMemberFeedPage({ cursor: nextCursor });

    if (error) {
      console.error("[PortalFeed] failed to load more posts", error.message);
      setLoadMoreError("Older posts could not be loaded. Try again.");
      setIsLoadingMore(false);
      return;
    }

    setMemberPosts((current) => dedupeFeedPosts([...current, ...data]));
    setNextCursor(cursor);
    setHasMore(moreAvailable);
    setIsLoadingMore(false);
  }

  function handlePosted(newPost?: FeedPost) {
    setView("all");
    showToast("Post shared");

    if (newPost) {
      setMemberPosts((current) => dedupeFeedPosts([newPost, ...current]));
      return;
    }

    void loadInitialPage();
  }

  function handlePostUpdated(updatedPost: FeedPost) {
    setMemberPosts((current) =>
      current.map((post) =>
        post.id === updatedPost.id ? mergeFeedPostAfterEdit(post, updatedPost) : post,
      ),
    );
  }

  function handlePostDeleted(postId: string) {
    setMemberPosts((current) => current.filter((post) => post.id !== postId));
  }

  const founderWelcome = useMemo(() => getFounderWelcomePost(), []);
  const visibleMemberPosts = useMemo(
    () => memberPosts.filter((post) => !shouldSuppressFeedPostFromMemberStream(post)),
    [memberPosts],
  );
  const selectedView = focusPostId ? "all" : view;
  const board = selectedView === "play";
  const inWindow = !nextCursor || Date.parse(nextCursor.createdAt) >= Date.now() - days * 86400000;
  const canPage = hasMore && (!board || inWindow);
  const matchingPosts = board ? gameMatches(visibleMemberPosts, area, days, kind) : visibleMemberPosts.filter(
    (post) => selectedView === "all" || post.composerPostType === selectedView,
  );
  const hasMemberPosts = matchingPosts.length > 0;

  return (
    <section className="et-feed et-feed-card-scope" aria-labelledby="feed-heading">
      {isActive && (
        <ClubBriefing viewer={viewer} posts={visibleMemberPosts} excluded={excluded}
          discover={() => onFirstSessionAction?.("discover")}
          profile={(id, name) => onViewMemberProfile?.(id, name)}
          read={(id) => {
            setView("all");
            requestAnimationFrame(() => document.getElementById("feed-post-" + id)?.scrollIntoView({block:"center"}));
          }}
        />
      )}

      {onFirstSessionAction ? (
        <div className="et-animate-fade-up et-animate-delay-1">
          <FeedGettingStarted onAction={onFirstSessionAction} />
        </div>
      ) : null}

      {showComposer ? (
        <div className="et-feed-composer-wrap et-animate-fade-up et-animate-delay-1">
          <FeedComposer id={composerId} author={composerAuthor} onPosted={handlePosted} />
        </div>
      ) : null}

      <section className="et-feed-stream" aria-label="Member posts">
        <div className="et-round-tabs" role="group" aria-label="Filter member posts">
          {feedViews.map(([key, label]) => (
            <button type="button" key={key} aria-pressed={selectedView === key}
              onClick={() => { onFocusPostConsumed?.(); setView(key); }}>
              {label}
            </button>
          ))}
        </div>
        {board && <section className="et-book et-games" aria-label="Playing opportunities">
          <h2>Find a game</h2>
          <p>Search game requests and travel plans by posting date. Confirm availability with the golfer.</p>
          <div className="et-benefit-fields">
            <label>Where or who<input type="search" placeholder="Course, town or golfer" value={area}
              onChange={event => setArea(event.target.value)} /></label>
            <label>Looking for<select value={kind} onChange={event => setKind(event.target.value)}>
              <option value="">Games and trips</option><option value="looking-for-game">Games</option>
              <option value="traveling">Travel plans</option>
            </select></label>
            <label>Posted<select value={days} onChange={event => setDays(Number(event.target.value))}>
              {[7,30,90].map(d => <option key={d} value={d}>Last {d} days</option>)}
            </select></label>
          </div>
          <div className="et-benefit-links">
            {viewer?.based_in?.trim() && <button type="button" onClick={() => setArea(viewer.based_in.split(",")[0]!.trim())}>
              Search {viewer.based_in.split(",")[0]}
            </button>}
            <button type="button" onClick={() => {setArea("");setKind("");setDays(30);}}>Reset</button>
            {showComposer && <button type="button" onClick={() => {
              const composer = document.getElementById(composerId);
              composer?.querySelector<HTMLButtonElement>("[data-game-request]")?.click();
              composer?.scrollIntoView({block:"center"});
            }}>Post a game request ↗</button>}
          </div>
          <p role="status">{matchingPosts.length} matching posts{canPage ? " so far" : ""}</p>
          {canPage && <button type="button" className="et-benefit-action" disabled={isLoadingMore}
            onClick={() => void loadMorePosts()}>{isLoadingMore ? "Searching…" : "Search older posts"}</button>}
        </section>}
        {selectedView === "all" && (
          <details className="et-founder-note">
            <summary>Welcome to EliteTee · A note from Jake</summary>
            <div className="et-feed-list et-feed-list--founder">
              <FeedCard post={founderWelcome} index={0} variant="founder" onToast={showToast} />
            </div>
          </details>
        )}

        {isLoadingPosts ? (
          <div className="et-loading et-feed-loading" aria-live="polite" aria-busy="true">
            <div className="et-loading__mark" aria-hidden="true" />
            <p className="et-loading__text">Loading member posts</p>
          </div>
        ) : null}

        {postsError ? (
          <div className="et-feed-error">
            <div className="et-alert et-alert--error" role="alert">
              <div>
                <p className="et-alert__title">Posts unavailable</p>
                <p className="et-alert__body">{postsError}</p>
              </div>
            </div>
            <button
              type="button"
              className="et-btn et-btn--secondary"
              onClick={() => void loadInitialPage()}
            >
              Retry
            </button>
          </div>
        ) : null}

        {!isLoadingPosts && hasMemberPosts ? (
          <div className="et-feed-list">
            {matchingPosts.map((post, index) => (
              <FeedCard
                key={post.id}
                post={post}
                index={index + 1}
                currentUserId={currentUserId}
                viewerIsAdmin={viewerIsAdmin}
                onToast={showToast}
                onViewAuthor={onViewMemberProfile}
                onMessageAuthor={onMessageAuthor}
                onPostUpdated={handlePostUpdated}
                onPostDeleted={handlePostDeleted}
                onAuthorBlocked={(userId) => {
                  setExcluded(ids => [...ids, userId]);
                  setMemberPosts((current) =>
                    current.filter((post) => post.authorUserId !== userId),
                  );
                }}
              />
            ))}
          </div>
        ) : null}

        {!isLoadingPosts && !hasMemberPosts && !postsError && !board && selectedView !== "all" && (
          <div className="et-feed-empty" role="status">
            <p className="et-feed-empty-title">
              {hasMore ? "No matches in the posts loaded so far" : "No posts in this category yet"}
            </p>
            <p className="et-feed-empty-lead">
              {hasMore ? "Load older posts below to continue looking." : "Start a conversation with the club above."}
            </p>
            <button type="button" className="et-btn et-btn--secondary" onClick={() => setView("all")}>
              See all posts
            </button>
          </div>
        )}

        {!isLoadingPosts && !hasMemberPosts && !postsError && selectedView === "all" ? (
          <div className="et-feed-empty">
            <p className="et-feed-empty-title">{earlyStageCopy.feedEmptyTitle}</p>
            <p className="et-feed-empty-lead">{earlyStageCopy.feedEmptyHint}</p>
            {onFirstSessionAction ? (
              <div className="et-feed-empty-actions">
                <button
                  type="button"
                  className="et-btn et-btn--forest et-btn--sm"
                  onClick={() => onFirstSessionAction("discover")}
                >
                  {earlyStageCopy.feedEmptyCta}
                </button>
                <button
                  type="button"
                  className="et-btn et-btn--secondary et-btn--sm"
                  onClick={() => onFirstSessionAction("share-experience")}
                >
                  {earlyStageCopy.feedEmptySecondaryCta}
                </button>
              </div>
            ) : null}
          </div>
        ) : null}

        {loadMoreError ? (
          <div className="et-feed-error">
            <div className="et-alert et-alert--warning" role="alert">
              <div>
                <p className="et-alert__title">Could not load older posts</p>
                <p className="et-alert__body">{loadMoreError}</p>
              </div>
            </div>
            <button
              type="button"
              className="et-btn et-btn--secondary"
              onClick={() => void loadMorePosts()}
            >
              Retry
            </button>
          </div>
        ) : null}

        {!isLoadingPosts && !board && hasMore ? (
          <button
            type="button"
            className="et-feed-load-more"
            onClick={() => void loadMorePosts()}
            disabled={isLoadingMore}
          >
            {isLoadingMore ? "Loading older posts…" : "Load more posts"}
          </button>
        ) : null}
      </section>
    </section>
  );
}
