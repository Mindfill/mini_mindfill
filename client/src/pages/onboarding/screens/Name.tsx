import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { saveSecondaryOnboarding, saveUniversityOnboarding, saveParentOnboarding, UserType } from "@/lib/api";
import { NarratorSays, StoryRise } from "@/components/story/Narrator";
import { ADVANCE_DELAY_MS, ScreenProps } from "../utils";

interface NameProps extends ScreenProps {
    userType: UserType;
}

const COPY: Record<UserType, string> = {
    secondary: "First things first. What should I call you?",
    university: "First things first. What should I call you?",
    parent: "Welcome. What should I call you?",
};

export default function Name({ accessToken, screenNumber, collected, onNext, userType }: NameProps) {
    const [fullName, setFullName] = useState(collected.fullName || "");
    const [submitting, setSubmitting] = useState(false);

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        const trimmed = fullName.trim();
        if (!trimmed || submitting) return;
        setSubmitting(true);
        const save =
            userType === "secondary"
                ? saveSecondaryOnboarding({ screen: screenNumber, full_name: trimmed }, accessToken)
                : userType === "university"
                ? saveUniversityOnboarding({ screen: screenNumber, full_name: trimmed }, accessToken)
                : saveParentOnboarding({ screen: screenNumber, full_name: trimmed }, accessToken);
        save.catch((err) => console.error("Failed to save name:", err));
        setTimeout(() => onNext({ fullName: trimmed }), ADVANCE_DELAY_MS);
    };

    return (
        <form onSubmit={handleSubmit} className="space-y-8">
            <NarratorSays>{COPY[userType]}</NarratorSays>

            <StoryRise delay={0.3} className="space-y-3">
                <label htmlFor="onboarding-name" className="block text-sm text-muted-foreground">
                    Your name
                </label>
                <Input
                    id="onboarding-name"
                    autoFocus
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    autoComplete="name"
                    className="text-lg h-12"
                    disabled={submitting}
                />
                <Button type="submit" size="lg" disabled={!fullName.trim() || submitting} className="w-full gap-2 rounded-full">
                    {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                    That's me
                </Button>
            </StoryRise>
        </form>
    );
}
