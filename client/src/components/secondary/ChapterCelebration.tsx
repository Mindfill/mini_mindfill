import { useEffect, useRef, useState } from "react";
import { MotionConfig, motion } from "framer-motion";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import type { Progression } from "@/lib/secondaryApi";
import { fetchSecondaryDashboard, type SecondaryDashboardResponse } from "@/lib/api";
import { secondaryKeys } from "@/lib/secondaryQueries";
import { useSecondaryShell } from "@/components/secondary/SecondaryShell";
import TechcessBot from "@/components/brand/TechcessBot";
import ClearedRing from "@/components/story/ClearedRing";
import { POP_SPRING, StoryRise } from "@/components/story/Narrator";

/**
 * Full-screen "chapter cleared" moment, in the storyboard's style: the ring
 * draws itself, the check pops, sparks fly, and Techcess says something about
 * it. Continues on the button, not a timer, so a student who looks away
 * doesn't miss it.
 *
 * The streak and "first chapter" line come from a fresh dashboard fetch (the
 * session that just completed has already moved both). That fetch also warms
 * the dashboard for the student's next visit. The moment never waits on it:
 * those two pieces simply appear when it lands.
 */
export default function ChapterCelebration({ progression, onContinue }: { progression: Progression; onContinue: () => void }) {
    const { accessToken } = useSecondaryShell();
    const btnRef = useRef<HTMLButtonElement>(null);

    const { data, isError } = useQuery<SecondaryDashboardResponse>({
        queryKey: secondaryKeys.dashboard(),
        queryFn: () => fetchSecondaryDashboard(accessToken),
        staleTime: 0,
        retry: false,
    });

    // The dashboard takes a few seconds to build. Rather than show one line
    // and swap it for another under the student's eyes, Techcess "types"
    // until it lands, then says the right thing once. Never longer than 3.5 s.
    const [timedOut, setTimedOut] = useState(false);
    useEffect(() => {
        const t = window.setTimeout(() => setTimedOut(true), 3500);
        return () => window.clearTimeout(t);
    }, []);
    const ready = !!data || isError || timedOut;

    useEffect(() => {
        // After the entrance, so the focus ring doesn't flash mid-animation.
        const t = window.setTimeout(() => btnRef.current?.focus(), 1600);
        return () => window.clearTimeout(t);
    }, []);

    const next = progression.next;
    const completedCount = data ? data.chapter_rings.filter((r) => r.is_complete).length : null;
    const streak = data?.streak.current_streak ?? 0;

    const line = progression.subject_completed
        ? "You finished the whole subject. That's huge."
        : completedCount === 1
            ? "Your first chapter. That's how it starts."
            : next
                ? `Up next: ${next.chapter_title}.`
                : "You've finished everything available for now.";

    return (
        <MotionConfig reducedMotion="user">
            <motion.div
                role="dialog"
                aria-modal="true"
                aria-labelledby="chapter-complete-title"
                className="fixed inset-0 z-50 flex items-center justify-center bg-background/85 backdrop-blur-md px-4 overflow-y-auto"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.3 }}
            >
                <div className="text-center max-w-md w-full space-y-6 py-10">
                    <ClearedRing />

                    <StoryRise delay={1.35} className="space-y-2">
                        <p className="text-xs uppercase tracking-widest text-primary font-semibold">
                            {progression.subject_completed ? "Subject complete" : "Chapter cleared"}
                        </p>
                        <h2 id="chapter-complete-title" className="font-display text-3xl md:text-4xl font-bold tracking-tight">
                            {progression.chapter_title}
                        </h2>
                    </StoryRise>

                    <StoryRise delay={1.6} className="flex items-end justify-center gap-2.5 text-left min-h-[64px]">
                        <TechcessBot mood={ready ? "happy" : "thinking"} size={48} headOnly />
                        {ready ? (
                            <motion.p
                                key="line"
                                className="rounded-2xl rounded-bl-md border border-primary/30 bg-primary/10 px-4 py-2.5 text-sm leading-relaxed"
                                style={{ transformOrigin: "0% 100%" }}
                                initial={{ opacity: 0, scale: 0.6 }}
                                animate={{ opacity: 1, scale: 1 }}
                                transition={POP_SPRING}
                                aria-live="polite"
                            >
                                {line}
                                {completedCount === 1 && next ? ` Up next: ${next.chapter_title}.` : ""}
                            </motion.p>
                        ) : (
                            <span
                                className="rounded-2xl rounded-bl-md border border-border bg-card px-4 py-3.5 inline-flex gap-1.5"
                                aria-label="Techcess is typing"
                            >
                                {[0, 1, 2].map((i) => (
                                    <motion.span
                                        key={i}
                                        className="w-1.5 h-1.5 rounded-full bg-muted-foreground"
                                        animate={{ opacity: [0.3, 1, 0.3], y: [0, -3, 0] }}
                                        transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.15 }}
                                    />
                                ))}
                            </span>
                        )}
                    </StoryRise>

                    {/* Space held for the streak badge so the button never jumps when it lands. */}
                    <div className="min-h-[46px] flex justify-center">
                    {ready && streak > 0 && (
                        <StoryRise delay={0} className="flex justify-center">
                            <div className="inline-flex items-center gap-2 rounded-2xl border border-border bg-card px-4 py-2.5">
                                <motion.svg
                                    viewBox="0 0 24 24"
                                    width={22}
                                    height={22}
                                    aria-hidden="true"
                                    className="fill-amber-500"
                                    initial={{ scale: 0, rotate: -20 }}
                                    animate={{ scale: 1, rotate: 0 }}
                                    transition={{ type: "spring", stiffness: 380, damping: 11, delay: 0.25 }}
                                >
                                    <path d="M12 2c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2.5 1.5-4 2.5-5 .3 1.6 1.1 2.5 2 2.5-1-3 0-6 .5-8.5z" />
                                </motion.svg>
                                <span className="text-sm font-medium">
                                    {streak === 1 ? "Day 1 of your streak" : `${streak}-day streak`}
                                </span>
                            </div>
                        </StoryRise>
                    )}
                    </div>

                    <StoryRise delay={1.9}>
                        <button
                            ref={btnRef}
                            onClick={onContinue}
                            className="min-h-[52px] px-8 rounded-full bg-primary text-primary-foreground font-semibold inline-flex items-center gap-2"
                        >
                            {next ? "Keep going" : "Back to chapters"} <ArrowRight className="w-5 h-5" />
                        </button>
                    </StoryRise>
                </div>
            </motion.div>
        </MotionConfig>
    );
}
