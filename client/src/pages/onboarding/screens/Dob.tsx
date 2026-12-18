import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { saveSecondaryOnboarding, saveUniversityOnboarding, UnderAgeError } from "@/lib/api";
import { NarratorReply, NarratorSays, StoryRise, useNarratorReply } from "@/components/story/Narrator";
import { ScreenProps, calculateAge, ageResponse } from "../utils";

interface DobProps extends ScreenProps {
    userType: "secondary" | "university";
}

export default function Dob({ accessToken, screenNumber, collected, onNext, userType }: DobProps) {
    const [dob, setDob] = useState(collected.dateOfBirth || "");
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const { reply, say, advance } = useNarratorReply();

    const age = dob ? calculateAge(dob) : null;

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!dob || submitting || reply) return;
        setSubmitting(true);
        setError(null);
        try {
            const payload = { screen: screenNumber, date_of_birth: dob };
            if (userType === "secondary") {
                await saveSecondaryOnboarding(payload, accessToken);
            } else {
                await saveUniversityOnboarding(payload, accessToken);
            }
            say(ageResponse(calculateAge(dob), userType), () => onNext({ dateOfBirth: dob }));
        } catch (err) {
            if (err instanceof UnderAgeError) {
                setError("You need to be 13 or older to use Techcess. Come back when you are. I'll be here.");
            } else {
                console.error("Failed to save date of birth:", err);
                setError("Couldn't save that. Please try again.");
            }
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <form onSubmit={handleSubmit} className="space-y-6">
            <NarratorSays mood={error ? "sleepy" : "idle"}>When's your birthday?</NarratorSays>

            <StoryRise delay={0.3} className="space-y-3">
                <label htmlFor="onboarding-dob" className="block text-sm text-muted-foreground">
                    Date of birth
                </label>
                <Input
                    id="onboarding-dob"
                    autoFocus
                    type="date"
                    value={dob}
                    onChange={(e) => setDob(e.target.value)}
                    max={new Date().toISOString().slice(0, 10)}
                    className="text-lg h-12"
                    disabled={submitting || !!reply}
                />
                {age !== null && !error && !reply && (
                    <p className="text-sm text-muted-foreground">You're {age} years old.</p>
                )}
                {error && <p className="text-sm text-red-700 dark:text-red-400">{error}</p>}
            </StoryRise>

            {reply ? (
                <NarratorReply text={reply} onContinue={advance} />
            ) : (
                <StoryRise delay={0.4}>
                    <Button type="submit" size="lg" disabled={!dob || submitting} className="w-full gap-2 rounded-full">
                        {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                        Continue
                    </Button>
                </StoryRise>
            )}
        </form>
    );
}
