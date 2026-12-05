import { useState } from "react";
import { Loader2, GraduationCap, School, Users } from "lucide-react";
import { setUserType, UserType } from "@/lib/api";
import { NarratorHero, StoryChoice, StoryRise } from "@/components/story/Narrator";
import { ADVANCE_DELAY_MS } from "../utils";

interface WhoAreYouProps {
    accessToken: string;
    currentType: UserType | null;
    onSelect: (type: UserType) => void;
}

const OPTIONS: { value: UserType; label: string; description: string; icon: typeof School }[] = [
    { value: "secondary", label: "Secondary student", description: "SS1 – SS3", icon: School },
    { value: "university", label: "University student", description: "Undergraduate", icon: GraduationCap },
    { value: "parent", label: "Parent or guardian", description: "Following a student's progress", icon: Users },
];

/** The opening beat: Techcess drops in, says hello, and asks who it's for. */
export default function WhoAreYou({ accessToken, currentType, onSelect }: WhoAreYouProps) {
    const [submitting, setSubmitting] = useState<UserType | null>(null);

    // Save fires immediately in the background; the fixed pause before
    // advancing is deliberate pacing, not a wait on the network.
    const handlePick = (type: UserType) => {
        if (submitting) return;
        setSubmitting(type);
        setUserType(type, accessToken).catch((err) => {
            console.error("Failed to set user type:", err);
        });
        setTimeout(() => onSelect(type), ADVANCE_DELAY_MS);
    };

    return (
        <div className="space-y-7">
            <NarratorHero />

            <StoryRise delay={0.75} className="space-y-2">
                <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight leading-tight">
                    Hi! I'm Techcess.
                </h1>
                <p className="text-base text-muted-foreground leading-relaxed">
                    I'll be with you from your first lesson to the exam hall. First, who's this for?
                </p>
            </StoryRise>

            <div className="grid gap-3">
                {OPTIONS.map(({ value, label, description, icon: Icon }, i) => (
                    <StoryChoice
                        key={value}
                        onClick={() => handlePick(value)}
                        disabled={submitting !== null}
                        selected={currentType === value || submitting === value}
                        delay={1.1 + i * 0.1}
                        className="flex items-center gap-4 p-4"
                    >
                        <span className="w-11 h-11 rounded-xl bg-primary/10 flex items-center justify-center text-primary flex-shrink-0">
                            {submitting === value ? <Loader2 className="w-5 h-5 animate-spin" /> : <Icon className="w-5 h-5" />}
                        </span>
                        <span>
                            <span className="block font-semibold text-base">{label}</span>
                            <span className="block text-sm text-muted-foreground font-normal">{description}</span>
                        </span>
                    </StoryChoice>
                ))}
            </div>
        </div>
    );
}
