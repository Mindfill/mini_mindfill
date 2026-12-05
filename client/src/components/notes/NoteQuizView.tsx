import { useEffect, useMemo, useRef, useState } from "react";
import { gsap } from "gsap";
import { fetchQuizSections, submitQuizResults, type QuizAttempt, type QuizQuestion, type QuizSectionOption } from "@/lib/api";
import MarkdownLatex from "@/components/ui/markdown-latex";
import { stripOptionLabel } from "@/lib/quizOptions";
import CorrectAnswerBurst from "@/components/quiz/CorrectAnswerBurst";
import TheoryExplainModal, { type TheoryExplainContext } from "@/components/notes/TheoryExplainModal";
import TechcessBot from "@/components/brand/TechcessBot";
import {
    CheckCircle,
    XCircle,
    ChevronRight,
    Loader2,
    RefreshCw,
    Sparkles,
    ArrowLeft,
    Check,
    HelpCircle,
} from "lucide-react";

type QuizType = "objective" | "theory";

interface NoteQuizViewProps {
    questions: QuizQuestion[];
    title: string;
    noteId: string;
    accessToken: string;
    /** From generate_quiz; sent back on submission (null until a quiz loads). */
    quizSessionId: string | null;
    /** The type of the currently loaded quiz (default "objective" when no quiz is loaded yet). */
    quizType: QuizType;
    onClose: () => void;
    /** Generate a quiz for the chosen section ids (integers) and chosen quiz type. */
    onGenerate: (sectionIds: number[], quizType: QuizType) => void;
    /** Clear the current quiz to return to the section picker. */
    onClearQuiz: () => void;
    generating?: boolean;
    /** Not-yet flashcards the quiz being generated leans on (0 = a plain quiz). */
    focusCount?: number;
}

const normalize = (s: string) => (s ?? "").trim();

/**
 * Interactive multiple-choice quiz. The section picker fetches sections from
 * GET /quiz/{note_id}; the chosen section ids are sent to POST
 * /notes/{note_id}/quiz. Correctness is evaluated locally against `answer`.
 */
