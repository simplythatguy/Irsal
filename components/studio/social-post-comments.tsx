"use client";
import Image from "next/image";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { ArrowUpRight, MessageCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { socialWrite } from "@/lib/social-operation-client";
import { api } from "@/lib/client";
import {
  commentsUnavailable,
  type SocialComment,
  type SocialCommentsResponse,
  type SocialDelivery,
} from "@/lib/social-contract";
import { SocialVideo } from "./social-video";
import { ReadPlaceholder } from "./read-placeholder";
import { useReadCache } from "./read-cache";
import { momentLabel } from "@/lib/moment-label";

type CommentAttempt = { requestId: string; token: string } & (
  | { action: "reply"; message: string }
  | { action: "delete"; confirmed: true }
  | { action: "hide" | "unhide" | "like" | "unlike" }
);
type CommentDraft = {
  reply: string;
  editing: boolean;
  error: string;
  pending: CommentAttempt | null;
};
const emptyCommentDraft: CommentDraft = {
  reply: "",
  editing: false,
  error: "",
  pending: null,
};
const pendingCommentNotice =
  "This action has not been confirmed. Check its status before trying again.";

function CommentActions({
  comment,
  deliveryId,
  onReload,
}: {
  comment: SocialComment;
  deliveryId: string;
  onReload: () => void;
}) {
  const cache = useReadCache();
  const draftKey = `comment-action:${deliveryId}:${comment.id}`;
  const draft = useSyncExternalStore(
    useCallback(
      (changed) => cache.observeState(draftKey, changed),
      [cache, draftKey],
    ),
    useCallback(
      () => cache.peekState<CommentDraft>(draftKey) ?? emptyCommentDraft,
      [cache, draftKey],
    ),
    () => emptyCommentDraft,
  );
  const reply = draft.reply;
  const locked = draft.pending !== null;
  const editing = draft.editing;
  const error = locked
    ? [pendingCommentNotice, draft.error].filter(Boolean).join(" ")
    : draft.error;
  const [confirmDelete, setConfirmDelete] = useState(false),
    [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const rememberDraft = (next: CommentDraft) => {
    cache.rememberState(
      draftKey,
      next.reply || next.pending || next.editing || next.error ? next : null,
    );
  };
  const act = async (action: CommentAttempt["action"]) => {
    if (sending.current) return;
    const current =
      cache.peekState<CommentDraft>(draftKey) ?? emptyCommentDraft;
    let request = current.pending;
    const checking = request !== null;
    if (!request) {
      if (!comment.actions) return;
      const identity = {
        requestId: crypto.randomUUID(),
        token: comment.actions.token,
      };
      request =
        action === "reply"
          ? { ...identity, action, message: current.reply }
          : action === "delete"
            ? { ...identity, action, confirmed: true }
            : { ...identity, action };
    }
    sending.current = true;
    setBusy(true);
    rememberDraft({ ...current, pending: request, error: "" });
    const requestId = request.requestId;
    const settle = (next: CommentDraft) => {
      if (
        cache.peekState<CommentDraft>(draftKey)?.pending?.requestId !==
        requestId
      )
        return false;
      rememberDraft(next);
      return true;
    };
    try {
      const result = await socialWrite(
        `/api/publish/${deliveryId}/comments`,
        request,
        "POST",
        checking,
      );
      if (result.status === "accepted") {
        if (settle(emptyCommentDraft)) {
          setConfirmDelete(false);
          onReload();
        }
      } else {
        settle({
          ...current,
          pending: result.status === "failed" ? null : request,
          error: (result.error ?? "The action is still being checked.").slice(
            0,
            2000,
          ),
        });
      }
    } catch (e) {
      const safeToEdit =
        e instanceof Error && "safeToEdit" in e && e.safeToEdit === true;
      settle({
        ...current,
        pending: safeToEdit ? null : request,
        error:
          e instanceof Error
            ? e.message.slice(0, 2000)
            : "The action could not be confirmed.",
      });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  if (!comment.actions && !locked) return null;
  return (
    <div className="social-comment-actions">
      {!locked && !editing && !confirmDelete && (
        <>
          {comment.actions?.reply && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => rememberDraft({ ...draft, editing: true })}
            >
              Reply
            </Button>
          )}
          {comment.actions?.like && (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() =>
                void act(comment.actions?.liked ? "unlike" : "like")
              }
            >
              {comment.actions?.liked ? "Unlike" : "Like"}
            </Button>
          )}
          {comment.actions?.hide && (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => void act(comment.hidden ? "unhide" : "hide")}
            >
              {comment.hidden ? "Unhide" : "Hide"}
            </Button>
          )}
          {comment.actions?.remove && (
            <Button
              variant="ghost"
              size="sm"
              className="audience-delete"
              onClick={() => setConfirmDelete(true)}
            >
              Delete
            </Button>
          )}
        </>
      )}
      {editing && (
        <>
          <label className="field">
            Public reply
            <textarea
              value={reply}
              disabled={busy || locked}
              maxLength={2000}
              onChange={(e) =>
                rememberDraft({
                  ...draft,
                  reply: e.target.value,
                })
              }
            />
          </label>
          {!locked && (
            <div className="audience-actions">
              <Button
                variant="outline"
                size="sm"
                onClick={() => rememberDraft({ ...draft, editing: false })}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                disabled={busy || !reply.trim()}
                onClick={() => void act("reply")}
              >
                Send reply
              </Button>
            </div>
          )}
        </>
      )}
      {confirmDelete && !locked && (
        <>
          <p>Permanently delete this comment from the platform?</p>
          <div className="audience-actions">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setConfirmDelete(false)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={busy}
              onClick={() => void act("delete")}
            >
              Delete comment
            </Button>
          </div>
        </>
      )}
      {locked && (
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => void act(draft.pending?.action ?? "reply")}
        >
          {busy ? "Working…" : "Check action"}
        </Button>
      )}
      {error && (
        <p role="alert" className="inbox-error">
          {error}
        </p>
      )}
    </div>
  );
}
function Comment({
  comment,
  deliveryId,
  onReload,
}: {
  comment: SocialComment;
  deliveryId: string;
  onReload: () => void;
}) {
  return (
    <li className="social-post-comment">
      <span className="social-comment-avatar" aria-hidden="true">
        {comment.author.trim().slice(0, 1).toLocaleUpperCase() || "?"}
      </span>
      <div className="social-comment-content">
        <div className="social-comment-meta">
          <strong dir="auto">{comment.author}</strong>
          {comment.postedAt && (
            <time dateTime={comment.postedAt}>
              {momentLabel(comment.postedAt)}
            </time>
          )}
          {comment.hidden && <span>Hidden on platform</span>}
        </div>
        {comment.body && <p dir="auto">{comment.body}</p>}
        {comment.attachments.map((attachment, i) => (
          <div className="social-comment-attachment" key={attachment.url + i}>
            {attachment.type === "image" ? (
              <Image
                unoptimized
                src={attachment.url}
                alt="Comment attachment"
                width={480}
                height={320}
                loading="lazy"
              />
            ) : attachment.type === "video" ? (
              <SocialVideo
                src={attachment.url}
                controls
                preload="none"
                aria-label="Comment video"
              />
            ) : (
              <a
                href={attachment.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                View attachment <ArrowUpRight size={14} />
              </a>
            )}
          </div>
        ))}
        {comment.likes !== null && comment.likes > 0 && (
          <small className="social-muted">
            {comment.likes.toLocaleString()}{" "}
            {comment.likes === 1 ? "like" : "likes"}
          </small>
        )}
        <CommentActions
          comment={comment}
          deliveryId={deliveryId}
          onReload={onReload}
        />
        {comment.replies.length > 0 && (
          <details className="social-comment-thread">
            <summary>
              {comment.replies.length}{" "}
              {comment.replies.length === 1 ? "reply" : "replies"}
            </summary>
            <ul
              className="social-comment-replies"
              aria-label={`Replies to ${comment.author}`}
            >
              {comment.replies.map((reply) => (
                <Comment
                  key={reply.id}
                  comment={reply}
                  deliveryId={deliveryId}
                  onReload={onReload}
                />
              ))}
            </ul>
          </details>
        )}
      </div>
    </li>
  );
}

export function SocialPostComments({ delivery }: { delivery: SocialDelivery }) {
  const cache = useReadCache();
  const cacheKey = "comments:" + delivery.id;
  const [cached] = useState(() => cache.peek<SocialCommentsResponse>(cacheKey));
  const [comments, setComments] = useState<SocialComment[]>(
    cached?.comments ?? [],
  );
  const [nextPage, setNextPage] = useState<number | null>(
    cached?.nextPage ?? null,
  );
  const [unavailable, setUnavailable] = useState(
    cached?.unavailable ??
      commentsUnavailable(
        delivery.account.platform,
        delivery.format,
        delivery.account.provider,
      ),
  );
  const [busy, setBusy] = useState(false),
    [loaded, setLoaded] = useState(!!cached),
    [error, setError] = useState("");
  const active = useRef<AbortController | null>(null);
  const requestedPage = useRef(1);
  const nextCursor = useRef(cached?.nextCursor ?? null);
  const [nextCursorHint, setNextCursorHint] = useState(
    cached?.nextCursor ?? null,
  );
  const load = useCallback(
    async (page = 1, force = false) => {
      requestedPage.current = page;
      active.current?.abort();
      const controller = new AbortController();
      active.current = controller;
      setBusy(true);
      setError("");
      try {
        if (force && page === 1) {
          // Refreshes and completed comment actions must also discard prepared
          // later pages, which may now contain removed comments or old cursors.
          cache.invalidate(cacheKey);
          cache.invalidatePrefix(`/api/publish/${delivery.id}/comments?`);
        }
        const url = `/api/publish/${delivery.id}/comments?page=${page}${page > 1 && nextCursor.current ? "&cursor=" + encodeURIComponent(nextCursor.current) : ""}`;
        const result = await cache.read<SocialCommentsResponse>(
          page === 1 ? cacheKey : url,
          (sharedSignal) =>
            api<SocialCommentsResponse>(url, { signal: sharedSignal }),
          force,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        if (page === 1) cache.remember(cacheKey, result);
        setComments((previous) =>
          page === 1
            ? result.comments
            : [
                ...new Map(
                  [...previous, ...result.comments].map((comment) => [
                    comment.id,
                    comment,
                  ]),
                ).values(),
              ],
        );
        setNextPage(result.nextPage);
        nextCursor.current = result.nextCursor ?? null;
        setNextCursorHint(result.nextCursor ?? null);
        setUnavailable(result.unavailable);
        setLoaded(true);
      } catch (e) {
        if (!controller.signal.aborted) setError((e as Error).message);
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    },
    [delivery.id, cache, cacheKey],
  );
  useEffect(() => {
    if (
      commentsUnavailable(
        delivery.account.platform,
        delivery.format,
        delivery.account.provider,
      )
    )
      return;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void load();
    });
    return () => {
      cancelled = true;
      active.current?.abort();
    };
  }, [
    load,
    delivery.account.platform,
    delivery.account.provider,
    delivery.format,
  ]);
  return (
    <section
      className="social-post-comments"
      aria-label="Post comments"
      aria-busy={busy}
    >
      <div className="social-section-heading">
        <h3>Comments</h3>
        {!unavailable && (
          <Button
            size="icon"
            variant="ghost"
            aria-label="Refresh comments"
            disabled={busy}
            onClick={() => void load(1, true)}
          >
            <RefreshCw size={14} />
          </Button>
        )}
      </div>
      {delivery.sandbox && (
        <p className="social-footnote">Sandbox comments are simulated.</p>
      )}
      {unavailable ? (
        <p className="social-muted">{unavailable}</p>
      ) : (
        <>
          {error && (
            <p role="alert" className="social-error">
              {error}{" "}
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => void load(requestedPage.current, true)}
              >
                Try again
              </Button>
            </p>
          )}
          {comments.length > 0 && (
            <ul className="social-comments-list">
              {comments.map((comment) => (
                <Comment
                  key={comment.id}
                  comment={comment}
                  deliveryId={delivery.id}
                  onReload={() => void load(1, true)}
                />
              ))}
            </ul>
          )}
          {!error && loaded && !comments.length && (
            <div className="social-comments-empty">
              <MessageCircle size={28} strokeWidth={1.4} />
              <p>No comments yet</p>
            </div>
          )}
          {busy && !loaded && <ReadPlaceholder label="Loading comments…" />}
          {nextPage && (
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              data-prefetch-read={`/api/publish/${delivery.id}/comments?page=${nextPage}${nextCursorHint ? "&cursor=" + encodeURIComponent(nextCursorHint) : ""}`}
              onClick={() => void load(nextPage)}
            >
              Load more comments
            </Button>
          )}
        </>
      )}
    </section>
  );
}
