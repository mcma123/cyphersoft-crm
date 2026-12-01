import { forwardRef, useEffect, useImperativeHandle, useRef, type ComponentType } from "react";
import { Node, nodeInputRule, nodePasteRule } from "@tiptap/core";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import TextAlign from "@tiptap/extension-text-align";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Italic,
  Underline,
  List,
  ListOrdered,
  Link,
  Undo2,
  Redo2,
  RemoveFormatting,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import {
  emailDocumentFromText,
  emailDocumentText,
  isSafeEmailLink,
  normalizeLinkInput,
  parseEmailDocument,
  renderEmailBody,
} from "../../convex/emailDocument.lib";

const MergeField = Node.create({
  name: "mergeField",
  group: "inline",
  inline: true,
  atom: true,
  addAttributes: () => ({ token: { default: "" } }),
  parseHTML: () => [
    {
      tag: "span[data-email-merge-field]",
      getAttrs: (element) => ({
        token: (element as HTMLElement).getAttribute("data-email-merge-field"),
      }),
    },
  ],
  renderHTML: ({ node }) => [
    "span",
    { "data-email-merge-field": node.attrs.token, class: "rounded bg-muted px-0.5" },
    node.attrs.token,
  ],
  renderText: ({ node }) => node.attrs.token,
  addInputRules() {
    return [
      nodeInputRule({
        find: /\{\{\s*[a-z_]+\s*\}\}$/i,
        type: this.type,
        getAttributes: (match) => ({ token: match[0] }),
      }),
    ];
  },
  addPasteRules() {
    return [
      nodePasteRule({
        find: /\{\{\s*[a-z_]+\s*\}\}/gi,
        type: this.type,
        getAttributes: (match) => ({ token: match[0] }),
      }),
    ];
  },
});

export type EmailBodyEditorHandle = { insertToken: (token: string) => void; focus: () => void };
type Props = {
  id?: string;
  value: string;
  document?: string;
  onChange: (text: string, document: string) => void;
  disabled?: boolean;
  maxLength?: number;
  className?: string;
  autoFocus?: boolean;
  onFocus?: () => void;
};

