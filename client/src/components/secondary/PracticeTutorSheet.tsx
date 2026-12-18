import MiniTutorSheet from "@/components/secondary/MiniTutorSheet";
import { fetchPracticeChat, streamPracticeExplain, type PracticeQuestion } from "@/lib/secondaryApi";

/**
 * "Ask tutor" on one practice question. The sheet itself (loading, opening
 * turn, send queue, visuals) is MiniTutorSheet, shared with Exam Prep.
 */
export default function PracticeTutorSheet({
    quizId,
    question,
    accessToken,
    open,
    onOpenChange,
}: {
    quizId: string;
    question: PracticeQuestion;
    accessToken: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    return (
        <MiniTutorSheet
            threadKey={question.id}
            questionText={question.question_text}
            load={() => fetchPracticeChat(quizId, question.id, accessToken)}
            stream={(message, handlers) => streamPracticeExplain(quizId, question.id, message, accessToken, handlers)}
            open={open}
            onOpenChange={onOpenChange}
        />
    );
}
