/**
 * The 24-hour customer service window (Meta's rule; release plan, area 9,
 * "Opt-in"): free-form text may be sent until 24 hours after the contact's
 * last message. Exactly 24 hours after it, the window is closed.
 */

export const REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface ReplyWindow {
  open: boolean;
  /** Null when the contact has never written. */
  closesAt: Date | null;
}

/**
 * @param lastInboundAt - The contact's last message, or null
 * @param now - The time to judge at
 * @returns Whether free text may be sent, and until when
 */
export function replyWindow(lastInboundAt: Date | null, now: Date): ReplyWindow {
  if (lastInboundAt === null) return { open: false, closesAt: null };
  const closesAt = new Date(lastInboundAt.getTime() + REPLY_WINDOW_MS);
  return { open: now.getTime() < closesAt.getTime(), closesAt };
}

/**
 * Whether an approved template may be sent: inside the window, or with an
 * opt-in recorded by staff.
 *
 * @param window - From replyWindow
 * @param optInAt - When the contact agreed to template messages, or null
 */
export function templatesAllowed(window: ReplyWindow, optInAt: Date | null): boolean {
  return window.open || optInAt !== null;
}