export const EmailBodyEditor = forwardRef<EmailBodyEditorHandle, Props>(function EmailBodyEditor(
  {
    id,
    value,
    document,
    onChange,
    disabled = false,
    maxLength = 5_000,
    className,
    autoFocus,
    onFocus,
  },
  ref,
) {
  const callback = useRef(onChange);
  callback.current = onChange;
  const emitted = useRef<string | undefined>(document);
  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        blockquote: false,
        code: false,
        codeBlock: false,
        horizontalRule: false,
        strike: false,
        link: { openOnClick: false, autolink: false, isAllowedUri: isSafeEmailLink },
      }),
      TextAlign.configure({
        types: ["paragraph", "heading"],
        alignments: ["left", "center", "right"],
      }),
      MergeField,
    ],
    content: document ? parseEmailDocument(document) : emailDocumentFromText(value),
    editable: !disabled,
    autofocus: autoFocus ? "end" : false,
    editorProps: {
      attributes: {
        id: id ?? "",
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": "Email message",
        class:
          "min-h-48 p-3 outline-none [&_p]:mb-4 [&_h1]:text-[28px] [&_h2]:text-[22px] [&_h3]:text-[18px] [&_h1]:font-bold [&_h2]:font-bold [&_h3]:font-bold [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:pl-6 [&_ol]:pl-6 [&_a]:text-blue-600 [&_a]:underline",
      },
      transformPastedHTML: (html) =>
        html.replace(/<(script|style|iframe)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ""),
    },
    onFocus: () => onFocus?.(),
    onUpdate: ({ editor: current }) => {
      const serialized = JSON.stringify(current.getJSON());
      try {
        const parsed = parseEmailDocument(serialized);
        emitted.current = serialized;
        callback.current(emailDocumentText(parsed), serialized);
      } catch (error) {
        current.commands.setContent(
          emitted.current ? JSON.parse(emitted.current) : emailDocumentFromText(value),
          { emitUpdate: false },
        );
        toast.error(error instanceof Error ? error.message : "Unsupported email formatting.");
      }
    },
  });
  useEditorState({
    editor,
    selector: ({ editor: current }) =>
      current
        ? {
            selection: current.state.selection.from,
            marks: current.state.storedMarks,
            doc: current.state.doc,
          }
        : null,
  });
  useEffect(() => {
    editor?.setEditable(!disabled);
  }, [editor, disabled]);
  useEffect(() => {
    if (!editor) return;
    const serialized = document ?? JSON.stringify(emailDocumentFromText(value));
    if (serialized === emitted.current || serialized === JSON.stringify(editor.getJSON())) return;
    editor.commands.setContent(JSON.parse(serialized), { emitUpdate: false });
    emitted.current = serialized;
  }, [editor, value, document]);
  useImperativeHandle(
    ref,
    () => ({
      insertToken: (token) => {
        editor?.chain().focus().insertContent({ type: "mergeField", attrs: { token } }).run();
      },
      focus: () => {
        editor?.commands.focus();
      },
    }),
    [editor],
  );

  function editLink() {
    if (!editor) return;
    const input = window.prompt(
      "Paste the link (https://, http://, or mailto:). Leave empty to remove.",
      editor.getAttributes("link").href ?? "",
    );
    if (input === null) return;
    if (!input.trim()) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      return;
    }
    const href = normalizeLinkInput(input);
    if (!isSafeEmailLink(href)) {
      window.alert("Use an HTTP, HTTPS, or email link.");
      return;
    }
    // With nothing selected (and not inside a link), insert the URL itself as linked text;
    // otherwise link the selected text or update the link under the cursor.
    if (editor.state.selection.empty && !editor.isActive("link")) {
      editor
        .chain()
        .focus()
        .insertContent({ type: "text", text: href, marks: [{ type: "link", attrs: { href } }] })
        .unsetMark("link")
        .insertContent(" ")
        .run();
      return;
    }
    editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
  }
  const controls: {
    label: string;
    Icon: ComponentType<{ className?: string }>;
    active?: boolean;
    run: () => unknown;
    unavailable?: boolean;
  }[] = [
    {
      label: "Bold",
      Icon: Bold,
      active: editor?.isActive("bold"),
      run: () => editor?.chain().focus().toggleBold().run(),
    },
    {
      label: "Italic",
      Icon: Italic,
      active: editor?.isActive("italic"),
      run: () => editor?.chain().focus().toggleItalic().run(),
    },
    {
      label: "Underline",
      Icon: Underline,
      active: editor?.isActive("underline"),
      run: () => editor?.chain().focus().toggleUnderline().run(),
    },
    {
      label: "Bulleted list",
      Icon: List,
      active: editor?.isActive("bulletList"),
      run: () => editor?.chain().focus().toggleBulletList().run(),
    },
    {
      label: "Numbered list",
      Icon: ListOrdered,
      active: editor?.isActive("orderedList"),
      run: () => editor?.chain().focus().toggleOrderedList().run(),
    },
    { label: "Link", Icon: Link, active: editor?.isActive("link"), run: editLink },
    ...[
      { label: "Align left", Icon: AlignLeft, align: "left" },
      { label: "Align center", Icon: AlignCenter, align: "center" },
      { label: "Align right", Icon: AlignRight, align: "right" },
    ].map((item) => ({
      ...item,
      active: editor?.isActive({ textAlign: item.align }),
      run: () => editor?.chain().focus().setTextAlign(item.align).run(),
    })),
    {
      label: "Undo",
      Icon: Undo2,
      run: () => editor?.chain().focus().undo().run(),
      unavailable: !editor?.can().undo(),
    },
    {
      label: "Redo",
      Icon: Redo2,
      run: () => editor?.chain().focus().redo().run(),
      unavailable: !editor?.can().redo(),
    },
    {
      label: "Clear formatting",
      Icon: RemoveFormatting,
      run: () => editor?.chain().focus().clearNodes().unsetAllMarks().run(),
    },
  ];
  return (
    <div
      className={cn(
        "overflow-hidden rounded-md border bg-background",
        disabled && "opacity-60",
        className,
      )}
    >
      <div
        role="toolbar"
        aria-label="Email formatting"
        className="flex flex-wrap items-center gap-0.5 border-b bg-muted/30 p-1"
      >
        <select
          aria-label="Text style"
          disabled={disabled || !editor}
          className="mr-1 h-8 rounded border bg-background px-2 text-xs"
          value={
            editor?.isActive("heading")
              ? String(editor.getAttributes("heading").level)
              : "paragraph"
          }
          onChange={(event) =>
            event.target.value === "paragraph"
              ? editor?.chain().focus().setParagraph().run()
              : editor
                  ?.chain()
                  .focus()
                  .setHeading({ level: Number(event.target.value) as 1 | 2 | 3 })
                  .run()
          }
        >
          <option value="paragraph">Paragraph</option>
          <option value="1">Heading 1</option>
          <option value="2">Heading 2</option>
          <option value="3">Heading 3</option>
        </select>
        {controls.map(({ label, Icon, active, run, unavailable }) => (
          <Button
            key={label}
            type="button"
            variant={active ? "secondary" : "ghost"}
            size="icon"
            className="h-8 w-8"
            aria-label={label}
            title={label}
            aria-pressed={active}
            disabled={disabled || !editor || unavailable}
            onMouseDown={(event) => event.preventDefault()}
            onClick={run}
          >
            <Icon className="h-4 w-4" />
          </Button>
        ))}
      </div>
      <EditorContent editor={editor} />
      {value.trim().length > maxLength && (
        <p role="alert" className="px-3 pb-2 text-xs text-destructive">
          Keep the message under {maxLength.toLocaleString()} characters.
        </p>
      )}
    </div>
  );
});

export function EmailBodyPreview({
  text,
  document,
  className,
}: {
  text: string;
  document?: string;
  className?: string;
}) {
  return (
    <div
      className={cn("rounded-md bg-white p-4 text-sm leading-relaxed text-gray-800", className)}
      dangerouslySetInnerHTML={{ __html: renderEmailBody(text, document) }}
    />
  );
}
