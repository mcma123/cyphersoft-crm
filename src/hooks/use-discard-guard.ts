import { useBlocker } from "@tanstack/react-router";

/**
 * While `dirty`, leaving the page (a link, the sidebar, a reminder's "Open task", closing the tab) asks
 * `message` first, so a half-filled pop-up is never lost silently. Changes that stay on the same page (e.g. a
 * pop-up clearing its own `?lead=` parameter after the user already confirmed) are not blocked.
 */
export function useDiscardGuard(dirty: boolean, message: string) {
  useBlocker({
    disabled: !dirty,
    enableBeforeUnload: dirty,
    shouldBlockFn: ({ current, next }) => current.pathname !== next.pathname && !window.confirm(message),
  });
}
