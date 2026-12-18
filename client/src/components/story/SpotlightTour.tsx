import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MotionConfig, motion } from "framer-motion";
import TechcessBot from "@/components/brand/TechcessBot";
import { useSeenFlag } from "@/hooks/use-seen-flag";
import { POP_SPRING } from "@/components/story/Narrator";

export interface TourStop {
    /** Matches a `data-tour="…"` attribute on the page. Stops whose target isn't on screen are skipped. */
    target: string;
    text: string;
}

const PAD = 8; // space between the target and the spotlight's edge
const CARD_GAP = 12;
const EDGE = 16; // nearest the card may come to the viewport's edge
const GLIDE = { type: "spring", stiffness: 260, damping: 30 } as const;

type Rect = { top: number; left: number; width: number; height: number };

/**
 * A first-visit tour: the page dims, a spotlight glides from one part of it
 * to the next, and Techcess explains each in a sentence (Act 3 of the
 * storyboard). Shown once per student, on any device (useSeenFlag,
 * `tour:<id>`); Skip, Esc or the last "Got it" all mark it seen.
 *
 * It is a modal dialog, so the page underneath can't be clicked mid-tour,
 * and PeekingMascot already stays hidden while a dialog is open.
 */
export default function SpotlightTour({ id, stops, delayMs = 700 }: { id: string; stops: TourStop[]; delayMs?: number }) {
    const { seen, markSeen } = useSeenFlag(`tour:${id}`);
    const [active, setActive] = useState<TourStop[] | null>(null);
    const [index, setIndex] = useState(0);
    const [rect, setRect] = useState<Rect | null>(null);
    const [vh, setVh] = useState(() => window.innerHeight);
    const [vw, setVw] = useState(() => window.innerWidth);
    const cardRef = useRef<HTMLDivElement>(null);
    const nextRef = useRef<HTMLButtonElement>(null);
    const [cardH, setCardH] = useState(170);

    // Start once, after the page has rendered its content, with only the stops
    // that are actually there.
    useEffect(() => {
        if (seen !== false) return; // still checking, or already seen
        const t = window.setTimeout(() => {
            const present = stops.filter((s) => document.querySelector(`[data-tour="${s.target}"]`));
            if (present.length > 0) setActive(present);
        }, delayMs);
        return () => window.clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [seen]);

    const finish = useCallback(() => {
        markSeen();
        setActive(null);
    }, [markSeen]);

    const stop = active?.[index] ?? null;

    // Bring the current target into view, then follow it on scroll/resize.
    useEffect(() => {
        if (!stop) return;
        const el = document.querySelector<HTMLElement>(`[data-tour="${stop.target}"]`);
        if (!el) {
            // Gone since the tour started (a re-render): move on rather than point at nothing.
            if (active && index < active.length - 1) setIndex((i) => i + 1);
            else finish();
            return;
        }
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        el.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
        const measure = () => {
            const r = el.getBoundingClientRect();
            setRect({ top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 });
            setVh(window.innerHeight);
            setVw(window.innerWidth);
        };
        measure();
        let raf = 0;
        const onMove = () => {
            cancelAnimationFrame(raf);
            raf = requestAnimationFrame(measure);
        };
        // Capture: the app scrolls inside a nested container, not the window.
        window.addEventListener("scroll", onMove, true);
        window.addEventListener("resize", onMove);
        const settle = window.setTimeout(measure, 450); // after the smooth scroll
        return () => {
            window.removeEventListener("scroll", onMove, true);
            window.removeEventListener("resize", onMove);
            window.clearTimeout(settle);
            cancelAnimationFrame(raf);
        };
    }, [stop, active, index, finish]);

    useLayoutEffect(() => {
        if (cardRef.current) setCardH(cardRef.current.offsetHeight);
    }, [stop, rect]);

    useEffect(() => {
        if (!stop) return;
        nextRef.current?.focus({ preventScroll: true });
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") finish();
        };
        document.addEventListener("keydown", onKey);
        return () => document.removeEventListener("keydown", onKey);
    }, [stop, finish]);

    if (!active || !stop || !rect) return null;

    const last = index === active.length - 1;
    const below = rect.top + rect.height + CARD_GAP + cardH <= vh - EDGE;
    const cardTop = below
        ? rect.top + rect.height + CARD_GAP
        : Math.max(EDGE, rect.top - CARD_GAP - cardH);
    const cardW = Math.min(380, vw - EDGE * 2);
    const cardLeft = Math.min(Math.max(EDGE, rect.left), vw - EDGE - cardW);

    return createPortal(
        <MotionConfig reducedMotion="user">
            <div className="fixed inset-0 z-[70]" role="dialog" aria-modal="true" aria-labelledby="spotlight-tour-text">
                {/* Click-catcher: the dimmed page isn't usable mid-tour. */}
                <div className="absolute inset-0" onClick={(e) => e.stopPropagation()} />
                <motion.div
                    aria-hidden="true"
                    className="absolute rounded-2xl border-2 border-primary pointer-events-none"
                    style={{ boxShadow: "0 0 0 9999px rgba(3, 6, 9, 0.72)" }}
                    initial={{ opacity: 0, ...rect }}
                    animate={{ opacity: 1, ...rect }}
                    transition={{ ...GLIDE, opacity: { duration: 0.3 } }}
                />
                <motion.div
                    ref={cardRef}
                    className="absolute flex items-start gap-2.5"
                    style={{ width: cardW }}
                    initial={{ top: cardTop, left: cardLeft }}
                    animate={{ top: cardTop, left: cardLeft }}
                    transition={GLIDE}
                >
                    <motion.div
                        className="flex-shrink-0"
                        initial={{ x: 120, rotate: 12, opacity: 0 }}
                        animate={{ x: 0, rotate: 0, opacity: 1 }}
                        transition={{ type: "spring", stiffness: 300, damping: 16 }}
                    >
                        <TechcessBot mood="happy" size={52} headOnly />
                    </motion.div>
                    <motion.div
                        key={index}
                        className="flex-1 min-w-0 rounded-2xl rounded-tl-md border border-primary/30 bg-card px-4 py-3 shadow-xl space-y-3"
                        style={{ transformOrigin: "0% 0%" }}
                        initial={{ opacity: 0, scale: 0.7 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={POP_SPRING}
                    >
                        <p id="spotlight-tour-text" className="text-[15px] leading-relaxed">
                            {stop.text}
                        </p>
                        <div className="flex items-center gap-2">
                            <span className="flex-1 text-xs text-muted-foreground">
                                {active.length > 1 ? `${index + 1} of ${active.length}` : ""}
                            </span>
                            {!last && (
                                <button
                                    type="button"
                                    onClick={finish}
                                    className="min-h-[44px] px-3 text-sm font-medium text-muted-foreground hover:text-foreground"
                                >
                                    Skip
                                </button>
                            )}
                            <button
                                ref={nextRef}
                                type="button"
                                onClick={() => (last ? finish() : setIndex((i) => i + 1))}
                                className="min-h-[44px] px-5 rounded-full bg-primary text-primary-foreground text-sm font-semibold"
                            >
                                {last ? "Got it" : "Next"}
                            </button>
                        </div>
                    </motion.div>
                </motion.div>
            </div>
        </MotionConfig>,
        document.body,
    );
}
