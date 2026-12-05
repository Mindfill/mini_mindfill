import { motion } from "framer-motion";

const SPARK_COLOURS = ["hsl(var(--primary))", "hsl(190 95% 62%)", "hsl(32 90% 62%)", "hsl(345 90% 72%)"];
const SPARKS = Array.from({ length: 12 }, (_, i) => {
    const angle = (i / 12) * Math.PI * 2;
    const r = 96 + (i % 3) * 22;
    return { x: Math.cos(angle) * r, y: Math.sin(angle) * r, colour: SPARK_COLOURS[i % 4], delay: 1.25 + (i % 4) * 0.03 };
});

/**
 * A completion ring that draws itself to full, then the check pops in and a
 * burst of sparks flies out: the "you did it" beat of the storyboard.
 * Under reduced motion (MotionConfig reducedMotion="user") it just appears.
 */
export default function ClearedRing({ size = 150 }: { size?: number }) {
    return (
        <div className="relative mx-auto" style={{ width: size, height: size }} aria-hidden="true">
            {SPARKS.map((s, i) => (
                <motion.span
                    key={i}
                    className="absolute left-1/2 top-1/2 w-2 h-2 -ml-1 -mt-1 rounded-[2px]"
                    style={{ background: s.colour }}
                    initial={{ x: 0, y: 0, scale: 0.4, opacity: 0 }}
                    // Burst distance scales with the ring (designed at 150px).
                    animate={{ x: (s.x * size) / 150, y: (s.y * size) / 150, scale: size < 80 ? 0.7 : 1, opacity: [0, 1, 0] }}
                    transition={{ duration: 0.9, ease: "easeOut", delay: s.delay }}
                />
            ))}
            <svg viewBox="0 0 170 170" width={size} height={size} className="-rotate-90">
                <circle cx="85" cy="85" r="70" fill="none" className="stroke-border" strokeWidth={12} />
                <motion.circle
                    cx="85"
                    cy="85"
                    r="70"
                    fill="none"
                    className="stroke-primary"
                    strokeWidth={12}
                    strokeLinecap="round"
                    initial={{ pathLength: 0 }}
                    animate={{ pathLength: 1 }}
                    transition={{ duration: 1.1, ease: [0.6, 0, 0.3, 1], delay: 0.2 }}
                />
            </svg>
            <motion.div
                className="absolute inset-0 flex items-center justify-center"
                initial={{ scale: 0, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: "spring", stiffness: 420, damping: 14, delay: 1.15 }}
            >
                <svg viewBox="0 0 24 24" width={size * 0.36} height={size * 0.36} fill="none" className="stroke-primary" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
            </motion.div>
        </div>
    );
}
