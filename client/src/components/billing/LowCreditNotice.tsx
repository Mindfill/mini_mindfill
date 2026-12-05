import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { useLocation } from "wouter";
import { useCredits } from "@/hooks/use-credits";
import { useUserProfile } from "@/hooks/use-user-profile";
import { useAuth } from "@/hooks/use-auth";
import { useSeenFlag } from "@/hooks/use-seen-flag";
import TechcessBot from "@/components/brand/TechcessBot";

/** Matches CreditsDisplay, where the sidebar bar turns red. */
const LOW = 2;
const VERY_LOW = 0.5;

/** Where the heads-up would get in the way, or the student is already deciding. */
const QUIET_PATHS = [/^\/upgrade/, /^\/onboarding/, /^\/notes\/[^/]+\/sections\//];

/**
 * Techcess warns a free-plan university student before the credits run out,
 * instead of the first sign being a failed lesson (storyboard, uni row).
 *
 * Credits are metered by actual AI cost, so the note never promises "N more
 * lessons": it says what's left and that everything uses a little. Two
 * levels (≤ 2, ≤ 0.5), each shown once per calendar month per account
 * (useSeenFlag `credits-low:YYYY-MM` / `credits-very-low:YYYY-MM`), and only
 * when the balance is at or under that line — including on load.
 *
 * Not shown mid-lesson: the lesson page has its own out-of-credits banner and
 * the student is busy there; it appears on the next screen instead.
 */
export default function LowCreditNotice() {
    const { credits, isPaid } = useCredits();
    const { userType } = useUserProfile();
    const { user } = useAuth();
    const [location, navigate] = useLocation();

    const tier =
        userType === "university" && !isPaid && credits !== null
            ? credits <= VERY_LOW
                ? "very-low"
                : credits <= LOW
                  ? "low"
                  : null
            : null;
    const month = new Date().toISOString().slice(0, 7);
    const { seen, markSeen } = useSeenFlag(tier ? `credits-${tier}:${month}` : null);

    const quiet = QUIET_PATHS.some((re) => re.test(location));
    const show = !!tier && seen === false && !quiet;

    const firstName = String(user?.user_metadata?.full_name || "").trim().split(/\s+/)[0] || "";
    const left = Math.max(0, credits ?? 0);
    const line =
        left <= 0
            ? `You're out of credits${firstName ? `, ${firstName}` : ""}, so new lessons, quizzes and cards will pause for now.`
            : tier === "very-low"
              ? `You're nearly out: ${left.toFixed(2)} credits left. Spend them on what matters most this week.`
              : `Heads up${firstName ? `, ${firstName}` : ""}: you're down to ${left.toFixed(2)} credits. Reading notes, lessons, quizzes and cards each use a little.`;

    return (
        <MotionConfig reducedMotion="user">
            <AnimatePresence>
                {show && (
                    <div className="fixed inset-x-0 bottom-4 z-[60] flex justify-center px-4 pointer-events-none">
                        <motion.div
                            role="status"
                            aria-live="polite"
                            className="pointer-events-auto w-full max-w-md flex items-start gap-3 rounded-2xl border border-amber-500/40 bg-card/95 backdrop-blur-xl p-4 shadow-2xl"
                            initial={{ y: 80, opacity: 0 }}
                            animate={{ y: 0, opacity: 1 }}
                            exit={{ y: 80, opacity: 0, transition: { duration: 0.2 } }}
                            transition={{ type: "spring", stiffness: 300, damping: 24, delay: 1.2 }}
                        >
                            <motion.div
                                className="shrink-0"
                                initial={{ rotate: -12, scale: 0.6 }}
                                animate={{ rotate: 0, scale: 1 }}
                                transition={{ type: "spring", stiffness: 380, damping: 12, delay: 1.45 }}
                            >
                                <TechcessBot mood="thinking" size={48} headOnly />
                            </motion.div>
                            <div className="min-w-0 space-y-3">
                                <p className="text-sm leading-relaxed">{line}</p>
                                <div className="flex gap-2">
                                    <button
                                        onClick={() => {
                                            markSeen();
                                            navigate("/upgrade");
                                        }}
                                        className="min-h-[40px] px-4 rounded-full bg-primary text-primary-foreground text-sm font-semibold"
                                    >
                                        See plans
                                    </button>
                                    <button
                                        onClick={markSeen}
                                        className="min-h-[40px] px-4 rounded-full text-sm font-medium text-muted-foreground hover:text-foreground"
                                    >
                                        Got it
                                    </button>
                                </div>
                            </div>
                        </motion.div>
                    </div>
                )}
            </AnimatePresence>
        </MotionConfig>
    );
}
