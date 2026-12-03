// Minimal, safe formatting for assistant replies: paragraphs, bullet/numbered lists, **bold**, and
// links. Produces plain data (no HTML); the UI renders it as React elements, so model output can never
// inject markup. Links are only kept when they point inside the CRM ("/leads?lead=…") or are plain
// https URLs (shown as external links).

export type InlineSegment =
  | { kind: "text"; text: string }
  | { kind: "bold"; text: string }
  | { kind: "code"; text: string }
  | { kind: "link"; text: string; href: string; internal: boolean };

export type ReplyBlock =
  | { kind: "paragraph"; segments: InlineSegment[] }
  | { kind: "list"; ordered: boolean; items: InlineSegment[][] };

const INLINE_PATTERN = /`([^`\n]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)|(https:\/\/[^\s)]+)|(\/[a-z][a-z0-9-]*(?:\?[^\s)]*)?)/gi;

export function safeHref(href: string): { href: string; internal: boolean } | null {
  const value = href.trim();
  if (/^\/[a-z][a-z0-9-]*(?:[/?#][^\s]*)?$/i.test(value) && !value.startsWith("//")) {
    return { href: value, internal: true };
  }
  if (/^https:\/\/[^\s]+$/i.test(value)) return { href: value, internal: false };
  return null;
}

export function parseInline(text: string): InlineSegment[] {
  const segments: InlineSegment[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE_PATTERN)) {
    const index = match.index ?? 0;
    if (index > last) segments.push({ kind: "text", text: text.slice(last, index) });
    const [whole, code, bold, linkText, linkHref, bareUrl, barePath] = match;
    if (code) {
      // `…` around a record link becomes the link; anything else shows as code.
      const safe = /^\/[a-z][a-z0-9-]*\?/i.test(code.trim()) || /^https:\/\//i.test(code.trim()) ? safeHref(code) : null;
      segments.push(safe ? { kind: "link", text: safe.internal ? "Open" : code.trim(), ...safe } : { kind: "code", text: code });
    } else if (bold) {
      segments.push({ kind: "bold", text: bold });
    } else if (linkText && linkHref) {
      const safe = safeHref(linkHref);
      segments.push(safe ? { kind: "link", text: linkText, ...safe } : { kind: "text", text: linkText });
    } else if (bareUrl) {
      segments.push({ kind: "link", text: bareUrl, href: bareUrl, internal: false });
    } else if (barePath) {
      // A bare internal path: only link the known "/page?param" shape the tools return.
      const safe = /\?/.test(barePath) ? safeHref(barePath) : null;
      segments.push(safe ? { kind: "link", text: "Open", ...safe } : { kind: "text", text: whole });
    }
    last = index + whole.length;
  }
  if (last < text.length) segments.push({ kind: "text", text: text.slice(last) });
  // Merge neighbouring plain-text pieces.
  return segments.reduce<InlineSegment[]>((merged, segment) => {
    const previous = merged.at(-1);
    if (previous?.kind === "text" && segment.kind === "text") previous.text += segment.text;
    else merged.push({ ...segment });
    return merged;
  }, []);
}

export function parseReply(text: string): ReplyBlock[] {
  const blocks: ReplyBlock[] = [];
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;

  const flushParagraph = () => {
    if (paragraph.length) blocks.push({ kind: "paragraph", segments: parseInline(paragraph.join(" ")) });
    paragraph = [];
  };
  const flushList = () => {
    if (list) blocks.push({ kind: "list", ordered: list.ordered, items: list.items.map(parseInline) });
    list = null;
  };

  for (const raw of text.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trim();
    const bullet = /^[-*•]\s+(.*)$/.exec(line);
    const numbered = /^\d+[.)]\s+(.*)$/.exec(line);
    if (bullet || numbered) {
      flushParagraph();
      const ordered = Boolean(numbered);
      if (!list || list.ordered !== ordered) {
        flushList();
        list = { ordered, items: [] };
      }
      list.items.push((bullet ?? numbered)![1]);
    } else if (!line) {
      flushParagraph();
      flushList();
    } else {
      flushList();
      paragraph.push(line.replace(/^#{1,6}\s+/, ""));
    }
  }
  flushParagraph();
  flushList();
  return blocks;
}
