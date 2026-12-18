import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { saveUniversityOnboarding } from "@/lib/api";
import { NarratorReply, NarratorSays, StoryRise, useNarratorReply } from "@/components/story/Narrator";
import { ScreenProps } from "../utils";

const MATHS_HEAVY = /engineer|physic|math|comput|chemi|statist|econom|architect/i;

export default function InstitutionCourse({ accessToken, screenNumber, collected, onNext }: ScreenProps) {
    const [institution, setInstitution] = useState(collected.institutionName || "");
    const [course, setCourse] = useState(collected.courseOfStudy || "");
    const [submitting, setSubmitting] = useState(false);
    const { reply, say, advance } = useNarratorReply();

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        const inst = institution.trim();
        const crs = course.trim();
        if (!inst || !crs || submitting) return;
        setSubmitting(true);
        saveUniversityOnboarding(
            { screen: screenNumber, institution_name: inst, course_of_study: crs },
            accessToken
        ).catch((err) => {
            console.error("Failed to save institution/course:", err);
        });
        say(
            `${crs} at ${inst}. ` +
                (MATHS_HEAVY.test(crs)
                    ? "Lots of maths ahead. That happens to be my favourite."
                    : "I'll keep up with whatever your lecturers throw at you."),
            () => onNext({ institutionName: inst, courseOfStudy: crs }),
        );
    };

    const name = collected.fullName?.trim();

    return (
        <form onSubmit={handleSubmit} className="space-y-6">
            <NarratorSays>{name ? `Nice one, ${name}. ` : ""}Where are you studying, and what?</NarratorSays>

            <StoryRise delay={0.3} className="space-y-4 text-left">
                <div className="space-y-1.5">
                    <Label htmlFor="institution">University / Institution</Label>
                    <Input
                        id="institution"
                        autoFocus
                        value={institution}
                        onChange={(e) => setInstitution(e.target.value)}
                        placeholder="e.g., University of Lagos"
                        className="h-12"
                        disabled={submitting}
                    />
                </div>
                <div className="space-y-1.5">
                    <Label htmlFor="course">Course of study</Label>
                    <Input
                        id="course"
                        value={course}
                        onChange={(e) => setCourse(e.target.value)}
                        placeholder="e.g., Computer Engineering"
                        className="h-12"
                        disabled={submitting}
                    />
                </div>
            </StoryRise>

            {reply ? (
                <NarratorReply text={reply} onContinue={advance} />
            ) : (
                <StoryRise delay={0.4}>
                    <Button
                        type="submit"
                        size="lg"
                        disabled={!institution.trim() || !course.trim() || submitting}
                        className="w-full gap-2 rounded-full"
                    >
                        {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                        That's where I am
                    </Button>
                </StoryRise>
            )}
        </form>
    );
}