export default function NoteQuizView({
    questions,
    title,
    noteId,
    accessToken,
    quizSessionId,
    quizType,
    onClose,
    onGenerate,
    onClearQuiz,
    generating = false,
    focusCount = 0,
}: NoteQuizViewProps) {
    const [currentIndex, setCurrentIndex] = useState(0);
    const [selected, setSelected] = useState<string | null>(null);
    const [submitted, setSubmitted] = useState(false);
    const [answers, setAnswers] = useState<(string | null)[]>([]);
    const [finished, setFinished] = useState(false);
    const [explainContext, setExplainContext] = useState<TheoryExplainContext | null>(null);

    // Section picker state (shown when there's no quiz yet)
    const [sectionOptions, setSectionOptions] = useState<QuizSectionOption[]>([]);
    const [selectedSectionIds, setSelectedSectionIds] = useState<string[]>([]);
    const [loadingSections, setLoadingSections] = useState(false);
    const [sectionsError, setSectionsError] = useState<string | null>(null);
    const [selectedType, setSelectedType] = useState<QuizType>("objective");

    const showPicker = questions.length === 0;

    // Load sections whenever we're on the picker.
    useEffect(() => {
        if (!showPicker || !noteId || !accessToken) return;
        let cancelled = false;
        setLoadingSections(true);
        setSectionsError(null);
        fetchQuizSections(noteId, accessToken)
            .then((secs) => {
                if (!cancelled) setSectionOptions(secs);
            })
            .catch((err) => {
                console.error("Failed to load quiz sections:", err);
                if (!cancelled) setSectionsError("Couldn't load sections. Make sure the note has been onboarded first.");
            })
            .finally(() => {
                if (!cancelled) setLoadingSections(false);
            });
        return () => {
            cancelled = true;
        };
    }, [showPicker, noteId, accessToken]);

    const toggleSection = (id: string) => {
        setSelectedSectionIds((prev) =>
            prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]
        );
    };

    const allSelected = sectionOptions.length > 0 && selectedSectionIds.length === sectionOptions.length;
    const toggleAll = () => {
        setSelectedSectionIds(allSelected ? [] : sectionOptions.map((s) => s.id));
    };

    // The generation endpoint expects section ids as integers.
    const handleGenerate = () => {
        if (selectedSectionIds.length === 0) return;
        onGenerate(selectedSectionIds.map((id) => Number(id)), selectedType);
    };

    const handleNewQuiz = () => {
        reset();
        setSelectedSectionIds([]);
        onClearQuiz();
    };

    const total = questions.length;
    const current = questions[currentIndex];

    // Resolve `answer` to the matching option text. Handles the answer being the
    // exact option text (true/false + most MCQ), a bare letter ("A"/"B"), or a
    // labelled form ("A) 5", "A. 5", "A: 5"). Falls back to the raw answer.
    const correctOption = (q: QuizQuestion): string => {
        const ans = normalize(q.answer);

        const exact = q.options.find((o) => normalize(o) === ans);
        if (exact !== undefined) return exact;

        if (/^[A-Za-z]$/.test(ans)) {
            const idx = ans.toUpperCase().charCodeAt(0) - 65;
            if (idx >= 0 && idx < q.options.length) return q.options[idx];
        }

        const stripped = ans.replace(/^[A-Za-z][).:]\s*/, "").trim();
        const labelled = q.options.find((o) => normalize(o) === stripped);
        if (labelled !== undefined) return labelled;

        return q.answer;
    };

    // Options and the selection are option text; grade against the resolved option.
    const isCorrect = (q: QuizQuestion, choice: string | null) =>
        choice != null && normalize(choice) === normalize(correctOption(q));

    const score = useMemo(
        () => answers.reduce((acc, a, i) => acc + (isCorrect(questions[i], a) ? 1 : 0), 0),
        [answers, questions]
    );

    // Submit results once, when the quiz finishes (best-effort analytics).
    const submittedResultsRef = useRef(false);
    // A new quiz session means a fresh submission is allowed, and a fresh run:
    // a quiz started from the flashcard recap replaces the questions from
    // outside, so the old position/answers/score screen must not carry over.
    useEffect(() => {
        submittedResultsRef.current = false;
        setCurrentIndex(0);
        setSelected(null);
        setSubmitted(false);
        setAnswers([]);
        setFinished(false);
    }, [quizSessionId]);
    useEffect(() => {
        if (!finished || submittedResultsRef.current || !quizSessionId) return;
        submittedResultsRef.current = true;

        const attempts: QuizAttempt[] = questions.map((q, i) => {
            const ans = answers[i] ?? null;
            return {
                question: q.question,
                type: q.type ?? "multiple_choice",
                user_answer: ans,
                correct_answer: correctOption(q),
                is_correct: isCorrect(q, ans),
                difficulty: q.difficulty ?? "medium",
            };
        });

        submitQuizResults(noteId, { quiz_session_id: quizSessionId, quiz_type: quizType, score, total, attempts }, accessToken).catch(
            (err) => console.error("Failed to submit quiz results:", err)
        );
    }, [finished, quizSessionId, quizType, noteId, accessToken, questions, answers, score, total]);

    const feedbackIconRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (submitted && current && isCorrect(current, selected) && feedbackIconRef.current) {
            gsap.fromTo(
                feedbackIconRef.current,
                { scale: 0.5, rotate: -15 },
                { scale: 1, rotate: 0, duration: 0.5, ease: "back.out(2.5)" }
            );
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [submitted, currentIndex]);

    const reset = () => {
        setCurrentIndex(0);
        setSelected(null);
        setSubmitted(false);
        setAnswers([]);
        setFinished(false);
    };

    const handleSubmit = () => {
        if (selected == null || submitted) return;
        setAnswers((prev) => {
            const next = [...prev];
            next[currentIndex] = selected;
            return next;
        });
        setSubmitted(true);
    };

    const handleNext = () => {
        if (currentIndex + 1 >= total) {
            setFinished(true);
        } else {
            setCurrentIndex((i) => i + 1);
            setSelected(null);
            setSubmitted(false);
        }
    };

    // ── Generating screen (quiz generation takes ~20s) ────────────────────
    if (generating) {
        return (
            <div className="max-w-2xl mx-auto py-16 px-6 flex flex-col items-center text-center" role="status">
                <TechcessBot mood="thinking" size={84} title="Writing your quiz" />
                <h2 className="text-xl font-bold text-foreground mt-5 mb-2">Building your quiz…</h2>
                <p className="text-muted-foreground max-w-sm leading-relaxed">
                    {focusCount > 0
                        ? `Leaning on the ${focusCount === 1 ? "card" : `${focusCount} cards`} you marked Not yet. `
                        : ""}
                    This usually takes about <span className="font-semibold text-foreground">20 seconds</span>.
                </p>
            </div>
        );
    }

    // ── Section picker (shown when there's no quiz yet) ───────────────────
    if (showPicker) {
        return (
            <div className="max-w-2xl mx-auto py-12 px-6">
                <div className="flex flex-col items-center text-center mb-8">
                    <div className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center mb-6">
                        <Sparkles className="w-8 h-8 text-primary" />
                    </div>
                    <h2 className="text-xl font-bold text-foreground mb-2">Build a quiz</h2>
                    <p className="text-muted-foreground max-w-sm leading-relaxed">
                        Choose the sections you want to be tested on.
                    </p>
                </div>

                <div className="flex justify-center gap-2 mb-8">
                    {(["objective", "theory"] as QuizType[]).map((t) => (
                        <button
                            key={t}
                            onClick={() => setSelectedType(t)}
                            className={`flex-1 py-3 px-4 rounded-xl border text-sm font-semibold capitalize transition-colors ${
                                selectedType === t
                                    ? "bg-primary/20 border-primary text-primary"
                                    : "bg-card border-border text-muted-foreground hover:bg-muted"
                            }`}
                        >
                            {t}
                        </button>
                    ))}
                </div>

                {loadingSections ? (
                    <div className="flex justify-center py-10">
                        <Loader2 className="w-6 h-6 animate-spin text-primary" />
                    </div>
                ) : sectionsError ? (
                    <div className="text-center bg-red-500/10 border border-red-500/20 rounded-2xl p-6">
                        <p className="text-red-700 dark:text-red-400/90 text-sm">{sectionsError}</p>
                    </div>
                ) : sectionOptions.length === 0 ? (
                    <div className="text-center bg-card border border-border rounded-2xl p-6">
                        <p className="text-muted-foreground text-sm">No sections found for this note.</p>
                    </div>
                ) : (
                    <>
                        <div className="flex justify-between items-center mb-3">
                            <span className="text-[11px] font-bold tracking-widest uppercase text-muted-foreground">
                                {selectedSectionIds.length} selected
                            </span>
                            <button
                                onClick={toggleAll}
                                className="text-xs font-semibold text-primary hover:underline"
                            >
                                {allSelected ? "Clear all" : "Select all"}
                            </button>
                        </div>

                        <div className="space-y-2 mb-8">
                            {sectionOptions.map((s) => {
                                const active = selectedSectionIds.includes(s.id);
                                return (
                                    <button
                                        key={s.id}
                                        onClick={() => toggleSection(s.id)}
                                        className={`w-full flex items-center gap-3 text-left p-4 rounded-xl border transition-all ${
                                            active
                                                ? "border-primary bg-primary/5 text-foreground"
                                                : "border-border bg-card text-foreground/90 hover:border-muted-foreground/40"
                                        }`}
                                    >
                                        <span
                                            className={`w-5 h-5 rounded-md flex-shrink-0 flex items-center justify-center border ${
                                                active ? "bg-primary border-primary text-primary-foreground" : "border-border"
                                            }`}
                                        >
                                            {active && <Check className="w-3.5 h-3.5" />}
                                        </span>
                                        <span className="text-sm font-medium">
                                            <span className="text-muted-foreground mr-1">{s.id}.</span>
                                            {s.title}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>

                        <button
                            onClick={handleGenerate}
                            disabled={generating || selectedSectionIds.length === 0}
                            className="w-full bg-primary hover:bg-primary/90 text-primary-foreground py-4 rounded-xl font-bold text-sm transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                        >
                            {generating ? (
                                <>
                                    <Loader2 className="w-4 h-4 animate-spin" /> Generating…
                                </>
                            ) : (
                                <>
                                    <Sparkles className="w-4 h-4" /> Generate Quiz
                                </>
                            )}
                        </button>
                    </>
                )}
            </div>
        );
    }

    // ── Results screen ────────────────────────────────────────────────────
    if (finished) {
        const accuracy = total > 0 ? (score / total) * 100 : 0;
        let msg = "Keep going. Revisit the note chat and try again.";
        if (accuracy >= 80) msg = "Strong work. Your understanding of this note is solid.";
        else if (accuracy >= 50) msg = "Good effort. Review what you missed and try again.";

        return (
            <div className="max-w-3xl mx-auto py-12 px-6 pb-32 animate-in fade-in zoom-in-95 duration-500">
                <div className="text-center mb-16">
                    <div className="w-24 h-24 mx-auto bg-gradient-to-br from-primary to-blue-500 rounded-full flex items-center justify-center p-[2px] mb-8">
                        <div className="w-full h-full bg-background rounded-full flex items-center justify-center">
                            <CheckCircle className="w-10 h-10 text-primary" />
                        </div>
                    </div>

                    <h2 className="text-4xl font-bold text-foreground mb-2">
                        {score} <span className="text-muted-foreground text-2xl">/ {total}</span>
                    </h2>
                    <p className="text-primary font-semibold tracking-wide mb-6">
                        {Math.round(accuracy)}% ACCURACY
                    </p>
                    <p className="text-muted-foreground text-lg mb-12">{msg}</p>

                    <div className="flex flex-col sm:flex-row justify-center gap-4">
                        <button
                            onClick={reset}
                            className="px-8 py-3 rounded-xl border border-border hover:bg-card transition-colors text-foreground font-medium"
                        >
                            Try Again
                        </button>
                        <button
                            onClick={handleNewQuiz}
                            disabled={generating}
                            className="px-8 py-3 rounded-xl border border-border hover:bg-card transition-colors text-foreground font-medium flex items-center justify-center gap-2 disabled:opacity-50"
                        >
                            <RefreshCw className="w-4 h-4" />
                            New Quiz
                        </button>
                        <button
                            onClick={onClose}
                            className="px-8 py-3 rounded-xl bg-primary text-primary-foreground font-bold hover:brightness-110 transition-colors"
                        >
                            Back to Chat
                        </button>
                    </div>
                </div>

                {/* Review */}
                <div className="space-y-6">
                    <h3 className="text-2xl font-bold mb-6 border-b border-border pb-4">Review Your Answers</h3>
                    {questions.map((q, i) => {
                        const ans = answers[i] ?? null;
                        const correct = isCorrect(q, ans);
                        return (
                            <div
                                key={q.id ?? i}
                                className={`p-6 rounded-2xl border ${
                                    correct ? "border-emerald-500/20 bg-emerald-500/5" : "border-red-500/20 bg-red-500/5"
                                }`}
                            >
                                <div className="flex items-start justify-between gap-4 mb-4">
                                    <div className="flex-1">
                                        <MarkdownLatex
                                            content={`${i + 1}. ${q.question}`}
                                            className="text-lg text-foreground font-medium"
                                        />
                                    </div>
                                    {correct ? (
                                        <span className="flex-shrink-0 flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium text-sm bg-emerald-500/10 px-3 py-1 rounded-full">
                                            <CheckCircle className="w-4 h-4" /> Correct
                                        </span>
                                    ) : (
                                        <span className="flex-shrink-0 flex items-center gap-1 text-red-700 dark:text-red-400 font-medium text-sm bg-red-500/10 px-3 py-1 rounded-full">
                                            <XCircle className="w-4 h-4" /> Incorrect
                                        </span>
                                    )}
                                </div>

                                <div className="space-y-3">
                                    <div className="flex flex-col">
                                        <span className="text-xs text-muted-foreground uppercase tracking-wider mb-1">
                                            Your Answer
                                        </span>
                                        <MarkdownLatex content={ans ?? "Unanswered"} className={`text-sm font-medium ${correct ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}`} />
                                    </div>
                                    {!correct && (
                                        <div className="flex flex-col">
                                            <span className="text-xs text-muted-foreground uppercase tracking-wider mb-1">
                                                Correct Answer
                                            </span>
                                            <MarkdownLatex content={correctOption(q)} className="text-sm font-medium text-foreground/90" />
                                        </div>
                                    )}
                                    {q.explanation && (
                                        <div className="flex flex-col pt-3 border-t border-border/50">
                                            <span className="text-xs text-muted-foreground uppercase tracking-wider mb-1">
                                                Explanation
                                            </span>
                                            <MarkdownLatex
                                                content={q.explanation}
                                                className="text-sm text-foreground/80 leading-relaxed"
                                            />
                                        </div>
                                    )}
                                    {!correct && quizType === "theory" && (
                                        <button
                                            onClick={() =>
                                                setExplainContext({
                                                    question: q.question,
                                                    options: q.options,
                                                    studentAnswer: ans ?? "",
                                                    correctAnswer: correctOption(q),
                                                    explanation: q.explanation ?? "",
                                                    difficulty: q.difficulty,
                                                })
                                            }
                                            className="self-start flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline pt-1"
                                        >
                                            <HelpCircle className="w-3.5 h-3.5" /> Explain this
                                        </button>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>

                {explainContext && (
                    <TheoryExplainModal
                        noteId={noteId}
                        accessToken={accessToken}
                        context={explainContext}
                        onClose={() => setExplainContext(null)}
                    />
                )}
            </div>
        );
    }

    // ── Active question screen ────────────────────────────────────────────
    const answeredCorrect = submitted && isCorrect(current, selected);

    return (
        <div className="w-full max-w-2xl mx-auto py-8 px-6 pb-24 relative">
            <button
                onClick={onClose}
                className="absolute top-0 right-6 flex items-center text-sm text-muted-foreground hover:text-foreground transition-colors"
            >
                <ArrowLeft className="w-4 h-4 mr-1" /> Exit Quiz
            </button>

            {/* Progress */}
            <div className="w-full max-w-2xl mx-auto mb-8">
                <div className="flex justify-between text-xs text-muted-foreground mb-2 font-medium tracking-wider">
                    <span>QUESTION {currentIndex + 1} OF {total}</span>
                    <span className="truncate max-w-[200px] text-muted-foreground/70">{title}</span>
                </div>
                <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden">
                    <div
                        className="h-full bg-primary transition-all duration-500 ease-out"
                        style={{ width: `${((currentIndex + 1) / total) * 100}%` }}
                    />
                </div>
            </div>

            {/* Question card */}
            <div className="bg-card border border-border rounded-2xl p-8 mb-6 shadow-xl">
                <div className="mb-8">
                    <MarkdownLatex content={current.question} className="text-lg text-foreground font-medium" />
                </div>
                <div className="space-y-3">
                    {current.options.map((opt, i) => {
                        const isSelected = selected === opt;
                        const isCorrectOpt = normalize(opt) === normalize(correctOption(current));
                        let btnClass = "border-border hover:bg-muted text-foreground/90";

                        if (submitted) {
                            if (isCorrectOpt) {
                                btnClass = "border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400";
                            } else if (isSelected) {
                                btnClass = "border-red-500/50 bg-red-500/10 text-red-700 dark:text-red-400";
                            } else {
                                btnClass = "border-border opacity-50 text-muted-foreground";
                            }
                        } else if (isSelected) {
                            btnClass = "border-primary bg-primary/5 text-foreground";
                        }

                        return (
                            <button
                                key={i}
                                disabled={submitted}
                                onClick={() => setSelected(opt)}
                                className={`w-full text-left p-4 rounded-xl border transition-all duration-200 flex items-start ${btnClass}`}
                            >
                                <span className="mr-3 text-muted-foreground font-mono text-sm mt-0.5">
                                    {String.fromCharCode(65 + i)}
                                </span>
                                <div className="flex-1">
                                    {/* Strip any "(a)" baked into the option text — the letter
                                        beside it is the label. */}
                                    <MarkdownLatex content={stripOptionLabel(opt)} className="text-inherit" />
                                </div>
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Feedback */}
            {submitted && (
                <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
                    <div
                        className={`relative p-6 rounded-2xl border mb-6 ${
                            answeredCorrect ? "bg-emerald-500/10 border-emerald-500/20" : "bg-red-500/10 border-red-500/20"
                        }`}
                    >
                        {answeredCorrect && <CorrectAnswerBurst triggerKey={currentIndex} />}
                        <h4
                            className={`flex items-center gap-2 font-bold mb-3 ${
                                answeredCorrect ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"
                            }`}
                        >
                            <div ref={answeredCorrect ? feedbackIconRef : undefined}>
                                {answeredCorrect ? <CheckCircle className="w-5 h-5" /> : <XCircle className="w-5 h-5" />}
                            </div>
                            {answeredCorrect ? "Correct" : "Incorrect"}
                        </h4>
                        {!answeredCorrect && (
                            <div className="text-sm text-foreground/90 mb-3 flex gap-1">
                                <span className="text-muted-foreground flex-shrink-0">Correct answer:</span>
                                <MarkdownLatex content={correctOption(current)} className="font-medium" />
                            </div>
                        )}
                        {current.explanation && (
                            <MarkdownLatex
                                content={current.explanation}
                                className="text-sm leading-relaxed text-foreground/90"
                            />
                        )}
                        {!answeredCorrect && quizType === "theory" && (
                            <button
                                onClick={() =>
                                    setExplainContext({
                                        question: current.question,
                                        options: current.options,
                                        studentAnswer: selected ?? "",
                                        correctAnswer: correctOption(current),
                                        explanation: current.explanation ?? "",
                                        difficulty: current.difficulty,
                                    })
                                }
                                className="mt-4 flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
                            >
                                <HelpCircle className="w-3.5 h-3.5" /> Explain this
                            </button>
                        )}
                    </div>

                    <div className="flex justify-end">
                        <button
                            onClick={handleNext}
                            className="px-8 py-3 rounded-xl bg-primary text-primary-foreground font-bold flex items-center hover:brightness-110 transition-all"
                        >
                            {currentIndex + 1 >= total ? "Finish Quiz" : "Next Question"}
                            <ChevronRight className="w-5 h-5 ml-1" />
                        </button>
                    </div>
                </div>
            )}

            {explainContext && (
                <TheoryExplainModal
                    noteId={noteId}
                    accessToken={accessToken}
                    context={explainContext}
                    onClose={() => setExplainContext(null)}
                />
            )}

            {/* Submit */}
            {!submitted && (
                <div className="flex justify-end mt-6">
                    <button
                        onClick={handleSubmit}
                        disabled={selected == null}
                        className="px-8 py-3 rounded-xl bg-primary text-primary-foreground font-bold flex items-center hover:brightness-110 transition-colors disabled:opacity-50"
                    >
                        {currentIndex + 1 >= total ? "Submit & Finish" : "Submit"}
                    </button>
                </div>
            )}
        </div>
    );
}
