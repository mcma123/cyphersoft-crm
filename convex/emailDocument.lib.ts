// Browser/Convex-safe structured email content. Never accepts raw HTML.
export type EmailNode = {
  type: string;
  text?: string;
  attrs?: Record<string, string | number | null>;
  marks?: { type: string; attrs?: Record<string, string | null> }[];
  content?: EmailNode[];
};
export type EmailDocument = EmailNode & { type: "doc" };
export const MAX_EMAIL_DOCUMENT_BYTES = 100_000;
const BLOCKS = ["paragraph", "heading", "bulletList", "orderedList"];
const INLINE = ["text", "hardBreak", "mergeField"];
const TOKEN = /^\{\{\s*[a-z_]+\s*\}\}$/i;

export function escapeEmailText(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function isSafeEmailLink(href: string) {
  if (Array.from(href).some((char) => char.charCodeAt(0) <= 32 || char.charCodeAt(0) === 127))
    return false;
  try {
    return ["https:", "http:", "mailto:"].includes(new URL(href).protocol);
  } catch {
    return false;
  }
}

/**
 * Cleans a pasted link: trims it, drops a doubled scheme ("https://https://…"), and adds https://
 * to bare addresses such as "www.example.com" or "example.com/page".
 */
export function normalizeLinkInput(value: string) {
  const trimmed = value.trim().replace(/^(?:https?:\/\/)+(?=https?:\/\/)/i, "");
  if (/^(https?:|mailto:)/i.test(trimmed)) return trimmed;
  if (/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(trimmed)) return `mailto:${trimmed}`;
  return `https://${trimmed.replace(/^\/+/, "")}`;
}

export function parseEmailDocument(serialized: string): EmailDocument {
  if (
    serialized.length > MAX_EMAIL_DOCUMENT_BYTES ||
    new TextEncoder().encode(serialized).length > MAX_EMAIL_DOCUMENT_BYTES
  )
    throw new Error("Email formatting is too large.");
  let root: unknown;
  try {
    root = JSON.parse(serialized);
  } catch {
    throw new Error("Invalid email formatting.");
  }
  let nodes = 0;
  function check(value: unknown, parent: string, depth: number): EmailNode {
    if (
      ++nodes > 2_000 ||
      depth > 12 ||
      !value ||
      typeof value !== "object" ||
      Array.isArray(value)
    )
      throw new Error("Invalid email formatting.");
    const node = value as EmailNode;
    const allowed =
      parent === "root"
        ? ["doc"]
        : parent === "doc" || parent === "listItem"
          ? BLOCKS
          : parent === "bulletList" || parent === "orderedList"
            ? ["listItem"]
            : INLINE;
    if (
      !allowed.includes(node.type) ||
      Object.keys(node).some((key) => !["type", "text", "attrs", "marks", "content"].includes(key))
    )
      throw new Error("Unsupported email formatting.");
    if (node.attrs) {
      if (typeof node.attrs !== "object" || Array.isArray(node.attrs))
        throw new Error("Invalid email attributes.");
      const keys =
        node.type === "heading"
          ? ["level", "textAlign"]
          : node.type === "paragraph"
            ? ["textAlign"]
            : node.type === "orderedList"
              ? ["start", "type"]
              : node.type === "mergeField"
                ? ["token"]
                : [];
      if (Object.keys(node.attrs).some((key) => !keys.includes(key)))
        throw new Error("Unsupported email attributes.");
      if (
        node.attrs.textAlign != null &&
        !["left", "center", "right"].includes(String(node.attrs.textAlign))
      )
        throw new Error("Invalid email alignment.");
      if (
        node.type === "orderedList" &&
        node.attrs.start != null &&
        (!Number.isInteger(node.attrs.start) ||
          Number(node.attrs.start) < 1 ||
          Number(node.attrs.start) > 1_000)
      )
        throw new Error("Invalid list numbering.");
      if (
        node.type === "orderedList" &&
        node.attrs.type != null &&
        !["1", "a", "A", "i", "I"].includes(String(node.attrs.type))
      )
        throw new Error("Invalid list style.");
    }
    if (node.type === "heading" && ![1, 2, 3].includes(Number(node.attrs?.level)))
      throw new Error("Invalid heading size.");
    if (node.type === "text" && typeof node.text !== "string")
      throw new Error("Invalid email text.");
    if (node.type !== "text" && node.text !== undefined) throw new Error("Invalid email text.");
    if (node.type === "mergeField" && !TOKEN.test(String(node.attrs?.token ?? "")))
      throw new Error("Invalid merge field.");
    if (node.marks) {
      if (
        !["text", "mergeField"].includes(node.type) ||
        !Array.isArray(node.marks) ||
        node.marks.length > 4
      )
        throw new Error("Invalid email marks.");
      for (const mark of node.marks) {
        if (
          !mark ||
          !["bold", "italic", "underline", "link"].includes(mark.type) ||
          Object.keys(mark).some((key) => !["type", "attrs"].includes(key))
        )
          throw new Error("Unsupported email marks.");
        if (mark.type === "link") {
          if (
            !mark.attrs ||
            typeof mark.attrs.href !== "string" ||
            !isSafeEmailLink(mark.attrs.href) ||
            Object.keys(mark.attrs).some(
              (key) => !["href", "target", "rel", "class", "title"].includes(key),
            )
          )
            throw new Error("Use an HTTP, HTTPS, or email link.");
        } else if (mark.attrs && Object.keys(mark.attrs).length)
          throw new Error("Unsupported email marks.");
      }
    }
    if (node.content !== undefined && (!Array.isArray(node.content) || INLINE.includes(node.type)))
      throw new Error("Invalid email content.");
    if (node.content) node.content.forEach((child) => check(child, node.type, depth + 1));
    return node;
  }
  return check(root, "root", 0) as EmailDocument;
}

export function emailDocumentText(node: EmailNode): string {
  if (node.type === "text") return node.text ?? "";
  if (node.type === "mergeField") return String(node.attrs?.token ?? "");
  if (node.type === "hardBreak") return "\n";
  return (node.content ?? [])
    .map(emailDocumentText)
    .join(["doc", "bulletList", "orderedList", "listItem"].includes(node.type) ? "\n" : "");
}

export function emailDocumentFromText(text: string): EmailDocument {
  return {
    type: "doc",
    content: text.split("\n").map((line) => {
      const content: EmailNode[] = [];
      let offset = 0;
      for (const match of line.matchAll(/\{\{\s*[a-z_]+\s*\}\}/gi)) {
        if (match.index! > offset)
          content.push({ type: "text", text: line.slice(offset, match.index) });
        content.push({ type: "mergeField", attrs: { token: match[0] } });
        offset = match.index! + match[0].length;
      }
      if (offset < line.length) content.push({ type: "text", text: line.slice(offset) });
      return { type: "paragraph", content };
    }),
  };
}

export function normalizeEmailContent(
  message: string,
  messageDocument?: string,
  maxLength = 5_000,
) {
  const document = messageDocument === undefined ? undefined : parseEmailDocument(messageDocument);
  const text = (document ? emailDocumentText(document) : message).trim();
  if (!text) throw new Error("Email message is required.");
  if (text.length > maxLength)
    throw new Error(
      `Email message must be ${maxLength.toLocaleString("en-US")} characters or fewer.`,
    );
  return { message: text, messageDocument: document ? JSON.stringify(document) : undefined };
}

export function personalizeEmailDocument(
  serialized: string,
  replace: (text: string) => string,
  // Merge fields that become a link (e.g. {{booking_link}}): the label is shown, linked to href.
  linkFor?: (token: string) => { href: string; label: string } | null,
): string {
  const doc = parseEmailDocument(serialized);
  function visit(node: EmailNode): EmailNode {
    if (node.type === "mergeField") {
      const link = linkFor?.(String(node.attrs?.token));
      if (link && isSafeEmailLink(link.href))
        return {
          type: "text",
          text: link.label,
          marks: [...(node.marks ?? []).filter((mark) => mark.type !== "link"), { type: "link", attrs: { href: link.href } }],
        };
      return {
        type: "text",
        text: replace(String(node.attrs?.token)),
        ...(node.marks ? { marks: node.marks } : {}),
      };
    }
    return {
      ...node,
      ...(node.text !== undefined ? { text: replace(node.text) } : {}),
      ...(node.marks ? { marks: node.marks.map(personalizeLinkMark) } : {}),
      ...(node.content ? { content: node.content.map(visit) } : {}),
    };
  }
  // Link addresses go through `replace` too (e.g. a Google booking page becomes the CRM booking
  // link); a result that is not a safe link keeps the original address.
  function personalizeLinkMark(mark: NonNullable<EmailNode["marks"]>[number]) {
    const href = mark.type === "link" ? mark.attrs?.href : null;
    if (typeof href !== "string") return mark;
    const next = replace(href);
    return next !== href && isSafeEmailLink(next) ? { ...mark, attrs: { ...mark.attrs, href: next } } : mark;
  }
  return JSON.stringify(visit(doc));
}

export function renderEmailBody(message: string, messageDocument?: string): string {
  if (messageDocument === undefined)
    return message
      .split(/\n{2,}/)
      .map((p) => `<p style="margin:0 0 16px">${escapeEmailText(p).replaceAll("\n", "<br>")}</p>`)
      .join("");
  function render(node: EmailNode): string {
    let inner =
      node.type === "text"
        ? escapeEmailText(node.text ?? "")
        : node.type === "mergeField"
          ? escapeEmailText(String(node.attrs?.token))
          : (node.content ?? []).map(render).join("");
    for (const mark of node.marks ?? []) {
      const tag = { bold: "strong", italic: "em", underline: "u" }[mark.type];
      inner =
        mark.type === "link"
          ? `<a href="${escapeEmailText(String(mark.attrs?.href))}" style="color:#2563eb;text-decoration:underline">${inner}</a>`
          : `<${tag}>${inner}</${tag}>`;
    }
    const align = node.attrs?.textAlign ?? "left";
    switch (node.type) {
      case "paragraph":
        return `<p style="margin:0 0 16px;text-align:${align}">${inner || "<br>"}</p>`;
      case "heading": {
        const level = Number(node.attrs?.level);
        return `<h${level} style="margin:0 0 16px;font-size:${[28, 22, 18][level - 1]}px;line-height:1.3;text-align:${align}">${inner || "<br>"}</h${level}>`;
      }
      case "bulletList":
        return `<ul style="margin:0 0 16px;padding-left:24px;list-style-type:disc">${inner}</ul>`;
      case "orderedList": {
        const style =
          (
            { a: "lower-alpha", A: "upper-alpha", i: "lower-roman", I: "upper-roman" } as Record<
              string,
              string
            >
          )[String(node.attrs?.type)] ?? "decimal";
        return `<ol start="${node.attrs?.start ?? 1}" style="margin:0 0 16px;padding-left:24px;list-style-type:${style}">${inner}</ol>`;
      }
      case "listItem":
        return `<li>${inner}</li>`;
      case "hardBreak":
        return "<br>";
      default:
        return inner;
    }
  }
  return render(parseEmailDocument(messageDocument));
}
