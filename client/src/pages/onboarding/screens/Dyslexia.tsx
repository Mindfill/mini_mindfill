import { useState } from "react";
import { saveSecondaryOnboarding, saveUniversityOnboarding } from "@/lib/api";
import { applyDyslexiaFont } from "@/lib/dyslexiaFont";
import { NarratorReply, NarratorSays, StoryChoice, StoryRise, useNarratorReply } from "@/components/story/Narrator";
import { ScreenProps } from "../utils";

interface DyslexiaProps extends ScreenProps {
    userType: "secondary" | "university";
}

/**
 * Asks whether the student is dyslexic and switches the whole app to
 * OpenDyslexic if so. Placed early in the flow so the rest of onboarding is
 * already in the right font. Techcess's reply is then the first thing
 * rendered in it, which shows the student it worked.
 *
 * The font applies immediately on click; the save is best-effort in the
 * background (same pattern as Sentiment), so a slow or failed request never
 * blocks the answer taking effect.
 */
export default function Dyslexia({ accessToken, screenNumber, collected, onNext, userType }: DyslexiaProps) {
    const [picked, setPicked] = useState<boolean | null>(null);
    const { reply, say, advance } = useNarratorReply();
    const name = collected.fullName?.trim();

    const handlePick = (hasDyslexia: boolean) => {
        if (picked !== null) return;
        setPicked(hasDyslexia);

        applyDyslexiaFont(hasDyslexia);

        const payload = { screen: screenNumber, has_dyslexia: hasDyslexia };
        const save = userType === "secondary"
            ? saveSecondaryOnboarding(payload, accessToken)
            : saveUniversityOnboarding(payload, accessToken);
        save.catch((err) => console.error("Failed to save dyslexia preference:", err));

        say(
            hasDyslexia ? "Done. This is the new font, everywhere in Techcess." : "Got it. Standard font it is.",
            () => onNext({ hasDyslexia }),
        );
    };

    return (
        <div className="space-y-6">
            <NarratorSays>
                {name ? `Nice to meet you, ${name}. ` : ""}Are you dyslexic?
            </NarratorSays>

            <StoryRise delay={0.25}>
                <p className="text-sm text-muted-foreground">
                    If you are, I'll switch the whole app to a font designed to be easier to read. You can
                    change this any time from the sidebar.
                </p>
            </StoryRise>

            <div className="grid gap-2.5">
                <StoryChoice
                    onClick={() => handlePick(true)}
                    disabled={picked !== null}
                    selected={picked === true}
                    aria-pressed={picked === true}
                    delay={0.35}
                >
                    Yes, use the easier-to-read font
                </StoryChoice>
                <StoryChoice
                    onClick={() => handlePick(false)}
                    disabled={picked !== null}
                    selected={picked === false}
                    aria-pressed={picked === false}
                    delay={0.45}
                >
                    No, keep the standard font
                </StoryChoice>
            </div>

            <StoryRise delay={0.55}>
                <p className="text-xs text-muted-foreground">
                    This is just a reading preference. It doesn't change your lessons, and we don't treat it as a
                    medical record.
                </p>
            </StoryRise>

            {reply && <NarratorReply text={reply} onContinue={advance} />}
        </div>
    );
}
