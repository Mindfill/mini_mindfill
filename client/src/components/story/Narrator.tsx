import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import TechcessBot, { type BotMood } from "@/components/brand/TechcessBot";
import { Button } from "@/components/ui/button";

/**
 * The storytelling layer: Techcess the mascot narrates a flow, a bubble at a
 * time. Built to the storyboard David approved on 2026-12-05 (same timings).
 * Put <MotionConfig reducedMotion="user"> above it: under prefers-reduced-motion
 * the movement drops out and only opacity changes remain. TechcessBot's own CSS
 * motion already handles reduced motion.
 */

/** Bubbles and chips: a quick spring with a small overshoot. */
export const POP_SPRING = { type: "spring", stiffness: 420, damping: 22 } as const;

/** Fades up into place, `delay` seconds after mounting. */
export function StoryRise({
    delay = 0,
    className = "",
    children,
}: {
    delay?: number;
    className?: string;
    children: ReactNode;
}) {
    return (
        <motion.div
            className={className}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: "easeOut", delay }}
        >
            {children}
        </motion.div>
    );
}

/**
 * The full mascot dropping in with a squash-and-bounce: the opening beat of a
 * story. Wave mood raises its arm as it lands.
 */
export function NarratorHero({ mood = "wave", size = 132 }: { mood?: BotMood; size?: number }) {
    return (
        <motion.div
            className="w-fit"
            initial={{ y: -160, opacity: 0 }}
            animate={{ y: [-160, 10, -6, 0], scaleX: [1, 1.06, 0.97, 1], scaleY: [1, 0.9, 1.03, 1], opacity: [0, 1, 1, 1] }}
            transition={{ duration: 0.9, times: [0, 0.55, 0.75, 1], ease: "easeOut" }}
            style={{ transformOrigin: "50% 100%" }}
        >
            <TechcessBot mood={mood} size={size} />
        </motion.div>
    );
}

/**
 * Techcess asking or saying something: its head beside a speech bubble that
 * pops from the corner nearest the mascot. Give it a `key` that changes with
 * the line, so a new line pops in fresh.
 */
export function NarratorSays({
    children,
    mood = "idle",
    delay = 0,
}: {
    children: ReactNode;
    mood?: BotMood;
    delay?: number;
}) {
    return (
        <div className="flex items-end gap-2.5">
            <TechcessBot mood={mood} size={52} headOnly />
            <motion.div
                className="min-w-0 rounded-2xl rounded-bl-md border border-border bg-card px-4 py-3 font-display text-lg sm:text-xl font-semibold leading-snug"
                style={{ transformOrigin: "0% 100%" }}
                initial={{ opacity: 0, scale: 0.6 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ ...POP_SPRING, delay }}
            >
                {children}
            </motion.div>
        </div>
    );
}

/**
 * Techcess reacting to what the student just picked. Lands under the choices;
 * the flow moves on by itself after a reading pause, or straight away from
 * the Continue button.
 */
export function NarratorReply({ text, onContinue }: { text: string; onContinue?: () => void }) {
    // On a long screen (a list of goals on a phone) the reply lands below the
    // fold; bring it into view so it isn't missed before the flow moves on.
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        ref.current?.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
    }, [text]);

    return (
        <div ref={ref} className="space-y-3 scroll-mb-6" aria-live="polite">
            <motion.p
                className="w-fit max-w-full rounded-2xl rounded-tl-md border border-primary/30 bg-primary/10 px-4 py-3 text-base leading-relaxed"
                style={{ transformOrigin: "0% 0%" }}
                initial={{ opacity: 0, scale: 0.6 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={POP_SPRING}
            >
                {text}
            </motion.p>
            {onContinue && (
                <StoryRise delay={0.35}>
                    <Button type="button" size="lg" onClick={onContinue} className="w-full rounded-full">
                        Continue
                    </Button>
                </StoryRise>
            )}
        </div>
    );
}

/** A tappable answer: rises in on a stagger and gives under the finger. */
export function StoryChoice({
    selected = false,
    onClick,
    disabled,
    delay = 0,
    className = "",
    children,
    ...rest
}: {
    selected?: boolean;
    onClick?: () => void;
    disabled?: boolean;
    delay?: number;
    className?: string;
    children: ReactNode;
} & Pick<React.ButtonHTMLAttributes<HTMLButtonElement>, "aria-pressed" | "type">) {
    return (
        <motion.button
            type="button"
            {...rest}
            onClick={onClick}
            disabled={disabled}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: "easeOut", delay }}
            whileTap={{ scale: 0.97 }}
            className={`min-h-12 rounded-2xl border-[1.5px] px-4 py-3 text-left text-sm font-medium transition-colors hover:border-primary/60 disabled:cursor-default ${
                selected ? "border-primary bg-primary/10" : "border-border bg-card"
            } ${className}`}
        >
            {children}
        </motion.button>
    );
}

/**
 * Show Techcess's reaction, then move on once it has had time to be read
 * (about 200 ms a word, 1.4–2.8 s), or at once when `advance` is called.
 */
export function useNarratorReply() {
    const [reply, setReply] = useState<string | null>(null);
    const timer = useRef<number>();
    const then = useRef<(() => void) | null>(null);

    useEffect(() => () => window.clearTimeout(timer.current), []);

    const advance = useCallback(() => {
        window.clearTimeout(timer.current);
        const next = then.current;
        then.current = null;
        next?.();
    }, []);

    const say = useCallback(
        (text: string, next: () => void, holdMs?: number) => {
            window.clearTimeout(timer.current);
            setReply(text);
            then.current = next;
            const words = text.trim().split(/\s+/).length;
            timer.current = window.setTimeout(advance, holdMs ?? Math.min(2800, Math.max(1400, words * 200)));
        },
        [advance],
    );

    return { reply, say, advance };
}
