import { useEffect, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion, type Variants } from "framer-motion";
import {
    fetchQuizSections,
    fetchFlashcards,
    generateFlashcards,
    submitFlashcardResults,
    OutOfCreditsError,
    type Flashcard,
    type QuizSectionOption,
} from "@/lib/api";
import { useSubscription } from "@/hooks/use-subscription";
import MarkdownLatex from "@/components/ui/markdown-latex";
import TechcessBot from "@/components/brand/TechcessBot";
import { NarratorSays, POP_SPRING, StoryRise } from "@/components/story/Narrator";
import { Loader2, Sparkles, Check, RotateCcw, ArrowLeft, Undo2, X } from "lucide-react";

interface FlashcardsViewProps {
    noteId: string;
    accessToken: string;
    /**
     * "Quiz me" from the recap: the sections these cards came from, and the
     * cards marked "Not yet" (empty when they knew them all).
     */
    onQuiz?: (sectionIds: number[], missed: Flashcard[]) => void;
}

type Mark = "knew" | "missed";

/** Knew it flies right, Not yet flies left (AnimatePresence passes the mark as `custom`). */
const CARD_VARIANTS: Variants = {
    enter: { opacity: 0, y: 30, scale: 0.94 },
    center: { opacity: 1, y: 0, x: 0, rotate: 0, scale: 1 },
    fly: (m: Mark) => ({
        opacity: 0,
        x: m === "knew" ? 420 : -420,
        rotate: m === "knew" ? 14 : -14,
        transition: { duration: 0.35, ease: "easeIn" },
    }),
};

/**
 * Flashcards for a note (uni Act 3 of the storyboard): pick sections, then
 * flip each card and say honestly whether you knew it. "Knew it" flies the
 * card right, "Not yet" flies it left. At the end Techcess recaps, and the
 * quiz it offers leans toward the Not-yet cards.
 */
