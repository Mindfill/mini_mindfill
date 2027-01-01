import { useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkMath from "remark-math";
import remarkGfm from "remark-gfm";
import rehypeKatex from "rehype-katex";
// Loaded here (the actual consumer) rather than the app entry point, so it
// ships only with the chat/notes chunks that render LaTeX — not the landing
// page's initial bundle.
import "katex/dist/katex.min.css";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneDark } from "react-syntax-highlighter/dist/esm/styles/prism";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import KeyTermMark from "@/components/notes/KeyTermMark";
import { buildHighlightMatcher, rehypeHighlightKeyTerms, type KeyTerm } from "@/lib/keywordHighlight";

/**
 * Escape dollar signs that are currency, not math. "$100 in it … $25, which"
 * was being read as one inline equation from the first $ to the next,
 * rendering a whole sentence as unbreakable italic math.
 *
 * Currency = `$` + an amount followed by a word or by punctuation — "$100 in",
 * "$125.", "$25, which". Real math keeps its dollars: "$2x$", "$25$",
 * "$2 + 3$" and "$5\,\text{kg}$" don't match. Code spans and fences are left
 * alone, since a `\$` there would show literally.
 *
 * A number list is maths too (2026-10-26): "$18, 13, 8, 3$", "$1, -2, 3$" and
 * "$2, b, 18$" used to match as "$18," + space and lose their opening dollar,
 * which broke nearly every sequence question. So after the punctuation, a
 * digit, sign, backslash or lone variable letter means maths; a word means
 * money ("$25, which"). A letter with a subscript or power is maths too:
 * "$21 f_e = 105$".
 */
