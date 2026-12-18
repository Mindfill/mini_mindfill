import { useState } from "react";
import { Loader2, Check } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { saveSecondaryOnboarding } from "@/lib/api";
import { NarratorReply, NarratorSays, StoryChoice, StoryRise, useNarratorReply } from "@/components/story/Narrator";
import { ScreenProps, SECONDARY_GOAL_OPTIONS } from "../utils";

/** Techcess's answer to the first goal picked, so the student feels heard. */
const GOAL_REPLIES: Record<string, string> = {
    "Engineer something that changes Nigeria": "An engineer. Maths and physics are your tools, so we'll sharpen them properly.",
    "Become a doctor": "A doctor. Then chemistry and biology will matter a lot, and I'll make them make sense.",
    "Understand how the world actually works": "My favourite reason. We'll go past memorising, to why things work.",
    "Get into a great university": "Then your exam scores are the door. We'll train for them from day one.",
    "Make my family proud": "That's a good reason to show up every day. I'll help you see the progress.",
    "Build something of my own": "A builder. I'll show you how what you learn turns into things you can make.",
};
const OTHER_REPLY = "I like that. I'll keep it in mind as we go.";

export default function Goals({ accessToken, screenNumber, collected, onNext }: ScreenProps) {
    const [selected, setSelected] = useState<string[]>(collected.lifeGoals || []);
    const [otherOpen, setOtherOpen] = useState(false);
    const [otherText, setOtherText] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const { reply, say, advance } = useNarratorReply();

    const toggle = (goal: string) => {
        setSelected((prev) => (prev.includes(goal) ? prev.filter((g) => g !== goal) : [...prev, goal]));
    };

    const handleSubmit = () => {
        const goals = [...selected];
        if (otherOpen && otherText.trim()) goals.push(otherText.trim());
        if (goals.length === 0 || submitting) return;
        setSubmitting(true);
        saveSecondaryOnboarding({ screen: screenNumber, life_goals: goals }, accessToken).catch((err) => {
            console.error("Failed to save goals:", err);
        });
        say(GOAL_REPLIES[goals[0]] ?? OTHER_REPLY, () => onNext({ lifeGoals: goals }));
    };

    const goalCount = selected.length + (otherOpen && otherText.trim() ? 1 : 0);
    const name = collected.fullName?.trim();

    return (
        <div className="space-y-6">
            <NarratorSays>What are you working towards{name ? `, ${name}` : ""}?</NarratorSays>

            <StoryRise delay={0.2}>
                <p className="text-sm text-muted-foreground">Pick as many as you like.</p>
            </StoryRise>

            <div className="grid gap-2.5">
                {SECONDARY_GOAL_OPTIONS.map((goal, i) => {
                    const active = selected.includes(goal);
                    return (
                        <StoryChoice
                            key={goal}
                            onClick={() => toggle(goal)}
                            disabled={submitting}
                            selected={active}
                            aria-pressed={active}
                            delay={0.25 + i * 0.06}
                            className="flex items-center gap-3"
                        >
                            <Tick on={active} />
                            {goal}
                        </StoryChoice>
                    );
                })}

                <StoryChoice
                    onClick={() => setOtherOpen((o) => !o)}
                    disabled={submitting}
                    selected={otherOpen}
                    aria-pressed={otherOpen}
                    delay={0.25 + SECONDARY_GOAL_OPTIONS.length * 0.06}
                    className="flex items-center gap-3"
                >
                    <Tick on={otherOpen} />
                    Something else. I'll tell you myself
                </StoryChoice>
                {otherOpen && (
                    <Input
                        autoFocus
                        value={otherText}
                        onChange={(e) => setOtherText(e.target.value)}
                        placeholder="What's your goal?"
                        aria-label="Your goal"
                        disabled={submitting}
                    />
                )}
            </div>

            {reply ? (
                <NarratorReply text={reply} onContinue={advance} />
            ) : (
                <StoryRise delay={0.7}>
                    <Button size="lg" disabled={goalCount === 0 || submitting} onClick={handleSubmit} className="w-full gap-2 rounded-full">
                        {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                        Continue
                    </Button>
                </StoryRise>
            )}
        </div>
    );
}

function Tick({ on }: { on: boolean }) {
    return (
        <span
            className={`w-5 h-5 rounded-full border flex items-center justify-center flex-shrink-0 transition-colors ${
                on ? "bg-primary border-primary" : "border-muted-foreground"
            }`}
        >
            {on && <Check className="w-3.5 h-3.5 text-primary-foreground" />}
        </span>
    );
}
