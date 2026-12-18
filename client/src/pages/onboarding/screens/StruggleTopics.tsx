import { useState } from "react";
import { Loader2, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { saveUniversityOnboarding } from "@/lib/api";
import { NarratorReply, NarratorSays, StoryChoice, StoryRise, useNarratorReply } from "@/components/story/Narrator";
import { ScreenProps, STRUGGLE_TOPIC_OPTIONS } from "../utils";

const SOMETHING_ELSE = "Something else";

function topicsReply(topics: string[]): string {
    const named = topics.filter((t) => t !== SOMETHING_ELSE);
    if (named.length === 0) return "No problem. Upload any lecture note and we'll find the hard parts together.";
    const list = named.length === 1 ? named[0] : `${named.slice(0, -1).join(", ")} and ${named[named.length - 1]}`;
    return `${list}. Upload a lecture note on ${named.length === 1 ? "it" : "any of those"} and we'll start there.`;
}

export default function StruggleTopics({ accessToken, screenNumber, onNext }: ScreenProps) {
    const [selected, setSelected] = useState<string[]>([]);
    const [submitting, setSubmitting] = useState(false);
    const { reply, say, advance } = useNarratorReply();

    const toggle = (topic: string) => {
        setSelected((prev) => (prev.includes(topic) ? prev.filter((t) => t !== topic) : [...prev, topic]));
    };

    const handleSubmit = () => {
        if (selected.length === 0 || submitting) return;
        setSubmitting(true);
        saveUniversityOnboarding(
            { screen: screenNumber, initial_struggle_topics: selected },
            accessToken
        ).catch((err) => {
            console.error("Failed to save struggle topics:", err);
        });
        say(topicsReply(selected), () => onNext({ struggleTopics: selected }));
    };

    return (
        <div className="space-y-6">
            <NarratorSays>Which topics are giving you trouble right now?</NarratorSays>

            <StoryRise delay={0.2}>
                <p className="text-sm text-muted-foreground">Pick any that apply.</p>
            </StoryRise>

            <div className="flex flex-wrap gap-2">
                {STRUGGLE_TOPIC_OPTIONS.map((topic, i) => {
                    const active = selected.includes(topic);
                    return (
                        <StoryChoice
                            key={topic}
                            onClick={() => toggle(topic)}
                            disabled={submitting}
                            selected={active}
                            aria-pressed={active}
                            delay={0.25 + i * 0.05}
                            className="flex items-center gap-2 rounded-full px-4"
                        >
                            {active && <Check className="w-4 h-4 text-primary" />}
                            {topic}
                        </StoryChoice>
                    );
                })}
            </div>

            {reply ? (
                <NarratorReply text={reply} onContinue={advance} />
            ) : (
                <StoryRise delay={0.65}>
                    <Button size="lg" disabled={selected.length === 0 || submitting} onClick={handleSubmit} className="w-full gap-2 rounded-full">
                        {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                        These ones
                    </Button>
                </StoryRise>
            )}
        </div>
    );
}
