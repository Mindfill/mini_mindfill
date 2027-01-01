import { motion } from "framer-motion";
import { EXAM_PREP_ENABLED } from "@/lib/features";

export interface JourneyStop {
    title: string;
    sub: string;
}

export const SECONDARY_JOURNEY: [JourneyStop, JourneyStop, JourneyStop] = [
    { title: "Learn", sub: "lessons that talk back" },
    { title: "Practice", sub: "lock it in, your pace" },
    EXAM_PREP_ENABLED
        ? { title: "Exam Prep", sub: "JAMB & WAEC, fresh sets" }
        : { title: "Progress", sub: "streaks and strong spots" },
];

export const UNIVERSITY_JOURNEY: [JourneyStop, JourneyStop, JourneyStop] = [
    { title: "Your notes", sub: "upload a lecture PDF" },
    { title: "Lessons", sub: "each section, one lesson" },
    { title: "Quiz & cards", sub: "before the test" },
];

// One winding trace through three stops (zig-zag, like the circuit board).
const TRACE = "M60 52 H200 Q230 52 230 82 V122 Q230 147 205 147 H120 Q90 147 90 177 V205 Q90 225 110 225 H284";
const NODES = [
    { cx: 60, cy: 52, at: 0.25 },
    { cx: 230, cy: 122, at: 0.95 },
    { cx: 284, cy: 225, at: 1.65 },
];
// Label anchors beside each node, placed so no label sits on the trace.
const LABELS = [
    { x: 92, y: 24, anchor: "start" as const },
    { x: 202, y: 108, anchor: "end" as const },
    { x: 266, y: 192, anchor: "end" as const },
];

/**
 * The three-stop path drawing itself, each stop lighting up as the trace
 * reaches it: how Techcess shows a new student the shape of what's ahead.
 */
export default function JourneyReveal({ stops }: { stops: [JourneyStop, JourneyStop, JourneyStop] }) {
    return (
        <div className="rounded-3xl border border-border bg-card/60 overflow-hidden">
            <svg
                viewBox="0 0 344 262"
                className="block w-full h-auto"
                role="img"
                aria-label={stops.map((s) => s.title).join(", then ")}
            >
                <path d={TRACE} fill="none" className="stroke-border" strokeWidth={6} strokeLinecap="round" />
                <motion.path
                    d={TRACE}
                    fill="none"
                    className="stroke-primary"
                    strokeWidth={6}
                    strokeLinecap="round"
                    initial={{ pathLength: 0 }}
                    animate={{ pathLength: 1 }}
                    transition={{ duration: 1.6, ease: "easeInOut", delay: 0.3 }}
                />
                {NODES.map((n, i) => (
                    <motion.circle
                        key={i}
                        cx={n.cx}
                        cy={n.cy}
                        r={17}
                        className="fill-primary"
                        style={{ transformBox: "fill-box", transformOrigin: "center" }}
                        initial={{ scale: 0.4, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        transition={{ type: "spring", stiffness: 380, damping: 14, delay: n.at }}
                    />
                ))}
                {LABELS.map((l, i) => (
                    <motion.g
                        key={i}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.45, ease: "easeOut", delay: NODES[i].at + 0.15 }}
                    >
                        <text x={l.x} y={l.y} textAnchor={l.anchor} className="fill-foreground font-display" fontSize={16} fontWeight={700}>
                            {stops[i].title}
                        </text>
                        <text x={l.x} y={l.y + 17} textAnchor={l.anchor} className="fill-muted-foreground" fontSize={12.5}>
                            {stops[i].sub}
                        </text>
                    </motion.g>
                ))}
            </svg>
        </div>
    );
}
