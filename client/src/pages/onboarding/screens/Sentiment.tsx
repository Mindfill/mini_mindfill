import { useState } from "react";
import { saveSecondaryOnboarding, saveUniversityOnboarding } from "@/lib/api";
import { NarratorReply, NarratorSays, StoryChoice, StoryRise, useNarratorReply } from "@/components/story/Narrator";
import { ScreenProps, SENTIMENT_OPTIONS } from "../utils";

interface SentimentProps extends ScreenProps {
    userType: "secondary" | "university";
}

export default function Sentiment({ accessToken, screenNumber, onNext, userType }: SentimentProps) {
    const [picked, setPicked] = useState<string | null>(null);
    const { reply, say, advance } = useNarratorReply();

    const handlePick = (value: string) => {
        if (picked) return;
        setPicked(value);
        const payload = { screen: screenNumber, education_sentiment: value };
        const save = userType === "secondary"
            ? saveSecondaryOnboarding(payload, accessToken)
            : saveUniversityOnboarding(payload, accessToken);
        save.catch((err) => console.error("Failed to save sentiment:", err));
        const response = SENTIMENT_OPTIONS.find((o) => o.value === value)?.response ?? "Thanks for being honest.";
        say(response, () => onNext({ educationSentiment: value }));
    };

    return (
        <div className="space-y-6">
            <NarratorSays>Real talk: is school actually worth it?</NarratorSays>

            <div className="grid gap-2.5">
                {SENTIMENT_OPTIONS.map((opt, i) => (
                    <StoryChoice
                        key={opt.value}
                        onClick={() => handlePick(opt.value)}
                        disabled={picked !== null}
                        selected={picked === opt.value}
                        delay={0.3 + i * 0.07}
                    >
                        {opt.label}
                    </StoryChoice>
                ))}
            </div>

            <StoryRise delay={0.6}>
                <p className="text-xs text-muted-foreground">
                    Your answer is completely anonymous. We genuinely want to know.
                </p>
            </StoryRise>

            {reply && <NarratorReply text={reply} onContinue={advance} />}
        </div>
    );
}
