// Text fields edited as formatted text and kept as Markdown. Markdown goes in through the
// same parser the site uses (raw HTML shown as text), and comes back out in the house style
// (src/shared/markdown.ts); an untouched field is never rewritten.

import { Extension, type Extensions } from "@tiptap/core";
import Image from "@tiptap/extension-image";
import Link from "@tiptap/extension-link";
import { Placeholder } from "@tiptap/extensions";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import {
  Bold,
  Check,
  Heading2,
  Italic,
  Link2,
  List,
  ListOrdered,
  Quote,
  Unlink,
  X,
} from "lucide-react";
import { Marked } from "marked";
import { useEffect, useRef, useState } from "react";
import { htmlToMarkdown } from "../shared/markdown.ts";

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const marked = new Marked({
  gfm: true,
  renderer: {
    html: ({ text }) => escapeHtml(text),
    // A bare address or URL that GFM linked is marked as such, so it goes back bare.
    link({ href, raw, tokens }) {
      const text = this.parser.parseInline(tokens);
      return `<a href="${escapeHtml(href).replace(/"/g, "&quot;")}"${raw.startsWith("[") ? "" : " data-auto"}>${text}</a>`;
    },
  },
});

export const markdownToHtml = (md: string) => marked.parse(md, { async: false }) as string;
export const editorHtmlToMarkdown = htmlToMarkdown({ editor: true });

/**
 * What the editor allows: what Markdown on the site can show, minus what nobody uses here
 * (code blocks, rules, strikethrough). `single`: one paragraph, no blocks, Enter does nothing.
 */
export function extensions(opts: { placeholder?: string; single?: boolean } = {}): Extensions {
  return [
    StarterKit.configure({
      heading: opts.single ? false : { levels: [2, 3] },
      bulletList: opts.single ? false : {},
      orderedList: opts.single ? false : {},
      listItem: opts.single ? false : {},
      listKeymap: opts.single ? false : {},
      blockquote: opts.single ? false : {},
      codeBlock: false,
      horizontalRule: opts.single ? false : {},
      strike: false,
      underline: false,
      trailingNode: false,
      link: false,
    }),
    Link.extend({
      addAttributes() {
        return {
          ...this.parent?.(),
          auto: {
            default: null,
            parseHTML: (el) => (el.hasAttribute("data-auto") ? true : null),
            renderHTML: (a) => (a.auto ? { "data-auto": "" } : {}),
          },
        };
      },
    }).configure({ openOnClick: false, autolink: true, defaultProtocol: "https" }),
    Image.configure({ inline: true }),
    ...(opts.placeholder ? [Placeholder.configure({ placeholder: opts.placeholder })] : []),
    ...(opts.single
      ? [
          Extension.create({
            name: "singleParagraph",
            addKeyboardShortcuts: () => ({ Enter: () => true, "Shift-Enter": () => true }),
          }),
        ]
      : []),
  ];
}

export function RichText(p: {
  value: string | undefined;
  onChange: (markdown: string | undefined) => void;
  placeholder?: string;
  /** One line of formatted text, e.g. a list entry. */
  single?: boolean;
  /** Typography: `document` reads like the site; `field` fits a form. */
  look?: "document" | "field";
  lang?: string;
  label?: string;
}) {
  const emitted = useRef(p.value ?? "");
  const onChange = useRef(p.onChange);
  onChange.current = p.onChange;
  const editor = useEditor({
    extensions: extensions({ placeholder: p.placeholder, single: p.single }),
    // The CSP allows no inline <style>; the editor's base CSS is in admin.css.
    injectCSS: false,
    content: markdownToHtml(p.value ?? ""),
    editorProps: {
      attributes: {
        class: `rich rich-${p.look ?? "document"} ${p.single ? "rich-single" : ""}`,
        ...(p.lang ? { lang: p.lang } : {}),
        ...(p.label ? { "aria-label": p.label } : {}),
      },
    },
    onUpdate: ({ editor }) => {
      const md = editor.isEmpty ? "" : editorHtmlToMarkdown(editor.getHTML());
      emitted.current = md;
      onChange.current(md || undefined);
    },
  });
  // A new value from outside (another record, a discarded draft) replaces the text.
  useEffect(() => {
    if (!editor || (p.value ?? "") === emitted.current) return;
    emitted.current = p.value ?? "";
    editor.commands.setContent(markdownToHtml(p.value ?? ""), { emitUpdate: false });
  }, [editor, p.value]);

  return (
    <div className="group/rich relative">
      {editor && <Toolbar editor={editor} single={p.single} />}
      <EditorContent editor={editor} />
    </div>
  );
}

