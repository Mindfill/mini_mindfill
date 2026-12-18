import { useState } from "react";
import { useLocation } from "wouter";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { completeOnboarding } from "@/lib/api";
import { useUserProfile } from "@/hooks/use-user-profile";
import { NarratorSays, StoryRise } from "@/components/story/Narrator";
import { ScreenProps } from "../utils";

export default function ParentDashboardLanding({ accessToken, collected }: ScreenProps) {
    const [, navigate] = useLocation();
    const { refresh: refreshProfile } = useUserProfile();
    const [submitting, setSubmitting] = useState(false);

    const handleContinue = async () => {
        if (submitting) return;
        setSubmitting(true);
        try {
            await completeOnboarding(accessToken);
            await refreshProfile();
            navigate("/dashboard");
        } catch (err) {
            console.error("Failed to complete onboarding:", err);
            setSubmitting(false);
        }
    };

    const name = collected.fullName?.trim();

    return (
        <div className="space-y-8">
            <NarratorSays mood="happy">
                You're set up{name ? `, ${name}` : ""}. Once your child links you, I'll show you how they're doing here.
            </NarratorSays>
            <StoryRise delay={0.4}>
                <Button size="lg" onClick={handleContinue} disabled={submitting} className="w-full gap-2 rounded-full">
                    {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                    Go to dashboard
                </Button>
            </StoryRise>
        </div>
    );
}
