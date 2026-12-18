import { ReactNode } from "react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { ArrowLeft } from "lucide-react";

interface OnboardingShellProps {
    children: ReactNode;
    step: number;
    totalSteps: number;
    onBack?: () => void;
    /** Changes on every screen change — retriggers the enter/exit. */
    transitionKey: string | number;
}

/**
 * Onboarding is told as a conversation with Techcess (the storyboard David
 * approved 2026-12-05): each screen is one beat, entering on a soft spring.
 * MotionConfig makes every framer animation under it honour
 * prefers-reduced-motion.
 */
export default function OnboardingShell({ children, step, totalSteps, onBack, transitionKey }: OnboardingShellProps) {
    const segments = totalSteps + 1;

    return (
        <MotionConfig reducedMotion="user">
            <div className="h-[100dvh] w-full bg-background text-foreground flex flex-col overflow-hidden">
                <div className="flex-1 flex flex-col relative isolate overflow-hidden">
                    <div className="absolute inset-0 -z-10 bg-brand-gradient opacity-50 pointer-events-none" />

                    <header className="flex items-center gap-4 px-5 sm:px-8 py-5 flex-shrink-0 relative z-10">
                        {onBack ? (
                            <button
                                onClick={onBack}
                                className="w-11 h-11 rounded-full flex items-center justify-center hover-elevate active-elevate-2 border border-border flex-shrink-0"
                                aria-label="Back"
                            >
                                <ArrowLeft className="w-4 h-4" />
                            </button>
                        ) : (
                            <div className="w-11 h-11 flex-shrink-0" />
                        )}
                        {/* One segment means the flow isn't known yet (nobody has
                            said who it's for), so there's no progress to show. */}
                        <div
                            className={`flex-1 flex gap-1.5 ${segments <= 1 ? "invisible" : ""}`}
                            role="progressbar"
                            aria-valuemin={1}
                            aria-valuemax={segments}
                            aria-valuenow={step + 1}
                            aria-label="Onboarding progress"
                        >
                            {Array.from({ length: segments }, (_, i) => (
                                <div key={i} className="h-1.5 flex-1 rounded-full bg-border overflow-hidden">
                                    <motion.div
                                        className="h-full bg-primary origin-left"
                                        initial={false}
                                        animate={{ scaleX: i <= step ? 1 : 0 }}
                                        transition={{ duration: 0.4, ease: "easeOut" }}
                                    />
                                </div>
                            ))}
                        </div>
                    </header>

                    {/* overflow-y-auto lives on `main` itself (not a flex-centered
                        ancestor) — a flex container that both centers its content
                        AND scrolls can leave the top of tall/overflowing content
                        unreachable. The inner min-h-full wrapper centers short
                        screens and just flows (scrollable) for tall ones. */}
                    <main className="flex-1 overflow-y-auto px-5 sm:px-8 pb-10 relative z-10">
                        <div className="min-h-full flex items-center justify-center py-6">
                            <AnimatePresence mode="wait">
                                <motion.div
                                    key={transitionKey}
                                    initial={{ opacity: 0, y: 24, scale: 0.98 }}
                                    animate={{ opacity: 1, y: 0, scale: 1 }}
                                    exit={{ opacity: 0, y: -16, transition: { duration: 0.2, ease: "easeIn" } }}
                                    transition={{ type: "spring", stiffness: 260, damping: 26 }}
                                    className="w-full max-w-lg"
                                >
                                    {children}
                                </motion.div>
                            </AnimatePresence>
                        </div>
                    </main>
                </div>
            </div>
        </MotionConfig>
    );
}