export default function FlashcardsView({ noteId, accessToken, onQuiz }: FlashcardsViewProps) {
    const { promptUpgrade } = useSubscription();
    const [cards, setCards] = useState<Flashcard[]>([]);
    const [sessionId, setSessionId] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // Section picker
    const [sectionOptions, setSectionOptions] = useState<QuizSectionOption[]>([]);
    const [selectedSectionIds, setSelectedSectionIds] = useState<string[]>([]);
    const [loadingSections, setLoadingSections] = useState(false);
    const [sectionsError, setSectionsError] = useState<string | null>(null);

    // Viewer: `deck` is the order of card indices in this round (the whole set,
    // or just the Not-yet cards on "Go again"); `pos` is where we are in it.
    const [deck, setDeck] = useState<number[]>([]);
    const [pos, setPos] = useState(0);
    const [flipped, setFlipped] = useState(false);
    const [marks, setMarks] = useState<Record<number, Mark>>({});
    const [lastFly, setLastFly] = useState<Mark>("knew");

    const showPicker = cards.length === 0;
    const finished = !showPicker && pos >= deck.length;

    // The viewer opens below the note's header; on a phone that leaves Knew it /
    // Not yet under the fold. Bring the whole viewer up when a round starts.
    const viewerRef = useRef<HTMLDivElement>(null);
    const inRound = !showPicker && !finished;
    useEffect(() => {
        if (!inRound) return;
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        viewerRef.current?.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
    }, [inRound, deck]);

    useEffect(() => {
        if (!showPicker || !noteId || !accessToken) return;
        let cancelled = false;
        setLoadingSections(true);
        setSectionsError(null);
        fetchQuizSections(noteId, accessToken)
            .then((secs) => {
                if (!cancelled) setSectionOptions(secs);
            })
            .catch((err) => {
                console.error("Failed to load sections:", err);
                if (!cancelled) setSectionsError("Couldn't load sections. Make sure the note has been onboarded first.");
            })
            .finally(() => {
                if (!cancelled) setLoadingSections(false);
            });
        return () => {
            cancelled = true;
        };
    }, [showPicker, noteId, accessToken]);

    const toggleSection = (id: string) =>
        setSelectedSectionIds((prev) => (prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]));

    const allSelected = sectionOptions.length > 0 && selectedSectionIds.length === sectionOptions.length;
    const toggleAll = () => setSelectedSectionIds(allSelected ? [] : sectionOptions.map((s) => s.id));
    // The flashcards endpoint expects integer section ids (not titles).
    const sectionInts = () => selectedSectionIds.map(Number).filter((n) => !Number.isNaN(n));

    const startRound = (indices: number[]) => {
        setDeck(indices);
        setPos(0);
        setFlipped(false);
    };

    const start = async (regenerate = false) => {
        const ids = sectionInts();
        if (ids.length === 0 || loading) return;
        setLoading(true);
        setError(null);
        try {
            const res = regenerate
                ? await generateFlashcards(noteId, ids, accessToken)
                : await fetchFlashcards(noteId, ids, accessToken);
            const next = res.flashcards || [];
            setCards(next);
            setSessionId(res.session_id ?? null);
            setMarks({});
            startRound(next.map((_, i) => i));
        } catch (err) {
            console.error("Failed to load flashcards:", err);
            if (err instanceof OutOfCreditsError) {
                promptUpgrade();
            } else {
                setError("Couldn't load flashcards. Please try again.");
            }
        } finally {
            setLoading(false);
        }
    };

    const mark = (m: Mark) => {
        const idx = deck[pos];
        if (idx === undefined) return;
        setLastFly(m);
        setMarks((prev) => ({ ...prev, [idx]: m }));
        setFlipped(false);
        setPos((p) => p + 1);
    };

    const undo = () => {
        if (pos === 0) return;
        const idx = deck[pos - 1];
        setMarks((prev) => {
            const next = { ...prev };
            delete next[idx];
            return next;
        });
        setFlipped(true);
        setPos((p) => p - 1);
    };

    // Keyboard: space/enter flips, ← Not yet, → Knew it (once flipped).
    useEffect(() => {
        if (showPicker || finished) return;
        const onKey = (e: KeyboardEvent) => {
            const t = e.target as HTMLElement | null;
            if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
            if (e.key === " " && !(t && t.tagName === "BUTTON")) {
                e.preventDefault();
                setFlipped((f) => !f);
            } else if (flipped && e.key === "ArrowLeft") mark("missed");
            else if (flipped && e.key === "ArrowRight") mark("knew");
        };
        document.addEventListener("keydown", onKey);
        return () => document.removeEventListener("keydown", onKey);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [showPicker, finished, flipped, pos, deck]);

    // Best-effort session submit when a round ends (re-armed per session).
    const submittedRef = useRef(false);
    useEffect(() => {
        submittedRef.current = false;
    }, [sessionId]);
    useEffect(() => {
        if (!finished || !sessionId || submittedRef.current) return;
        submittedRef.current = true;
        submitFlashcardResults(noteId, { session_id: sessionId, total: cards.length, reviewed: cards.length }, accessToken).catch(() => {
            /* endpoint optional */
        });
    }, [finished, sessionId, noteId, cards.length, accessToken]);

    // ── Loading (fetch / generate) ────────────────────────────────────────
    if (loading) {
        return (
            <div className="max-w-2xl mx-auto py-16 px-6 flex flex-col items-center text-center" role="status">
                <TechcessBot mood="thinking" size={84} title="Writing your cards" />
                <h2 className="text-xl font-bold text-foreground mt-5 mb-2">Writing your cards…</h2>
                <p className="text-muted-foreground max-w-sm leading-relaxed">
                    This can take up to <span className="font-semibold text-foreground">20 seconds</span> the first time.
                </p>
            </div>
        );
    }

    // ── Section picker ────────────────────────────────────────────────────
    if (showPicker) {
        return (
            <MotionConfig reducedMotion="user">
                <div className="max-w-2xl mx-auto py-6 space-y-6">
                    <NarratorSays mood="wave">
                        <span className="text-base">
                            Pick the sections to review. Be honest with each card: the ones you miss are what I'll quiz you on.
                        </span>
                    </NarratorSays>

                    {loadingSections ? (
                        <div className="flex justify-center py-10">
                            <Loader2 className="w-6 h-6 animate-spin text-primary" />
                        </div>
                    ) : sectionsError ? (
                        <div className="text-center bg-red-500/10 border border-red-500/20 rounded-2xl p-6">
                            <p className="text-red-700 dark:text-red-400/90 text-sm">{sectionsError}</p>
                        </div>
                    ) : sectionOptions.length === 0 ? (
                        <div className="text-center bg-card border border-border rounded-2xl p-6">
                            <p className="text-muted-foreground text-sm">No sections found for this note.</p>
                        </div>
                    ) : (
                        <StoryRise delay={0.25}>
                            <div className="flex justify-between items-center mb-3">
                                <span className="text-[11px] font-bold tracking-widest uppercase text-muted-foreground">
                                    {selectedSectionIds.length} selected
                                </span>
                                <button onClick={toggleAll} className="min-h-[36px] text-xs font-semibold text-primary hover:underline">
                                    {allSelected ? "Clear all" : "Select all"}
                                </button>
                            </div>

                            <div className="space-y-2 mb-8">
                                {sectionOptions.map((s) => {
                                    const active = selectedSectionIds.includes(s.id);
                                    return (
                                        <button
                                            key={s.id}
                                            onClick={() => toggleSection(s.id)}
                                            aria-pressed={active}
                                            className={`w-full flex items-center gap-3 text-left p-4 rounded-xl border transition-all ${
                                                active
                                                    ? "border-primary bg-primary/5 text-foreground"
                                                    : "border-border bg-card text-foreground/90 hover:border-muted-foreground/40"
                                            }`}
                                        >
                                            <span
                                                className={`w-5 h-5 rounded-md flex-shrink-0 flex items-center justify-center border ${
                                                    active ? "bg-primary border-primary text-primary-foreground" : "border-border"
                                                }`}
                                            >
                                                {active && <Check className="w-3.5 h-3.5" />}
                                            </span>
                                            <span className="text-sm font-medium">
                                                <span className="text-muted-foreground mr-1">{s.id}.</span>
                                                {s.title}
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>

                            {error && (
                                <p className="text-red-700 dark:text-red-400/90 text-sm bg-red-500/10 border border-red-500/20 rounded-xl p-3 mb-4 text-center">
                                    {error}
                                </p>
                            )}

                            <button
                                onClick={() => start(false)}
                                disabled={selectedSectionIds.length === 0}
                                className="w-full min-h-[52px] rounded-full bg-primary text-primary-foreground font-bold hover:brightness-110 transition-all disabled:opacity-40 flex items-center justify-center gap-2"
                            >
                                <Sparkles className="w-4 h-4" /> Open the cards
                            </button>
                        </StoryRise>
                    )}
                </div>
            </MotionConfig>
        );
    }

    // ── Recap ─────────────────────────────────────────────────────────────
    if (finished) {
        const missed = cards.filter((_, i) => marks[i] === "missed");
        const known = cards.length - missed.length;
        const line =
            missed.length === 0
                ? "All of them. You know this. A quiz will prove it."
                : known === 0
                  ? "Tough set, and that's what this is for. Go over them again, or let me quiz you on exactly these."
                  : `You knew ${known} of ${cards.length}. The ${missed.length === 1 ? "one" : missed.length} you missed ${
                        missed.length === 1 ? "is" : "are"
                    } what I'll quiz you on.`;
        return (
            <MotionConfig reducedMotion="user">
                <div className="max-w-xl mx-auto py-6 space-y-6">
                    <NarratorSays mood={missed.length === 0 ? "happy" : "wave"}>
                        <span className="text-base">{line}</span>
                    </NarratorSays>

                    <div className="grid grid-cols-2 gap-3">
                        {[
                            { label: "Knew it", value: known, tone: "text-emerald-700 dark:text-emerald-400", Icon: Check },
                            { label: "Not yet", value: missed.length, tone: "text-amber-700 dark:text-amber-400", Icon: X },
                        ].map(({ label, value, tone, Icon }, i) => (
                            <motion.div
                                key={label}
                                className="rounded-2xl border border-border bg-card p-4 text-center"
                                initial={{ opacity: 0, y: 16, scale: 0.9 }}
                                animate={{ opacity: 1, y: 0, scale: 1 }}
                                transition={{ ...POP_SPRING, delay: 0.3 + i * 0.12 }}
                            >
                                <p className={`text-xs font-semibold uppercase tracking-widest inline-flex items-center gap-1 ${tone}`}>
                                    <Icon className="w-3.5 h-3.5" /> {label}
                                </p>
                                <p className="text-3xl font-bold mt-1">
                                    {value}
                                    <span className="text-base text-muted-foreground font-medium"> / {cards.length}</span>
                                </p>
                            </motion.div>
                        ))}
                    </div>

                    <StoryRise delay={0.6} className="space-y-2.5">
                        {onQuiz && (
                            <button
                                onClick={() => onQuiz(sectionInts(), missed)}
                                className="w-full min-h-[52px] rounded-full bg-primary text-primary-foreground font-bold flex items-center justify-center gap-2"
                            >
                                <Sparkles className="w-4 h-4" />
                                {missed.length > 0 ? "Quiz me on these" : "Quiz me on this note"}
                            </button>
                        )}
                        {missed.length > 0 && (
                            <button
                                onClick={() => {
                                    const again = cards.map((_, i) => i).filter((i) => marks[i] === "missed");
                                    setMarks((prev) => {
                                        const next = { ...prev };
                                        again.forEach((i) => delete next[i]);
                                        return next;
                                    });
                                    startRound(again);
                                }}
                                className="w-full min-h-[48px] rounded-full border border-border font-semibold flex items-center justify-center gap-2 hover:border-primary/50"
                            >
                                <RotateCcw className="w-4 h-4" /> Go again on the {missed.length} Not yet
                            </button>
                        )}
                        <div className="flex justify-center gap-4 pt-1">
                            <button onClick={() => start(true)} className="min-h-[44px] text-sm font-medium text-muted-foreground hover:text-foreground">
                                New cards, same sections
                            </button>
                            <button onClick={() => setCards([])} className="min-h-[44px] text-sm font-medium text-muted-foreground hover:text-foreground">
                                Pick other sections
                            </button>
                        </div>
                    </StoryRise>
                </div>
            </MotionConfig>
        );
    }

    // ── Card viewer ───────────────────────────────────────────────────────
    const cardIdx = deck[pos];
    const card = cards[cardIdx];
    const roundTotal = deck.length;

    return (
        <MotionConfig reducedMotion="user">
            <div ref={viewerRef} className="w-full max-w-2xl mx-auto py-4 pb-16 scroll-mt-16">
                <div className="flex items-center justify-between mb-3">
                    <button
                        onClick={() => setCards([])}
                        className="min-h-[40px] flex items-center text-sm text-muted-foreground hover:text-foreground"
                    >
                        <ArrowLeft className="w-4 h-4 mr-1" /> Sections
                    </button>
                    <span className="text-xs text-muted-foreground font-medium tracking-wider">
                        CARD {pos + 1} OF {roundTotal}
                    </span>
                </div>
                <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden mb-6">
                    <motion.div
                        className="h-full bg-primary origin-left"
                        animate={{ scaleX: pos / roundTotal }}
                        transition={{ type: "spring", stiffness: 200, damping: 30 }}
                    />
                </div>

                {/* The card. Keyed per card so each one enters and flies out on its own. */}
                {/* overflow-x-clip: a flying card mustn't widen the page (sideways scroll on phones). */}
                <div className="relative h-72 sm:h-80 mb-6 overflow-x-clip" style={{ perspective: 1200 }}>
                    <AnimatePresence initial={false} custom={lastFly}>
                        <motion.div
                            key={`${pos}-${cardIdx}`}
                            className="absolute inset-0"
                            custom={lastFly}
                            variants={CARD_VARIANTS}
                            initial="enter"
                            animate="center"
                            exit="fly"
                            transition={{ type: "spring", stiffness: 300, damping: 26 }}
                        >
                            <motion.button
                                type="button"
                                onClick={() => setFlipped((f) => !f)}
                                aria-label={flipped ? "Show the question" : "Show the answer"}
                                className="relative w-full h-full text-left"
                                style={{ transformStyle: "preserve-3d" }}
                                animate={{ rotateY: flipped ? 180 : 0 }}
                                transition={{ type: "spring", stiffness: 260, damping: 24 }}
                            >
                                <span
                                    className="absolute inset-0 bg-card border border-border rounded-2xl shadow-xl overflow-hidden flex flex-col items-center justify-center p-8 overflow-y-auto"
                                    style={{ backfaceVisibility: "hidden", WebkitBackfaceVisibility: "hidden" }}
                                    aria-hidden={flipped}
                                >
                                    <span className="text-[10px] font-bold tracking-widest uppercase text-muted-foreground/70 mb-4">Question</span>
                                    <MarkdownLatex content={card.question} className="text-lg text-foreground font-medium text-center" />
                                </span>
                                <span
                                    className="absolute inset-0 bg-card border border-primary/40 rounded-2xl shadow-xl overflow-hidden flex flex-col items-center justify-center p-8 overflow-y-auto"
                                    style={{ backfaceVisibility: "hidden", WebkitBackfaceVisibility: "hidden", transform: "rotateY(180deg)" }}
                                    aria-hidden={!flipped}
                                >
                                    <span className="text-[10px] font-bold tracking-widest uppercase text-primary/80 mb-4">Answer</span>
                                    <MarkdownLatex content={card.answer} className="text-lg text-foreground text-center" />
                                </span>
                            </motion.button>
                        </motion.div>
                    </AnimatePresence>
                </div>

                {/* Fixed height so the buttons swapping in doesn't move anything. */}
                <div className="min-h-[56px]">
                    {flipped ? (
                        <motion.div
                            key="judge"
                            className="grid grid-cols-2 gap-3"
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={POP_SPRING}
                        >
                            <button
                                onClick={() => mark("missed")}
                                className="min-h-[52px] rounded-full border-2 border-amber-500/60 text-amber-700 dark:text-amber-400 font-bold inline-flex items-center justify-center gap-2 hover:bg-amber-500/10"
                            >
                                <X className="w-4 h-4" /> Not yet
                            </button>
                            <button
                                onClick={() => mark("knew")}
                                className="min-h-[52px] rounded-full bg-primary text-primary-foreground font-bold inline-flex items-center justify-center gap-2"
                            >
                                <Check className="w-4 h-4" /> Knew it
                            </button>
                        </motion.div>
                    ) : (
                        <button
                            onClick={() => setFlipped(true)}
                            className="w-full min-h-[52px] rounded-full border border-border font-semibold hover:border-primary/50"
                        >
                            Tap the card to flip it
                        </button>
                    )}
                </div>

                <div className="flex justify-between items-center mt-4">
                    <button
                        onClick={undo}
                        disabled={pos === 0}
                        className="min-h-[44px] inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground disabled:opacity-0"
                    >
                        <Undo2 className="w-3.5 h-3.5" /> Back one
                    </button>
                    <button
                        onClick={() => start(true)}
                        className="min-h-[44px] inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
                        title="Generate a fresh set"
                    >
                        <RotateCcw className="w-3.5 h-3.5" /> New cards
                    </button>
                </div>
            </div>
        </MotionConfig>
    );
}