const CURRENCY_RE = /(^|[^\\$\w])\$(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)(?=[.,;:!?)]*(?:\s+[A-Za-z](?![,$_^])|\s*$)|[.,;:!?)]+\s+(?![\d\\(+\-−])(?![A-Za-z](?![A-Za-z])))/gm;
const CODE_RE = /(```[\s\S]*?```|`[^`\n]*`)/;

function escapeCurrency(text: string): string {
    return text
        .split(CODE_RE)
        .map((part, i) => (i % 2 === 1 ? part : part.replace(CURRENCY_RE, (_m, pre, amount) => `${pre}\\$${amount}`)))
        .join("");
}

/**
 * "2 m s$^{-2}$" — a unit written as text with its exponent as maths. KaTeX
 * renders the maths as its own inline box, so the line could break between
 * "s" and "⁻²", leaving the exponent alone at the start of the next line. A
 * word joiner (U+2060) between them forbids that break. Only maths that
 * STARTS with ^ or _ (an exponent or subscript glued to the word before it)
 * is touched.
 */
const GLUED_SCRIPT_RE = /([^\s$\\])\$(?=[\^_])/g;

/**
 * "$$T - mg = ma$$" alone on a line, which is how every prompt asks for
 * display maths. remark-math only makes a centred display block when the $$
 * fences sit on lines of their own; on one line it is inline maths, so
 * display equations were wrapping mid-equation like text (seen 2026-12-05).
 * A line that is nothing but $$…$$ becomes a fenced block, with blank lines
 * around it. $$…$$ inside a sentence is left inline.
 */
const LONE_DISPLAY_RE = /^[ \t]*\$\$(?!\s*$)([^\n]*?[^\\\n])\$\$[ \t]*$/gm;

// GitHub tables (2026-12-05: exam questions with frequency tables showed raw
// "| x | 1 | 2 |" pipes, because react-markdown only parses tables with
// remark-gfm). Single-tilde strikethrough off: "~5" in prose is not a strike.
const GFM: [typeof remarkGfm, { singleTilde: boolean }] = [remarkGfm, { singleTilde: false }];

/** GFM puts a column's alignment on its cells as style.textAlign. A column the
 * writer aligned (right/centre) holds numbers: keep those cells compact. Text
 * columns keep a minimum width so they don't wrap one word per line. */
function isNumericCell(style: unknown): boolean {
    const align = (style as { textAlign?: string } | undefined)?.textAlign;
    return align === "right" || align === "center";
}

/** Number columns are centred, header included: short figures in a frequency
 * table read better centred than pushed to the right edge. */
function cellStyle(style: unknown): Record<string, unknown> | undefined {
    return isNumericCell(style) ? { ...(style as object), textAlign: "center" } : (style as Record<string, unknown> | undefined);
}

interface MarkdownLatexProps {
    content: string;
    className?: string;
    /** Render inline (span wrapper, no block paragraphs) — for chips, labels, table cells. */
    inline?: boolean;
    /**
     * Feature 05 — when provided (and non-empty), highlights these terms in the
     * rendered text with a hover tooltip / tap bottom-sheet. Omit entirely for
     * every other caller (quiz, flashcards, etc.) — behaviour there is unchanged.
     */
    keyTerms?: KeyTerm[];
}

/**
 * Renders Markdown with inline and block LaTeX math via KaTeX.
 * Also includes premium code syntax highlighting.
 */
export default function MarkdownLatex({ content, className = "", inline = false, keyTerms }: MarkdownLatexProps) {
    const matcher = useMemo(() => buildHighlightMatcher(keyTerms ?? []), [keyTerms]);
    const [activeTerm, setActiveTerm] = useState<{ term: string; definition: string } | null>(null);
    const blockRef = useRef<HTMLDivElement>(null);

    // Tag inline math that's wider than the text column so it scrolls instead
    // of pushing the page sideways (see .katex-wide in index.css). Re-checked
    // on resize because rotating a phone changes which ones fit.
    useEffect(() => {
        const root = blockRef.current;
        if (!root) return;
        let frame = 0;
        const tag = () => {
            const limit = root.clientWidth;
            root.querySelectorAll<HTMLElement>(".katex").forEach((el) => {
                if (el.closest(".katex-display")) return;
                // Natural width without a remove-then-measure reflow: once
                // boxed it's scrollWidth; before that the span is inline
                // (scrollWidth is 0 for inline boxes), so use its rect.
                const natural = el.classList.contains("katex-wide")
                    ? el.scrollWidth
                    : el.getBoundingClientRect().width;
                const wide = natural > limit + 1;
                if (wide !== el.classList.contains("katex-wide")) el.classList.toggle("katex-wide", wide);
            });
            // A display equation a little too wide for a phone is shrunk to
            // fit (down to 70%) instead of scrolling: a scrollbar under a
            // short equation looks broken. Wider than that still scrolls,
            // since shrinking further makes it unreadable.
            root.querySelectorAll<HTMLElement>(".katex-display").forEach((box) => {
                const math = box.querySelector<HTMLElement>(":scope > .katex");
                if (!math) return;
                math.style.fontSize = "";
                // KaTeX centres display maths, so an overlong one spills past
                // BOTH edges and scrollWidth sees only the right half: measure
                // the rendered rows (.base) themselves.
                const bases = math.querySelectorAll<HTMLElement>(".katex-html > .base, .katex-html > .tag");
                if (!bases.length) return;
                let left = Infinity, right = -Infinity;
                bases.forEach((b) => {
                    const r = b.getBoundingClientRect();
                    left = Math.min(left, r.left);
                    right = Math.max(right, r.right);
                });
                const natural = right - left;
                const avail = box.clientWidth;
                if (natural <= avail + 1 || avail === 0) return;
                const s = avail / natural;
                // .katex is 1.21em in KaTeX's stylesheet; 0.98 leaves a hair of room.
                if (s >= 0.7) math.style.fontSize = `${(1.21 * s * 0.98).toFixed(3)}em`;
            });
        };
        // Deferred a frame: tagging changes the block's height, and doing that
        // inside the observer callback is the "ResizeObserver loop" error.
        const schedule = () => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(tag);
        };
        tag();
        const ro = new ResizeObserver(schedule);
        ro.observe(root);
        // KaTeX's fonts usually arrive after first paint and widen the math
        // without resizing this block — so re-check when they land too.
        const fonts = document.fonts;
        fonts?.ready.then(schedule);
        fonts?.addEventListener?.("loadingdone", schedule);
        return () => {
            cancelAnimationFrame(frame);
            ro.disconnect();
            fonts?.removeEventListener?.("loadingdone", schedule);
        };
    }, [content]);
    // Normalize LaTeX delimiters. Display math (\[ … \]) gets blank lines around
    // it so remark-math treats it as a block and KaTeX renders it on its own
    // line; inline math (\( … \)) stays inline. This also guards against the
    // model emitting the wrong delimiters.
    // Currency first, while every $ still means exactly what the model typed.
    const processedContent = escapeCurrency(content ?? "")
        .replace(/\\\[/g, () => "\n\n$$")
        .replace(/\\\]/g, () => "$$\n\n")
        .replace(/\\\(/g, () => "$")
        .replace(/\\\)/g, () => "$")
        .replace(LONE_DISPLAY_RE, (_m, body: string) => `\n$$\n${body.trim()}\n$$\n`)
        .replace(GLUED_SCRIPT_RE, "$1⁠$");

    // Inline mode: render into a span with no block paragraphs, so it can live
    // inside chips/labels without breaking flex or truncate layouts. Math still
    // renders via KaTeX; only the paragraph wrapper is flattened.
    if (inline) {
        // A chip label like "1. International Standards" is a title, not a
        // list — unescaped, markdown made it a block <ol> inside the chip.
        const inlineContent = processedContent.replace(/^(\s*\d+)\.(\s)/, "$1\\.$2");
        return (
            <span className={className}>
                <ReactMarkdown
                    remarkPlugins={[remarkMath]}
                    rehypePlugins={[rehypeKatex]}
                    components={{
                        p: ({ children }) => <>{children}</>,
                        strong: ({ children }) => <strong className="font-bold text-inherit">{children}</strong>,
                        em: ({ children }) => <em className="italic text-inherit">{children}</em>,
                    }}
                >
                    {inlineContent}
                </ReactMarkdown>
            </span>
        );
    }

    return (
        <div ref={blockRef} className={`prose prose-sm dark:prose-invert max-w-none ${className}`}>
            <ReactMarkdown
                remarkPlugins={[GFM, remarkMath]}
                rehypePlugins={[rehypeKatex, [rehypeHighlightKeyTerms, matcher]]}
                components={{
                    p: ({ children }) => <p className="mb-2 last:mb-0 text-inherit leading-relaxed">{children}</p>,
                    mark: (props: any) =>
                        matcher ? (
                            <KeyTermMark
                                {...props}
                                defMap={matcher.defMap}
                                onTap={(term, definition) => setActiveTerm({ term, definition })}
                            />
                        ) : (
                            <mark {...props} />
                        ),
                    code: ({ node, inline, className: cname, children, ...props }: any) => {
                        const match = /language-(\w+)/.exec(cname || "");
                        return !inline && match ? (
                            <div className="my-4 rounded-xl overflow-hidden border border-border shadow-sm">
                                <div className="flex items-center justify-between px-4 py-1.5 bg-muted/50 border-b border-border">
                                    <span className="text-[10px] text-muted-foreground font-mono uppercase tracking-wider">
                                        {match[1]}
                                    </span>
                                </div>
                                <SyntaxHighlighter
                                    style={oneDark}
                                    language={match[1]}
                                    PreTag="div"
                                    customStyle={{
                                        margin: 0,
                                        padding: "1rem",
                                        background: "transparent",
                                        fontSize: "13px",
                                        lineHeight: "1.6",
                                        // PreTag="div" loses the <pre> default scroll, and the
                                        // wrapper above is overflow-hidden (for the rounded
                                        // corners) — so without this, long lines are silently
                                        // clipped on a 360px screen instead of scrolling.
                                        overflowX: "auto",
                                    }}
                                >
                                    {String(children).replace(/\n$/, "")}
                                </SyntaxHighlighter>
                            </div>
                        ) : (
                            <code className="bg-muted/50 dark:bg-stone-800 px-1.5 py-0.5 rounded text-[0.9em] font-mono text-cyan-700 dark:text-cyan-400" {...props}>
                                {children}
                            </code>
                        );
                    },
                    strong: ({ children }) => <strong className="font-bold text-inherit">{children}</strong>,
                    em: ({ children }) => <em className="italic text-inherit">{children}</em>,
                    ul: ({ children }) => <ul className="list-disc list-inside space-y-1 my-2 text-inherit">{children}</ul>,
                    ol: ({ children }) => <ol className="list-decimal list-inside space-y-1 my-2 text-inherit">{children}</ol>,
                    li: ({ children }) => <li className="text-inherit leading-relaxed">{children}</li>,
                    h1: ({ children }) => <h1 className="text-xl font-bold mb-3 mt-5 first:mt-0 text-inherit">{children}</h1>,
                    h2: ({ children }) => <h2 className="text-lg font-bold mb-2 mt-4 first:mt-0 text-inherit">{children}</h2>,
                    h3: ({ children }) => <h3 className="text-base font-semibold mb-2 mt-3 first:mt-0 text-inherit">{children}</h3>,
                    blockquote: ({ children }) => (
                        <blockquote className="border-l-2 border-primary/30 pl-4 my-3 text-muted-foreground italic">
                            {children}
                        </blockquote>
                    ),
                    // A table is routinely wider than a 360px screen: it gets
                    // its own horizontal scroll so it never widens the page,
                    // and its first column (the row labels of a frequency
                    // table, "Number of pupils, f") stays pinned while the
                    // numbers scroll. Text cells keep a minimum width so they
                    // don't wrap one word per line; number columns stay compact.
                    table: ({ children }) => (
                        <div className="md-table-scroll not-prose my-4 max-w-full overflow-x-auto rounded-xl border border-border bg-card shadow-sm">
                            <table className="w-full border-collapse text-sm tabular-nums">{children}</table>
                        </div>
                    ),
                    thead: ({ children }) => <thead className="bg-muted/70">{children}</thead>,
                    tr: ({ children }) => (
                        <tr className="border-b border-border last:border-b-0 [tbody_&]:even:bg-muted/25">{children}</tr>
                    ),
                    th: ({ children, style }: any) => (
                        <th
                            style={cellStyle(style)}
                            className={`px-3 py-2 font-semibold text-foreground align-middle border-r border-border last:border-r-0 first:sticky first:left-0 first:z-[1] first:bg-muted ${
                                isNumericCell(style) ? "whitespace-nowrap min-w-[2.75rem]" : "text-left min-w-[6rem]"
                            }`}
                        >
                            {children}
                        </th>
                    ),
                    td: ({ children, style }: any) => (
                        <td
                            style={cellStyle(style)}
                            className={`px-3 py-2 align-middle text-foreground/90 border-r border-border last:border-r-0 first:sticky first:left-0 first:z-[1] first:bg-card first:font-medium ${
                                isNumericCell(style) ? "whitespace-nowrap min-w-[2.75rem]" : "min-w-[6rem]"
                            }`}
                        >
                            {children}
                        </td>
                    ),
                }}
            >
                {processedContent}
            </ReactMarkdown>

            {matcher && (
                <Sheet open={!!activeTerm} onOpenChange={(open) => !open && setActiveTerm(null)}>
                    <SheetContent side="bottom" className="max-h-[60vh] overflow-y-auto">
                        <SheetHeader>
                            <SheetTitle className="capitalize">{activeTerm?.term}</SheetTitle>
                            <SheetDescription className="text-foreground text-sm leading-relaxed pt-2">
                                {activeTerm?.definition}
                            </SheetDescription>
                        </SheetHeader>
                    </SheetContent>
                </Sheet>
            )}
        </div>
    );
}
