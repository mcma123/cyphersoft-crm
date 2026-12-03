const HIGHLIGHT_MS = 6000;
const WAIT_MS = 6000;

/**
 * Wait for the element marked data-assistant-target="<target>" to appear (the page may still be
 * loading after navigation), scroll it into view and pulse a highlight ring around it.
 */
export function highlightAssistantTarget(target: string) {
  const selector = `[data-assistant-target="${CSS.escape(target)}"]`;
  const startedAt = Date.now();
  const tryHighlight = () => {
    const element = document.querySelector<HTMLElement>(selector);
    if (element) {
      element.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
      element.setAttribute("data-assistant-highlight", "true");
      window.setTimeout(() => element.removeAttribute("data-assistant-highlight"), HIGHLIGHT_MS);
      return;
    }
    if (Date.now() - startedAt < WAIT_MS) window.setTimeout(tryHighlight, 200);
  };
  tryHighlight();
}
