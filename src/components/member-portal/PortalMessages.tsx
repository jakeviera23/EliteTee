import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { earlyStageCopy, messagesCopy } from "../../data/portalSocial";
import {
  buildApprovedMemberIdentityMap,
  fetchApprovedMemberProfilesByUserIds,
} from "../../lib/memberProfiles";
import {
  buildDirectConversationSummaries,
  extractDirectMessageParticipantUserIds,
  fetchDirectMessageThread,
  fetchDirectPrivateMessages,
  isMemberFacingPrivateMessageError,
  markDirectMessagesAsRead,
  sendDirectPrivateMessage,
} from "../../lib/privateMessages";
import {
  PRIVATE_MESSAGE_IMAGE_MAX_COUNT,
  validatePrivateMessageImageFile,
  validatePrivateMessageImageFiles,
} from "../../lib/privateMessageMedia";
import { memberFacingPortalError } from "../../lib/portalErrorDisplay";
import {
  isMessageThreadNearBottom,
  scrollMessageThreadToBottom,
} from "../../lib/messageThreadScroll";
import type { DirectConversationSummary, PrivateMessageRecord } from "../../types/privateMessage";
import { getCurrentAuthUserId } from "../../lib/authUserLinking";
import type { ViewMemberProfileHandler } from "../../types/memberProfileNavigation";
import { EditablePrivateMessage } from "./EditablePrivateMessage";
import { MemberClubAvatar } from "./MemberClubAvatar";
import { NewConversationModal } from "./NewConversationModal";
import { BlockMemberDialog } from "../safety/BlockMemberDialog";
import { ReportContentDialog } from "../safety/ReportContentDialog";
import "../../member-portal-messages.css";

type PortalMessagesProps = {
  unreadCount?: number;
  initialConversation?: {
    draft?: string;
    otherUserId: string;
    otherUserName: string;
  } | null;
  onInitialConversationOpened?: () => void;
  onViewMemberProfile?: ViewMemberProfileHandler;
  onDiscoverMembers?: () => void;
  /** Called after messages are marked read so shell badges can refresh. */
  onInboxChanged?: () => void;
};

const MESSAGE_POLL_INTERVAL_MS = 15_000;

function buildThreadSignature(messages: PrivateMessageRecord[]) {
  return messages
    .map((message) => `${message.id}:${message.edited_at ?? ""}:${message.read_at ?? ""}`)
    .join("|");
}

type ActiveConversation = {
  otherUserId: string;
  otherUserName: string;
};

type PendingImage = {
  id: string;
  file: File;
  previewUrl: string;
};

function formatMessageTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatThreadMemberMeta(summary: DirectConversationSummary | null | undefined) {
  if (!summary) return "";
  const parts = [summary.otherUserPrimaryClub?.trim(), summary.otherUserBasedIn?.trim()].filter(
    Boolean,
  );
  return parts.join(" · ");
}

