import { useState } from "react";
import { saveSecondaryOnboarding } from "@/lib/api";
import { NarratorReply, NarratorSays, StoryChoice, useNarratorReply } from "@/components/story/Narrator";
import { ScreenProps } from "../utils";

const LEVELS = ["SS1", "SS2", "SS3"] as const;

const REPLIES: Record<(typeof LEVELS)[number], string> = {
    SS1: "SS1. The perfect time to build strong foundations.",
    SS2: "SS2. Halfway there, and the topics start getting serious.",
    SS3: "SS3. Exam year. We'll make every week count.",
};

export default function ClassLevel({ accessToken, screenNumber, onNext }: ScreenProps) {
    const [picked, setPicked] = useState<(typeof LEVELS)[number] | null>(null);
    const { reply, say, advance } = useNarratorReply();

    const handlePick = (level: (typeof LEVELS)[number]) => {
        if (picked) return;
        setPicked(level);
        saveSecondaryOnboarding({ screen: screenNumber, secondary_class_level: level }, accessToken).catch((err) => {
            console.error("Failed to save class level:", err);
        });
        say(REPLIES[level], () => onNext({ secondaryClassLevel: level }));
    };

    return (
        <div className="space-y-8">
            <NarratorSays>Which class are you in right now?</NarratorSays>

            <div className="grid grid-cols-3 gap-3">
                {LEVELS.map((level, i) => (
                    <StoryChoice
                        key={level}
                        onClick={() => handlePick(level)}
                        disabled={picked !== null}
                        selected={picked === level}
                        delay={0.3 + i * 0.08}
                        className="aspect-square flex items-center justify-center text-center font-display text-xl font-bold"
                    >
                        {level}
                    </StoryChoice>
                ))}
            </div>

            {reply && <NarratorReply text={reply} onContinue={advance} />}
        </div>
    );
}
