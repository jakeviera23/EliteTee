import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { photos } from "../../assets/photos";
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
  const [composerAuthor, setComposerAuthor] = useState(() => buildComposerAuthor(null));
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [viewerIsAdmin, setViewerIsAdmin] = useState(false);
  const [view, setView] = useState<(typeof feedViews)[number][0]>("all");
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
  const matchingPosts = visibleMemberPosts.filter(
    (post) => selectedView === "all" || post.composerPostType === selectedView,
  );
  const hasMemberPosts = matchingPosts.length > 0;

  return (
    <section className="et-feed et-feed-card-scope" aria-labelledby="feed-heading">
      <header className="et-feed-masthead et-animate-fade-up">
        <div className="et-feed-masthead-copy">
          <p className="et-feed-masthead-eyebrow">
            <span className="et-feed-masthead-rule" aria-hidden="true" />
            The Clubhouse
          </p>
          <h2 id="feed-heading" className="et-feed-title et-feed-masthead-title">
            Your next round
          </h2>
          <p className="et-feed-masthead-lead">
            Find a playing partner, plan a trip or share a course worth playing.
          </p>
        </div>
        <div className="et-feed-masthead-media" aria-hidden="true">
          <img
            src={photos.coastAerial}
            alt=""
            width={1024}
            height={682}
            decoding="async"
          />
        </div>
      </header>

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
                  setMemberPosts((current) =>
                    current.filter((post) => post.authorUserId !== userId),
                  );
                }}
              />
            ))}
          </div>
        ) : null}

        {!isLoadingPosts && !hasMemberPosts && !postsError && selectedView !== "all" && (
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

        {!isLoadingPosts && hasMore ? (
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