export function PortalMessages({
  unreadCount: _unreadCount = 0,
  initialConversation = null,
  onInitialConversationOpened,
  onViewMemberProfile,
  onDiscoverMembers,
  onInboxChanged,
}: PortalMessagesProps) {
  const [showNewModal, setShowNewModal] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [conversations, setConversations] = useState<DirectConversationSummary[]>([]);
  const [activeConversation, setActiveConversation] = useState<ActiveConversation | null>(null);
  const [threadMessages, setThreadMessages] = useState<PrivateMessageRecord[]>([]);
  const [reportTarget, setReportTarget] = useState<{
    type: "private_message" | "member_profile";
    id: string;
    label: string;
  } | null>(null);
  const [blockOpen, setBlockOpen] = useState(false);
  const [composeText, setComposeText] = useState("");
  const [pendingImages, setPendingImages] = useState<PendingImage[]>([]);
  const [isLoadingInbox, setIsLoadingInbox] = useState(true);
  const [isLoadingThread, setIsLoadingThread] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [inboxError, setInboxError] = useState<string | null>(null);
  const [threadError, setThreadError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const composeInputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const threadScrollRef = useRef<HTMLDivElement>(null);
  /** When true, thread updates should keep the newest messages in view. */
  const shouldStickToBottomRef = useRef(true);
  const onInboxChangedRef = useRef(onInboxChanged);
  const activeOtherUserIdRef = useRef<string | null>(null);
  const threadMessagesRef = useRef<PrivateMessageRecord[]>([]);

  useEffect(() => {
    onInboxChangedRef.current = onInboxChanged;
  }, [onInboxChanged]);

  useEffect(() => {
    activeOtherUserIdRef.current = activeConversation?.otherUserId ?? null;
  }, [activeConversation]);

  useEffect(() => {
    threadMessagesRef.current = threadMessages;
  }, [threadMessages]);

  const canSend = Boolean(composeText.trim() || pendingImages.length > 0);

  useEffect(() => {
    return () => {
      for (const image of pendingImages) {
        URL.revokeObjectURL(image.previewUrl);
      }
    };
  }, [pendingImages]);

  const loadInbox = useCallback(async (options?: { silent?: boolean }) => {
    const silent = options?.silent ?? false;
    if (!silent) {
      setIsLoadingInbox(true);
      setInboxError(null);
    }

    const { userId } = await getCurrentAuthUserId();
    setCurrentUserId(userId ?? null);

    if (!userId) {
      setConversations([]);
      setIsLoadingInbox(false);
      return;
    }

    const { data, error } = await fetchDirectPrivateMessages();

    if (error) {
      console.error("[PortalMessages] failed to load inbox", error.message);
      if (!silent) {
        setInboxError("Messages could not be loaded right now.");
        setConversations([]);
        setIsLoadingInbox(false);
      }
      return;
    }

    if (silent) setInboxError(null);

    const messages = data ?? [];
    const participantIds = extractDirectMessageParticipantUserIds(messages, userId);
    const { data: profiles, error: profileError } =
      await fetchApprovedMemberProfilesByUserIds(participantIds);

    if (profileError) {
      console.error("[PortalMessages] failed to hydrate conversation identities", {
        message: profileError.message,
        participantIds,
      });
    }

    const memberIdentitiesByUserId = buildApprovedMemberIdentityMap(profiles ?? []);

    setConversations(
      buildDirectConversationSummaries({
        messages,
        currentUserId: userId,
        memberIdentitiesByUserId,
      }),
    );

    setIsLoadingInbox(false);
  }, []);

  const loadThread = useCallback(
    async (otherUserId: string, options?: { silent?: boolean }) => {
      const silent = options?.silent ?? false;
      if (!silent) {
        setIsLoadingThread(true);
        setThreadError(null);
      }

      const { data, error } = await fetchDirectMessageThread(otherUserId);

      if (activeOtherUserIdRef.current !== otherUserId) return;

      if (error) {
        console.error("[PortalMessages] failed to load thread", error.message);
        if (!silent) {
          setThreadError("This conversation could not be loaded right now.");
          setThreadMessages([]);
          setIsLoadingThread(false);
        }
        return;
      }

      setThreadMessages(data);
      await markDirectMessagesAsRead(otherUserId);
      setIsLoadingThread(false);
      await loadInbox({ silent: true });
      onInboxChangedRef.current?.();
    },
    [loadInbox],
  );

  useEffect(() => {
    void loadInbox();
  }, [loadInbox]);

  const refreshActiveThreadSilently = useCallback(async (otherUserId: string) => {
    const { data, error } = await fetchDirectMessageThread(otherUserId);
    if (error || activeOtherUserIdRef.current !== otherUserId) return;
    if (buildThreadSignature(data) === buildThreadSignature(threadMessagesRef.current)) return;

    setThreadMessages(data);
    await markDirectMessagesAsRead(otherUserId);
    onInboxChangedRef.current?.();
  }, []);

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (activeConversation && !isLoadingThread && !isSending) {
        void refreshActiveThreadSilently(activeConversation.otherUserId);
      }
      void loadInbox({ silent: true });
    }, MESSAGE_POLL_INTERVAL_MS);

    return () => window.clearInterval(intervalId);
  }, [activeConversation, isLoadingThread, isSending, loadInbox, refreshActiveThreadSilently]);

  useEffect(() => {
    if (!initialConversation) return;
    setSendError(null);
    setComposeText(initialConversation.draft ?? "");
    shouldStickToBottomRef.current = true;
    setActiveConversation({
      otherUserId: initialConversation.otherUserId,
      otherUserName: initialConversation.otherUserName,
    });
    onInitialConversationOpened?.();
  }, [initialConversation, onInitialConversationOpened]);

  useEffect(() => {
    if (!activeConversation) return;
    void loadThread(activeConversation.otherUserId);
  }, [activeConversation, loadThread]);

  useEffect(() => {
    if (!activeConversation || isLoadingThread || threadError) return;
    if (!shouldStickToBottomRef.current) return;

    const frameId = window.requestAnimationFrame(() => {
      const scroller = threadScrollRef.current;
      if (scroller) scrollMessageThreadToBottom(scroller);
    });

    return () => window.cancelAnimationFrame(frameId);
  }, [activeConversation, isLoadingThread, threadError, threadMessages]);

  useEffect(() => {
    if (!activeConversation || isLoadingThread) return;

    const timerId = window.setTimeout(() => {
      composeInputRef.current?.focus({ preventScroll: true });
    }, 120);

    return () => window.clearTimeout(timerId);
  }, [activeConversation?.otherUserId, isLoadingThread]);

  useEffect(() => {
    const textarea = composeInputRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 136)}px`;
  }, [composeText, activeConversation?.otherUserId]);

  const hasConversations = conversations.length > 0;
  const showMobileThread = Boolean(activeConversation);

  const activeSummary = useMemo(
    () =>
      activeConversation
        ? conversations.find((item) => item.otherUserId === activeConversation.otherUserId)
        : null,
    [activeConversation, conversations],
  );

  const threadMemberMeta = formatThreadMemberMeta(activeSummary);

  function openConversation(otherUserId: string, otherUserName: string) {
    setSendError(null);
    setComposeText("");
    shouldStickToBottomRef.current = true;
    setActiveConversation({ otherUserId, otherUserName });
  }

  function openConversationFromSummary(conversation: DirectConversationSummary) {
    openConversation(conversation.otherUserId, conversation.otherUserName);
  }

  function closeConversation() {
    setSendError(null);
    setComposeText("");
    setActiveConversation(null);
  }

  function handleThreadScroll() {
    const scroller = threadScrollRef.current;
    if (!scroller) return;
    shouldStickToBottomRef.current = isMessageThreadNearBottom(scroller);
  }

  function handleViewActiveProfile() {
    if (!activeConversation || !onViewMemberProfile) return;
    onViewMemberProfile(activeConversation.otherUserId, activeConversation.otherUserName);
  }

  function handleStartConversation(receiverUserId: string, memberName: string) {
    setShowNewModal(false);
    openConversation(receiverUserId, memberName);
  }

  function handleMessageEdited(updated: PrivateMessageRecord) {
    setThreadMessages((current) =>
      current.map((message) => (message.id === updated.id ? updated : message)),
    );

    setConversations((current) =>
      current.map((conversation) => {
        if (conversation.otherUserId !== activeConversation?.otherUserId) {
          return conversation;
        }

        if (conversation.lastMessageAt !== updated.created_at) {
          return conversation;
        }

        return {
          ...conversation,
          lastMessageBody: updated.body,
          lastMessageWasEdited: Boolean(updated.edited_at),
        };
      }),
    );
  }

  async function handleSendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeConversation || isSending || !canSend) return;

    const files = pendingImages.map((image) => image.file);
    const validationError = validatePrivateMessageImageFiles(files);
    if (validationError) {
      setSendError(validationError);
      return;
    }

    setIsSending(true);
    setSendError(null);

    const { error } = await sendDirectPrivateMessage({
      receiverUserId: activeConversation.otherUserId,
      body: composeText,
      imageFiles: files,
    });

    setIsSending(false);

    if (error) {
      console.error("[PortalMessages] failed to send message", error.message);
      setSendError(
        isMemberFacingPrivateMessageError(error.message)
          ? error.message
          : memberFacingPortalError(error.message, "message"),
      );
      return;
    }

    setComposeText("");
    setPendingImages((current) => {
      for (const image of current) URL.revokeObjectURL(image.previewUrl);
      return [];
    });
    if (fileInputRef.current) fileInputRef.current.value = "";
    shouldStickToBottomRef.current = true;
    await loadThread(activeConversation.otherUserId, { silent: true });
  }

  function handleComposeKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }

  function handlePickImages(event: React.ChangeEvent<HTMLInputElement>) {
    const selected = [...(event.target.files ?? [])];
    if (selected.length === 0) return;

    setSendError(null);
    setPendingImages((current) => {
      const remainingSlots = PRIVATE_MESSAGE_IMAGE_MAX_COUNT - current.length;
      if (remainingSlots <= 0) {
        setSendError("You can attach up to 3 images.");
        return current;
      }

      const accepted: PendingImage[] = [];
      for (const file of selected.slice(0, remainingSlots)) {
        const error = validatePrivateMessageImageFile(file);
        if (error) {
          setSendError(error);
          continue;
        }
        accepted.push({
          id: crypto.randomUUID(),
          file,
          previewUrl: URL.createObjectURL(file),
        });
      }

      if (selected.length > remainingSlots) {
        setSendError("You can attach up to 3 images.");
      }

      return [...current, ...accepted];
    });

    event.target.value = "";
  }

  function removePendingImage(id: string) {
    setPendingImages((current) => {
      const next: PendingImage[] = [];
      for (const image of current) {
        if (image.id === id) {
          URL.revokeObjectURL(image.previewUrl);
        } else {
          next.push(image);
        }
      }
      return next;
    });
  }

  return (
    <section className="et-messages" aria-labelledby="messages-heading">
      <header className="et-messages-header">
        <div className="et-messages-header-copy">
          <p className="et-messages-eyebrow">{messagesCopy.eyebrow}</p>
          <h2 id="messages-heading" className="et-messages-title">
            {messagesCopy.title}
          </h2>
          <p className="et-messages-lead">{messagesCopy.lead}</p>
        </div>
        <button
          type="button"
          className="et-btn et-btn--forest"
          onClick={() => setShowNewModal(true)}
        >
          {messagesCopy.newConversation}
        </button>
      </header>

      {inboxError ? (
        <p className="et-messages-alert" role="alert">
          {inboxError}
        </p>
      ) : null}

      <div className="et-messages-layout">
        <aside
          className={`et-messages-sidebar${showMobileThread ? " is-hidden-mobile" : ""}`}
          aria-label="Conversations"
        >
          {isLoadingInbox ? (
            <p className="et-messages-loading">{messagesCopy.loadingInbox}</p>
          ) : null}

          {!isLoadingInbox && !hasConversations ? (
            <div className="et-messages-empty">
              <p className="et-messages-empty-title">{earlyStageCopy.messagesEmptyTitle}</p>
              <p className="et-messages-empty-copy">{earlyStageCopy.messagesEmptyBody}</p>
              <p className="et-messages-empty-copy">{earlyStageCopy.messagesEmptyNote}</p>
              {onDiscoverMembers ? (
                <button
                  type="button"
                  className="et-btn et-btn--forest et-btn--sm"
                  onClick={onDiscoverMembers}
                >
                  {earlyStageCopy.discoverMembersCta}
                </button>
              ) : null}
            </div>
          ) : null}

          {!isLoadingInbox && hasConversations ? (
            <div className="et-messages-list">
              {conversations.map((conversation) => {
                const isSelected =
                  activeConversation?.otherUserId === conversation.otherUserId;
                const previewPrefix = conversation.lastMessageWasEdited ? "Edited · " : "";

                return (
                  <button
                    key={conversation.otherUserId}
                    type="button"
                    className={`et-messages-conversation${isSelected ? " is-selected" : ""}`}
                    onClick={() => openConversationFromSummary(conversation)}
                    aria-current={isSelected ? "true" : undefined}
                  >
                    <MemberClubAvatar
                      member={{ club_logo_url: conversation.otherUserPhotoUrl ?? null }}
                      name={conversation.otherUserName}
                      size="sm"
                    />
                    <span className="et-messages-conversation-copy">
                      <span className="et-messages-conversation-top">
                        <span className="et-messages-conversation-name">
                          {conversation.otherUserName}
                          {conversation.otherUserFoundingNumber ? (
                            <span className="et-messages-founding-badge">
                              {conversation.otherUserFoundingNumber}
                            </span>
                          ) : null}
                          {conversation.unreadCount > 0 ? (
                            conversation.unreadCount > 1 ? (
                              <span className="et-messages-unread-count" aria-label={`${conversation.unreadCount} unread`}>
                                {conversation.unreadCount}
                              </span>
                            ) : (
                              <span className="et-messages-unread-dot" aria-label="Unread" />
                            )
                          ) : null}
                        </span>
                        <time dateTime={conversation.lastMessageAt}>
                          {formatMessageTime(conversation.lastMessageAt)}
                        </time>
                      </span>
                      <p
                        className={`et-messages-preview${
                          conversation.unreadCount > 0 ? " is-unread" : ""
                        }`}
                      >
                        {conversation.lastMessageWasEdited ? (
                          <span className="et-messages-preview-edited">{previewPrefix}</span>
                        ) : null}
                        {conversation.lastMessageBody}
                      </p>
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </aside>

        <div
          className={`et-messages-panel${showMobileThread ? " is-visible-mobile" : ""}`}
        >
          {!activeConversation ? (
            <div className="et-messages-panel-placeholder">
              <p className="et-messages-panel-placeholder-title">{messagesCopy.selectThread}</p>
              <p className="et-messages-panel-placeholder-copy">{messagesCopy.selectThreadHint}</p>
            </div>
          ) : (
            <>
              <header className="et-messages-thread-head">
                <button
                  type="button"
                  className="et-messages-back"
                  onClick={closeConversation}
                  aria-label={messagesCopy.backToList}
                >
                  ‹
                </button>
                {onViewMemberProfile ? (
                  <button
                    type="button"
                    className="et-messages-thread-identity"
                    onClick={handleViewActiveProfile}
                    aria-label={`View ${activeConversation.otherUserName}'s profile`}
                  >
                    <MemberClubAvatar
                      member={{
                        club_logo_url: activeSummary?.otherUserPhotoUrl ?? null,
                      }}
                      name={activeConversation.otherUserName}
                      size="sm"
                    />
                    <div className="et-messages-thread-identity-copy">
                      <span className="et-messages-thread-name">{activeConversation.otherUserName}</span>
                      {threadMemberMeta ? (
                        <span className="et-messages-thread-meta">{threadMemberMeta}</span>
                      ) : activeSummary?.otherUserFoundingNumber ? (
                        <span className="et-messages-thread-meta">
                          {activeSummary.otherUserFoundingNumber}
                        </span>
                      ) : null}
                    </div>
                  </button>
                ) : (
                  <div className="et-messages-thread-identity">
                    <MemberClubAvatar
                      member={{
                        club_logo_url: activeSummary?.otherUserPhotoUrl ?? null,
                      }}
                      name={activeConversation.otherUserName}
                      size="sm"
                    />
                    <div className="et-messages-thread-identity-copy">
                      <h3 className="et-messages-thread-name">{activeConversation.otherUserName}</h3>
                      {threadMemberMeta ? (
                        <p className="et-messages-thread-meta">{threadMemberMeta}</p>
                      ) : activeSummary?.otherUserFoundingNumber ? (
                        <p className="et-messages-thread-meta">
                          {activeSummary.otherUserFoundingNumber}
                        </p>
                      ) : null}
                    </div>
                  </div>
                )}
                <div className="et-messages-thread-actions">
                  {onViewMemberProfile ? (
                    <button
                      type="button"
                      className="et-btn et-btn--secondary et-btn--sm"
                      onClick={handleViewActiveProfile}
                    >
                      {messagesCopy.viewProfile}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="et-btn et-btn--secondary et-btn--sm"
                    onClick={() =>
                      setReportTarget({
                        type: "member_profile",
                        id: activeConversation.otherUserId,
                        label: activeConversation.otherUserName,
                      })
                    }
                  >
                    Report
                  </button>
                  <button
                    type="button"
                    className="et-btn et-btn--secondary et-btn--sm"
                    onClick={() => setBlockOpen(true)}
                  >
                    Block
                  </button>
                </div>
              </header>

              <div
                className="et-messages-thread-scroll"
                ref={threadScrollRef}
                onScroll={handleThreadScroll}
              >
                {isLoadingThread ? (
                  <p className="et-messages-loading">{messagesCopy.loadingThread}</p>
                ) : null}

                {threadError ? (
                  <div className="et-messages-thread-error">
                    <p className="et-messages-alert" role="alert">
                      {threadError}
                    </p>
                    <button
                      type="button"
                      className="et-btn et-btn--secondary et-btn--sm"
                      onClick={() => void loadThread(activeConversation.otherUserId)}
                    >
                      {messagesCopy.retryThread}
                    </button>
                  </div>
                ) : null}

                {!isLoadingThread && !threadError && threadMessages.length === 0 ? (
                  <div className="et-messages-thread-empty">
                    <p className="et-messages-thread-empty-title">{messagesCopy.threadEmptyTitle}</p>
                    <p className="et-messages-thread-empty-copy">
                      Send the first note to {activeConversation.otherUserName}.
                    </p>
                  </div>
                ) : null}

                <ul className="et-messages-thread" aria-live="polite">
                  {threadMessages.map((message) => {
                    const isOwn = message.sender_id === currentUserId;
                    return (
                      <li
                        key={message.id}
                        className={`et-messages-bubble et-messages-bubble--${
                          isOwn ? "me" : "them"
                        }`}
                      >
                        <EditablePrivateMessage
                          message={message}
                          isOwn={isOwn}
                          formatTime={formatMessageTime}
                          bubbleClassName="et-messages-bubble-inner"
                          onEdited={handleMessageEdited}
                        />
                        {!isOwn ? (
                          <button
                            type="button"
                            className="et-messages-report-btn"
                            onClick={() =>
                              setReportTarget({
                                type: "private_message",
                                id: message.id,
                                label: "this message",
                              })
                            }
                          >
                            Report
                          </button>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </div>

              <form className="et-messages-compose" onSubmit={handleSendMessage}>
                {pendingImages.length > 0 ? (
                  <div className="et-messages-compose-previews" aria-label="Selected images">
                    {pendingImages.map((image) => (
                      <div key={image.id} className="et-messages-compose-preview">
                        <img src={image.previewUrl} alt="" />
                        <button
                          type="button"
                          className="et-messages-compose-preview-remove"
                          onClick={() => removePendingImage(image.id)}
                          aria-label="Remove image"
                          disabled={isSending}
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}
                <div className="et-messages-compose-row">
                  <label className="visually-hidden" htmlFor="messages-compose-input">
                    {messagesCopy.composeLabel}
                  </label>
                  <button
                    type="button"
                    className="et-messages-attach"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={
                      isSending ||
                      isLoadingThread ||
                      pendingImages.length >= PRIVATE_MESSAGE_IMAGE_MAX_COUNT
                    }
                    aria-label="Attach photos"
                    title="Attach photos"
                  >
                    ＋
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    hidden
                    onChange={handlePickImages}
                  />
                  <textarea
                    id="messages-compose-input"
                    ref={composeInputRef}
                    className="et-messages-compose-input"
                    rows={1}
                    value={composeText}
                    onChange={(event) => setComposeText(event.target.value)}
                    onKeyDown={handleComposeKeyDown}
                    placeholder={messagesCopy.composePlaceholder(activeConversation.otherUserName)}
                    disabled={isSending || isLoadingThread}
                    aria-label={messagesCopy.composeLabel}
                  />
                  <button
                    type="submit"
                    className="et-btn et-btn--forest et-messages-send"
                    disabled={isSending || !canSend || isLoadingThread}
                    aria-label={messagesCopy.send}
                  >
                    {isSending ? messagesCopy.sending : messagesCopy.send}
                  </button>
                </div>
                {sendError ? (
                  <p className="et-messages-send-error" role="alert">
                    {sendError}
                  </p>
                ) : null}
              </form>
            </>
          )}
        </div>
      </div>

      {showNewModal ? (
        <NewConversationModal
          onClose={() => setShowNewModal(false)}
          onStart={handleStartConversation}
        />
      ) : null}

      {reportTarget ? (
        <ReportContentDialog
          open
          targetType={reportTarget.type}
          targetId={reportTarget.id}
          targetLabel={reportTarget.label}
          onClose={() => setReportTarget(null)}
        />
      ) : null}

      {blockOpen && activeConversation ? (
        <BlockMemberDialog
          open
          memberUserId={activeConversation.otherUserId}
          memberName={activeConversation.otherUserName}
          onClose={() => setBlockOpen(false)}
          onBlocked={() => {
            const blockedId = activeConversation.otherUserId;
            setConversations((current) =>
              current.filter((conversation) => conversation.otherUserId !== blockedId),
            );
            setActiveConversation(null);
            setThreadMessages([]);
          }}
        />
      ) : null}
    </section>
  );
}
