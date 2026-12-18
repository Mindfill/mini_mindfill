import { useState } from "react";
import { useLocation } from "wouter";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { completeOnboarding } from "@/lib/api";
import { useUserProfile } from "@/hooks/use-user-profile";
import { NarratorSays, StoryRise } from "@/components/story/Narrator";
import JourneyReveal, { UNIVERSITY_JOURNEY } from "@/components/story/JourneyReveal";
import { ScreenProps } from "../utils";

/** The end of a university student's onboarding: how Techcess works, then straight to their first upload. */
export default function UniversityDashboardLanding({ accessToken, collected }: ScreenProps) {
    const [, navigate] = useLocation();
    const { refresh: refreshProfile } = useUserProfile();
    const [submitting, setSubmitting] = useState<"notes" | "dashboard" | null>(null);

    const finish = async (to: "notes" | "dashboard") => {
        if (submitting) return;
        setSubmitting(to);
        try {
            await completeOnboarding(accessToken);
            await refreshProfile();
            navigate(to === "notes" ? "/notes" : "/dashboard");
        } catch (err) {
            console.error("Failed to complete onboarding:", err);
            setSubmitting(null);
        }
    };

    const name = collected.fullName?.trim();

    return (
        <div className="space-y-6">
            <NarratorSays mood="happy">Here's how I work{name ? `, ${name}` : ""}.</NarratorSays>

            <StoryRise delay={0.2}>
                <JourneyReveal stops={UNIVERSITY_JOURNEY} />
            </StoryRise>

            <StoryRise delay={2} className="space-y-3">
                <p className="text-sm text-muted-foreground">
                    You start with 10 free credits. We'll let you know when it's time to upgrade.
                </p>
                <Button size="lg" onClick={() => finish("notes")} disabled={submitting !== null} className="w-full gap-2 rounded-full">
                    {submitting === "notes" && <Loader2 className="w-4 h-4 animate-spin" />}
                    Upload my first note
                </Button>
                <Button
                    size="lg"
                    variant="ghost"
                    onClick={() => finish("dashboard")}
                    disabled={submitting !== null}
                    className="w-full gap-2 rounded-full text-muted-foreground"
                >
                    {submitting === "dashboard" && <Loader2 className="w-4 h-4 animate-spin" />}
                    Look around first
                </Button>
            </StoryRise>
        </div>
    );
}
