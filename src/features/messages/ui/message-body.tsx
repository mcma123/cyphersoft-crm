// Message text with the same safe formatting as the assistant (**bold**, `code`, links) plus
// highlighted @mentions. Builds React elements only, never raw HTML.
import { Link } from "@tanstack/react-router";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import { splitMentions } from "../../../../convex/chat.lib";
import { parseInline } from "@/features/assistant/domain/format-reply";

function Mentioned({ text, names }: { text: string; names: readonly string[] }) {
  return (
    <>
      {splitMentions(text, names).map((span, index) =>
        span.mention ? (
          <span
            key={index}
            className="rounded bg-sky-100 px-0.5 font-medium text-sky-800 dark:bg-sky-900/50 dark:text-sky-200"
          >
            {span.text}
          </span>
        ) : (
          <span key={index}>{span.text}</span>
        ),
      )}
    </>
  );
}

export function MessageBody({ text, names }: { text: string; names: readonly string[] }) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  return (
    <div className="text-sm leading-relaxed break-words text-foreground">
      {lines.map((line, lineIndex) => (
        <p key={lineIndex} className="min-h-[1.25rem] whitespace-pre-wrap">
          {parseInline(line).map((segment, index) => {
            if (segment.kind === "bold")
              return (
                <strong key={index}>
                  <Mentioned text={segment.text} names={names} />
                </strong>
              );
            if (segment.kind === "code")
              return (
                <code
                  key={index}
                  className="rounded border border-border bg-muted px-1 py-0.5 font-mono text-[0.85em] text-rose-700 dark:text-rose-300"
                >
                  {segment.text}
                </code>
              );
            if (segment.kind === "link")
              return segment.internal ? (
                <Link
                  key={index}
                  to={segment.href as never}
                  className="text-sky-700 underline underline-offset-2 dark:text-sky-300"
                >
                  {segment.text}
                </Link>
              ) : (
                <a
                  key={index}
                  href={segment.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sky-700 underline underline-offset-2 dark:text-sky-300"
                >
                  {segment.text}
                </a>
              );
            return <Mentioned key={index} text={segment.text} names={names} />;
          })}
        </p>
      ))}
    </div>
  );
}

export function PersonAvatar({
  person,
  size = "md",
  showPresence = false,
  className,
}: {
  person: { fullName: string; initials: string; image?: string | null; online?: boolean };
  size?: "xs" | "sm" | "md";
  showPresence?: boolean;
  className?: string;
}) {
  const box =
    size === "xs"
      ? "h-5 w-5 text-[9px]"
      : size === "sm"
        ? "h-6 w-6 text-[10px]"
        : "h-9 w-9 text-xs";
  return (
    <span className={cn("relative inline-flex shrink-0", className)}>
      <Avatar className={cn(box, "rounded-md")}>
        {person.image ? <AvatarImage src={person.image} alt={person.fullName} /> : null}
        <AvatarFallback className="rounded-md bg-primary/15 font-semibold text-primary">
          {person.initials || person.fullName.slice(0, 2).toUpperCase()}
        </AvatarFallback>
      </Avatar>
      {showPresence ? (
        <span
          className={cn(
            "absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full border-2 border-sidebar",
            person.online
              ? "bg-emerald-500"
              : "bg-transparent ring-1 ring-sidebar-foreground/50 ring-inset",
          )}
          aria-label={person.online ? "Online" : "Away"}
        />
      ) : null}
    </span>
  );
}
