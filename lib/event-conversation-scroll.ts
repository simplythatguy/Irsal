export type ConversationScrollAnchor = {
  id: string | null;
  offset: number;
  top: number;
  height: number;
};

/** Capture immediately before applying a page, allowing the user to keep
 * scrolling during the request instead of restoring its obsolete start offset.
 */
export function captureConversationAnchor(
  viewport: HTMLElement,
): ConversationScrollAnchor {
  const top = viewport.getBoundingClientRect().top;
  const visible = Array.from(
    viewport.querySelectorAll<HTMLElement>('[data-message-id]'),
  ).find((element) => element.getBoundingClientRect().bottom > top);
  return {
    id: visible?.dataset.messageId ?? null,
    offset: visible ? visible.getBoundingClientRect().top - top : 0,
    top: viewport.scrollTop,
    height: viewport.scrollHeight,
  };
}

export function restoreConversationAnchor(
  viewport: HTMLElement,
  anchor: ConversationScrollAnchor,
) {
  const element = anchor.id
    ? Array.from(
        viewport.querySelectorAll<HTMLElement>('[data-message-id]'),
      ).find((value) => value.dataset.messageId === anchor.id)
    : undefined;
  // Use the actual element offset, not an unconditional height delta: browsers
  // may already have anchored the viewport, and new replies can arrive below it.
  if (element)
    viewport.scrollTop +=
      element.getBoundingClientRect().top -
      viewport.getBoundingClientRect().top -
      anchor.offset;
  else viewport.scrollTop = anchor.top + viewport.scrollHeight - anchor.height;
}
