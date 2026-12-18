import { MotionConfig, motion } from "framer-motion";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NarratorSays, StoryRise } from "@/components/story/Narrator";
import type { SecondaryDashboardResponse } from "@/lib/api";

type Stop = { title: string; sub: string; state: "done" | "now" | "later" };

/**
 * A new student's dashboard opener (fewer than two chapters finished):
 * Techcess points at the path instead of a bare "Continue" card. Built only
 * from what the dashboard already returns: chapters finished, the lesson
 * they're in, and the chapter after it. No invented curriculum order.
 */
export default function FirstStepsPath({
    name,
    data,
    onContinue,
}: {
    name: string;
    data: SecondaryDashboardResponse;
    onContinue: () => void;
}) {
    const { continue_learning: current, recently_completed_chapters: done, next_chapter_preview: upNext } = data;

    const stops: Stop[] = [...done].reverse().slice(-2).map((t) => ({ title: t, sub: "cleared", state: "done" as const }));
    if (current && !done.includes(current.chapter_title)) {
        stops.push({ title: current.chapter_title, sub: `you're on: ${current.subsection_title}`, state: "now" });
    } else if (!current && done.length === 0) {
        stops.push({ title: "Number Bases", sub: "your free first chapter", state: "now" });
    }
    if (upNext && !stops.some((s) => s.title === upNext)) {
        stops.push({ title: upNext, sub: stops.some((s) => s.state === "now") ? "after that" : "up next", state: stops.some((s) => s.state === "now") ? "later" : "now" });
    }

    const nowStop = stops.find((s) => s.state === "now");
    const line =
        done.length === 0 && !current
            ? "Your first stop is Number Bases. It's free, and it's where everything starts."
            : done.length === 0
                ? `You're partway through ${current!.chapter_title}, ${name}. Let's finish it.`
                : `One chapter down, ${name}.${nowStop ? ` Next up: ${nowStop.title}.` : ""} Keep the streak going.`;

    const cta = done.length === 0 && !current ? "Start my first lesson" : current ? "Continue" : "Keep going";

    return (
        <MotionConfig reducedMotion="user">
            <section className="glass-panel rounded-3xl p-5 sm:p-6 space-y-5" aria-label="Your path">
                <NarratorSays mood={done.length > 0 ? "happy" : "wave"}>
                    <span className="text-base sm:text-lg">{line}</span>
                </NarratorSays>

                <ol className="pl-1">
                    {stops.map((s, i) => (
                        <motion.li
                            key={s.title}
                            className="flex gap-4"
                            initial={{ opacity: 0, x: i % 2 ? 40 : -40 }}
                            animate={{ opacity: 1, x: 0 }}
                            transition={{ type: "spring", stiffness: 300, damping: 24, delay: 0.3 + i * 0.15 }}
                        >
                            <div className="flex flex-col items-center w-8">
                                <span
                                    className={`relative w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0 ${
                                        s.state === "done"
                                            ? "bg-primary text-primary-foreground"
                                            : s.state === "now"
                                                ? "border-2 border-primary text-primary bg-primary/10"
                                                : "border-2 border-border text-muted-foreground"
                                    }`}
                                >
                                    {s.state === "now" && (
                                        <motion.span
                                            className="absolute inset-0 rounded-full border-2 border-primary"
                                            animate={{ scale: [1, 1.6], opacity: [0.6, 0] }}
                                            transition={{ duration: 1.4, repeat: Infinity, ease: "easeOut" }}
                                            aria-hidden="true"
                                        />
                                    )}
                                    {s.state === "done" ? <Check className="w-4 h-4" /> : i + 1}
                                </span>
                                {i < stops.length - 1 && (
                                    <motion.span
                                        className={`w-[3px] flex-1 min-h-4 origin-top ${s.state === "done" ? "bg-primary" : "bg-border"}`}
                                        initial={{ scaleY: 0 }}
                                        animate={{ scaleY: 1 }}
                                        transition={{ duration: 0.4, ease: "easeOut", delay: 0.5 + i * 0.15 }}
                                        aria-hidden="true"
                                    />
                                )}
                            </div>
                            <div className="pb-5 pt-1 min-w-0">
                                <p className={`font-semibold ${s.state === "later" ? "text-muted-foreground" : ""}`}>{s.title}</p>
                                <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{s.sub}</p>
                            </div>
                        </motion.li>
                    ))}
                </ol>

                <StoryRise delay={0.4 + stops.length * 0.15}>
                    <Button size="lg" onClick={onContinue} className="w-full sm:w-auto rounded-full px-8" data-testid="button-first-steps">
                        {cta}
                    </Button>
                </StoryRise>
            </section>
        </MotionConfig>
    );
}