const tool =
  "inline-flex size-7 items-center justify-center rounded text-slate-600 hover:bg-slate-100 hover:text-slate-900 aria-pressed:bg-slate-900 aria-pressed:text-white";

/** Formatting buttons, shown while the field has focus. */
function Toolbar(p: { editor: Editor; single?: boolean }) {
  const s = useEditorState({
    editor: p.editor,
    selector: ({ editor }) => ({
      focused: editor.isFocused,
      bold: editor.isActive("bold"),
      italic: editor.isActive("italic"),
      link: editor.isActive("link"),
      href: (editor.getAttributes("link").href as string | undefined) ?? "",
      h2: editor.isActive("heading", { level: 2 }),
      h3: editor.isActive("heading", { level: 3 }),
      ul: editor.isActive("bulletList"),
      ol: editor.isActive("orderedList"),
      quote: editor.isActive("blockquote"),
    }),
  });
  const [linking, setLinking] = useState<string | null>(null);
  const [hovered, setHovered] = useState(false);
  if (!s.focused && linking === null && !hovered) return null;
  const chain = () => p.editor.chain().focus();
  const apply = () => {
    const href = (linking ?? "").trim();
    if (href) chain().extendMarkRange("link").setLink({ href }).run();
    else chain().extendMarkRange("link").unsetLink().run();
    setLinking(null);
  };
  return (
    <div
      className="absolute -top-10 left-0 z-20 flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white p-1 font-sans shadow-md"
      onMouseDown={(e) => e.target instanceof HTMLInputElement || e.preventDefault()}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {linking !== null ? (
        <form
          className="flex items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            apply();
          }}
        >
          <input
            autoFocus
            className="h-7 w-72 rounded border border-slate-300 px-2 text-sm focus:border-brand focus:outline-none"
            placeholder="https://… or /a/page/"
            value={linking}
            onChange={(e) => setLinking(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && (setLinking(null), p.editor.commands.focus())}
          />
          <button type="submit" className={tool} title="Apply link">
            <Check className="size-4" />
          </button>
          <button
            type="button"
            className={tool}
            title="Cancel"
            onClick={() => (setLinking(null), p.editor.commands.focus())}
          >
            <X className="size-4" />
          </button>
        </form>
      ) : (
        <>
          <button
            type="button"
            className={tool}
            aria-pressed={s.bold}
            title="Bold (⌘B)"
            onClick={() => chain().toggleBold().run()}
          >
            <Bold className="size-4" />
          </button>
          <button
            type="button"
            className={tool}
            aria-pressed={s.italic}
            title="Italic (⌘I)"
            onClick={() => chain().toggleItalic().run()}
          >
            <Italic className="size-4" />
          </button>
          <button
            type="button"
            className={tool}
            aria-pressed={s.link}
            title="Link"
            onClick={() => setLinking(s.href)}
          >
            <Link2 className="size-4" />
          </button>
          {s.link && (
            <button
              type="button"
              className={tool}
              title="Remove link"
              onClick={() => chain().extendMarkRange("link").unsetLink().run()}
            >
              <Unlink className="size-4" />
            </button>
          )}
          {!p.single && (
            <>
              <span className="mx-1 h-5 w-px bg-slate-200" />
              <button
                type="button"
                className={tool}
                aria-pressed={s.h2 || s.h3}
                title="Subheading"
                onClick={() => chain().toggleHeading({ level: 2 }).run()}
              >
                <Heading2 className="size-4" />
              </button>
              <button
                type="button"
                className={tool}
                aria-pressed={s.ul}
                title="Bulleted list"
                onClick={() => chain().toggleBulletList().run()}
              >
                <List className="size-4" />
              </button>
              <button
                type="button"
                className={tool}
                aria-pressed={s.ol}
                title="Numbered list"
                onClick={() => chain().toggleOrderedList().run()}
              >
                <ListOrdered className="size-4" />
              </button>
              <button
                type="button"
                className={tool}
                aria-pressed={s.quote}
                title="Quote"
                onClick={() => chain().toggleBlockquote().run()}
              >
                <Quote className="size-4" />
              </button>
            </>
          )}
        </>
      )}
    </div>
  );
}
