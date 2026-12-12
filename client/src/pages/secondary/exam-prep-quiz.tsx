import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation, useParams } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import SecondaryShell, { AccessErrorState, PageLoader } from "@/components/secondary/SecondaryShell";
import DiagnosticPreparing from "@/components/secondary/DiagnosticPreparing";
import MiniTutorSheet from "@/components/secondary/MiniTutorSheet";
import MarkdownLatex from "@/components/ui/markdown-latex";
import OptionChoices from "@/components/quiz/OptionChoices";
import CorrectAnswerBurst from "@/components/quiz/CorrectAnswerBurst";
import { ProgressBar } from "@/components/secondary/ProgressBar";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { ArrowRight, CheckCircle2, ChevronLeft, Clock, Loader2, Maximize2, MessageSquare, RotateCcw, XCircle } from "lucide-react";
import {
    answerExamQuestion,
    createExamQuiz,
    EXAM_PAPER_LABEL,
    fetchExamChat,
    fetchExamQuiz,
    finishExamQuiz,
    PRACTICE_DIFFICULTY_LABEL,
    revealExamSolution,
    SecondaryApiError,
    selfMarkExamQuestion,
    streamExamExplain,
    viewExamQuestion,
    type ExamAnswerState,
    type ExamFigure,
    type ExamItem,
    type ExamPartReveal,
    type ExamQuiz,
    type ExamTheoryFormat,
    type ExamTicks,
} from "@/lib/secondaryApi";
import { invalidateSecondaryProgress, secondaryKeys, stampExamReceived, useExamCatalog, useExamQuiz } from "@/lib/secondaryQueries";
import { EXAM_PHRASES, fmtMarks, scoreTone } from "./exam-prep";

const POLL_MS = 2000;            // looking at a question still being written
const POLL_IDLE_MS = 8000;       // answering a ready one: later questions can wait a few seconds
const SELF_MARK_DEBOUNCE_MS = 600;
const OBJ_COUNTS = [10, 20, 30, 40, 50];

/**
 * /secondary/exam-prep/quiz/:quizId — one JAMB / WAEC set, start to review.
 *
 * The set arrives with most questions still being written; the runner polls
 * every 2s until every slot is ready (or failed: those are skipped and don't
 * count). The timer counts time ON SCREEN (the server starts a question's
 * clock when /view is called), so a question still being prepared never
 * costs the student time.
 *
 * Phone first: figure full width on top (tap to zoom), the question, large
 * option cards, and a bottom bar pinned to the screen with the timer,
 * progress dots and the main button. From lg up, a question with a figure
 * goes two columns with the figure sticky on the left.
 */
export default function ExamPrepQuizPage() {
    const { quizId } = useParams<{ quizId: string }>();
    return <SecondaryShell>{({ accessToken }) => <ExamQuizLoader quizId={quizId} accessToken={accessToken} />}</SecondaryShell>;
}

function ExamQuizLoader({ quizId, accessToken }: { quizId: string; accessToken: string }) {
    const { data, error, refetch } = useExamQuiz(quizId, accessToken);
    if (error && !data) return <AccessErrorState error={error} onRetry={() => refetch()} />;
    if (!data) return <PageLoader />;
    return <ExamRunner key={data.id} initial={data} accessToken={accessToken} />;
}

// ── helpers ────────────────────────────────────────────────────────────────

const isOpen = (i: ExamItem) => i.state === "pending" || i.state === "generating";

/** Done = nothing left to do on it before finishing. A timed theory question
 *  has no server-side "done" until the end, so the runner tracks visits. */
function isDone(i: ExamItem, timed: boolean, visited: Set<number>): boolean {
    if (i.state !== "ready" || !i.question) return false;
    if (i.format === "mcq") return !!i.answer_state?.given;
    return timed ? visited.has(i.position) : !!i.answer_state?.revealed;
}

/** A poll must never undo what this device just did (an answer whose POST is
 *  still in flight, a reveal, unsaved ticks): only this client changes
 *  answer state, so the local copy wins wherever it has one. */
function merge(local: ExamQuiz, server: ExamQuiz): ExamQuiz {
    const byPos = new Map(local.items.map((i) => [i.position, i]));
    return {
        ...stampExamReceived(server),
        items: server.items.map((si) => {
            const li = byPos.get(si.position);
            return li?.answer_state ? { ...si, answer_state: { ...si.answer_state, ...li.answer_state } } : si;
        }),
    };
}

const fmtClock = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, s) % 60).padStart(2, "0")}`;

function SolutionSteps({ steps }: { steps: string[] }) {
    if (!steps.length) return null;
    return (
        <ol className="space-y-2 list-decimal pl-5 text-sm">
            {steps.map((s, i) => (
                <li key={i} className="pl-1">
                    <MarkdownLatex content={s} className="text-inherit [&_p]:mb-0" />
                </li>
            ))}
        </ol>
    );
}

// ── runner ─────────────────────────────────────────────────────────────────

function ExamRunner({ initial, accessToken }: { initial: ExamQuiz; accessToken: string }) {
    const [, navigate] = useLocation();
    const queryClient = useQueryClient();
    const catalog = useExamCatalog(accessToken);
    const [quiz, setQuiz] = useState<ExamQuiz>(initial);
    const [visited, setVisited] = useState<Set<number>>(() => new Set());
    const [chosen, setChosen] = useState<Record<number, string>>({});
    const [busy, setBusy] = useState<"answer" | "reveal" | "finish" | "again" | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [burst, setBurst] = useState<string | null>(null);
    const [zoom, setZoom] = useState<ExamFigure | null>(null);
    const [confirmFinish, setConfirmFinish] = useState(false);
    // "Explain": the tutor sheet's question (by slot). Kept after closing so
    // the sheet's close animation still has its content.
    const [tutorPos, setTutorPos] = useState<number | null>(null);
    const [tutorOpen, setTutorOpen] = useState(false);
    const openTutor = (pos: number) => {
        setTutorPos(pos);
        setTutorOpen(true);
    };

    const finished = quiz.status === "finished";
    const visible = useMemo(() => quiz.items.filter((i) => i.state !== "failed"), [quiz.items]);
    const failedCount = quiz.items.length - visible.length;
    const filling = !finished && quiz.items.some(isOpen);
    const subjectName = catalog.data?.subjects.find((s) => s.subject === quiz.subject)?.display_name
        ?? quiz.subject.charAt(0).toUpperCase() + quiz.subject.slice(1);
    const isTheory = quiz.paper === "PAPER2";

    const [position, setPosition] = useState<number>(() => {
        const first = initial.items.find((i) => i.state !== "failed" && !isDone(i, initial.timed, new Set()));
        return first?.position ?? initial.items.find((i) => i.state !== "failed")?.position ?? 1;
    });
    const item = visible.find((i) => i.position === position) ?? null;
    const index = item ? visible.indexOf(item) : -1;

    useEffect(() => {
        document.title = "Exam Prep | TECHCESS";
    }, []);

    // The cache mirrors the screen, so leaving and coming back shows the
    // answers already given.
    useEffect(() => {
        queryClient.setQueryData(secondaryKeys.examQuiz(quiz.id), quiz);
    }, [quiz, queryClient]);

    // ── polling while slots fill ──
    // Questions now stream in over the whole set (2026-12-05), so polling
    // lasts as long as the student works: fast only while they're looking at
    // a question still being written, slow otherwise (100 students on 2s
    // polls for 30 minutes was ~50 full set reads a second).
    // Moving onto an unready question restarts the timer at the fast rate.
    const waiting = !item || item.state !== "ready";
    useEffect(() => {
        if (!filling) return;
        let stop = false;
        let t: ReturnType<typeof setTimeout>;
        const every = waiting ? POLL_MS : POLL_IDLE_MS;
        const tick = async () => {
            try {
                const next = await fetchExamQuiz(quiz.id, accessToken);
                if (!stop) setQuiz((prev) => merge(prev, next));
            } catch {
                // a missed poll is retried on the next tick
            }
            if (!stop) t = setTimeout(tick, every);
        };
        t = setTimeout(tick, every);
        return () => {
            stop = true;
            clearTimeout(t);
        };
    }, [filling, waiting, quiz.id, accessToken]);

    // Every question (and the results) starts at the top: the layout's scroll
    // area is shared, so without this the next question opens wherever the
    // last one's feedback left it, figure scrolled out of sight.
    useEffect(() => {
        let el = document.querySelector("main")?.parentElement ?? null;
        while (el && !/(auto|scroll)/.test(getComputedStyle(el).overflowY)) el = el.parentElement;
        el?.scrollTo({ top: 0 });
    }, [position, finished]);

    // A slot that failed while on screen: move on to the next one.
    useEffect(() => {
        if (finished || item || visible.length === 0) return;
        const next = visible.find((i) => i.position > position) ?? visible[0];
        setPosition(next.position);
    }, [finished, item, visible, position]);

    // ── time on screen ──
    const done = (i: ExamItem) => isDone(i, quiz.timed, visited);
    const onScreen = !finished && !!item && item.state === "ready" && !done(item);
    const viewed = useRef<Set<number>>(new Set());
    useEffect(() => {
        if (!onScreen || !item || viewed.current.has(item.position)) return;
        viewed.current.add(item.position);
        viewExamQuestion(quiz.id, item.position, accessToken).catch(() => viewed.current.delete(item.position));
    }, [onScreen, item, quiz.id, accessToken]);

    const [base, setBase] = useState(initial.seconds_used);
    const [extra, setExtra] = useState(0);
    useEffect(() => {
        setBase(quiz.seconds_used);
        setExtra(0);
    }, [quiz.seconds_used, quiz.received_at]);
    useEffect(() => {
        if (!quiz.timed || !onScreen) return;
        const t = setInterval(() => setExtra((e) => e + 1), 1000);
        return () => clearInterval(t);
    }, [quiz.timed, onScreen]);
    const secondsLeft = quiz.timed && quiz.time_limit_seconds ? Math.max(0, Math.round(quiz.time_limit_seconds - base - extra)) : null;

    const applyFinished = useCallback(
        (next: ExamQuiz) => {
            setQuiz(stampExamReceived(next));
            void invalidateSecondaryProgress(queryClient);
        },
        [queryClient],
    );

    const finish = useCallback(async () => {
        setBusy("finish");
        setError(null);
        try {
            applyFinished(await finishExamQuiz(quiz.id, accessToken));
        } catch (err) {
            setError(err instanceof Error ? err.message : "Couldn't mark your set");
        } finally {
            setBusy(null);
            setConfirmFinish(false);
        }
    }, [quiz.id, accessToken, applyFinished]);

    const autoFinished = useRef(false);
    useEffect(() => {
        if (secondsLeft === 0 && !finished && !autoFinished.current) {
            autoFinished.current = true;
            void finish();
        }
    }, [secondsLeft, finished, finish]);

    const setAnswerState = (pos: number, patch: ExamAnswerState) =>
        setQuiz((prev) => ({
            ...prev,
            items: prev.items.map((i) => (i.position === pos ? { ...i, answer_state: { ...i.answer_state, ...patch } } : i)),
        }));

    // Prefer a question that's ready over one still being written, so "Next"
    // doesn't park the student on a loader while a later question waits.
    const nextReadyAfter = (pos: number, visitedNow = visited) => {
        const open = (i: ExamItem) => i.state === "ready" && !isDone(i, quiz.timed, visitedNow);
        return visible.find((i) => i.position > pos && open(i)) ?? visible.find((i) => i.position !== pos && open(i)) ?? null;
    };
    const nextOpenAfter = (pos: number, visitedNow = visited) =>
        nextReadyAfter(pos, visitedNow)
        ?? visible.find((i) => i.position > pos && !isDone(i, quiz.timed, visitedNow))
        ?? visible.find((i) => i.position !== pos && !isDone(i, quiz.timed, visitedNow))
        ?? null;

    const handleApiError = (err: unknown, fallback: string) => {
        const e = err instanceof SecondaryApiError ? err : null;
        if (e?.reason === "time_up") return void finish();
        if (e?.reason === "quiz_finished" || e?.reason === "not_ready") {
            void fetchExamQuiz(quiz.id, accessToken).then((n) => setQuiz((prev) => merge(prev, n))).catch(() => {});
            return;
        }
        setError(err instanceof Error ? err.message : fallback);
    };

    // ── MCQ ──
    const submitAnswer = async () => {
        if (!item) return;
        const letter = chosen[item.position];
        if (!letter) return;
        setBusy("answer");
        setError(null);
        try {
            const res = await answerExamQuestion(quiz.id, item.position, letter, accessToken);
            if (quiz.timed) {
                setAnswerState(item.position, { given: letter });
                const next = nextOpenAfter(item.position);
                if (next) setPosition(next.position);
            } else {
                setAnswerState(item.position, {
                    given: res.given ?? letter,
                    correct: res.correct,
                    answer: res.answer,
                    final_answer: res.final_answer,
                    solution_steps: res.solution_steps,
                    why_wrong: res.why_wrong,
                });
                if (res.correct) setBurst(`${quiz.id}-${item.position}`);
            }
        } catch (err) {
            handleApiError(err, "Couldn't save your answer");
        } finally {
            setBusy(null);
        }
    };

    // ── theory ──
    const reveal = async () => {
        if (!item) return;
        setBusy("reveal");
        setError(null);
        try {
            const res = await revealExamSolution(quiz.id, item.position, accessToken);
            setAnswerState(item.position, { revealed: true, parts: res.parts, total_marks: res.total_marks, self_marks: res.self_marks });
        } catch (err) {
            handleApiError(err, "Couldn't load the solution");
        } finally {
            setBusy(null);
        }
    };

    const saveTimers = useRef<Record<number, ReturnType<typeof setTimeout>>>({});
    const tick = (pos: number, ticks: ExamTicks) => {
        setAnswerState(pos, { self_marks: ticks });
        clearTimeout(saveTimers.current[pos]);
        saveTimers.current[pos] = setTimeout(async () => {
            try {
                const res = await selfMarkExamQuestion(quiz.id, pos, ticks, accessToken);
                setAnswerState(pos, { marks_scored: res.marks_scored });
            } catch (err) {
                setError(err instanceof Error ? err.message : "Couldn't save your marks");
            }
        }, SELF_MARK_DEBOUNCE_MS);
    };
    useEffect(() => () => Object.values(saveTimers.current).forEach(clearTimeout), []);

    const goNext = () => {
        if (!item) return;
        let v = visited;
        if (quiz.timed && item.format !== "mcq" && item.state === "ready") {
            v = new Set(visited).add(item.position);
            setVisited(v);
        }
        const next = nextOpenAfter(item.position, v) ?? visible[index + 1] ?? null;
        if (next) setPosition(next.position);
    };

    const again = async () => {
        setBusy("again");
        setError(null);
        try {
            const count = isTheory ? quiz.question_count : OBJ_COUNTS.find((n) => n >= quiz.question_count) ?? 50;
            const next = await createExamQuiz(
                {
                    subject: quiz.subject,
                    board: quiz.board,
                    paper: quiz.paper,
                    ...(isTheory ? { theory_format: quiz.format as ExamTheoryFormat } : {}),
                    topic_ids: quiz.exam_mix ? [] : quiz.topic_ids,
                    exam_mix: quiz.exam_mix,
                    question_count: count,
                    difficulty: quiz.difficulty,
                    timed: quiz.timed,
                    ...(quiz.timed && quiz.time_limit_seconds
                        ? { time_limit_minutes: Math.max(5, Math.round(quiz.time_limit_seconds / 60)) }
                        : {}),
                },
                accessToken,
            );
            queryClient.setQueryData(secondaryKeys.examQuiz(next.id), stampExamReceived(next));
            navigate(`/secondary/exam-prep/quiz/${next.id}`);
        } catch (err) {
            const e = err instanceof SecondaryApiError ? err : null;
            setError(
                e?.status === 402
                    ? "You've used your free questions in this subject. Subscribe for unlimited sets."
                    : err instanceof Error
                      ? err.message
                      : "Couldn't start your set",
            );
            setBusy(null);
        }
    };

    const back = () => navigate("/secondary/exam-prep");
    const header = <Header quiz={quiz} subjectName={subjectName} onBack={back} />;

    const tutorItem = tutorPos !== null ? quiz.items.find((i) => i.position === tutorPos) : undefined;
    const tutorSheet = tutorItem?.question ? (
        <MiniTutorSheet
            threadKey={`${quiz.id}:${tutorItem.position}`}
            title="Explain with your tutor"
            questionText={tutorItem.question.stem}
            load={() => fetchExamChat(quiz.id, tutorItem.position, accessToken)}
            stream={(message, handlers) => streamExamExplain(quiz.id, tutorItem.position, message, accessToken, handlers)}
            open={tutorOpen}
            onOpenChange={setTutorOpen}
        />
    ) : null;

    if (busy === "again") {
        return (
            <main className="max-w-2xl mx-auto px-4 py-8 md:p-10 space-y-6">
                {header}
                <DiagnosticPreparing phrases={EXAM_PHRASES} />
            </main>
        );
    }

    if (finished) {
        return (
            <>
                <Results
                    quiz={quiz}
                    header={header}
                    visible={visible}
                    failedCount={failedCount}
                    onAgain={again}
                    onBack={back}
                    onZoom={setZoom}
                    onTick={tick}
                    onExplain={openTutor}
                    error={error}
                />
                <ZoomDialog figure={zoom} onClose={() => setZoom(null)} />
                {tutorSheet}
            </>
        );
    }

    if (visible.length === 0) {
        return (
            <main className="max-w-2xl mx-auto px-4 py-8 md:p-10 space-y-6">
                {header}
                <div className="glass-panel rounded-3xl p-6 md:p-8 space-y-4" role="status">
                    <p className="font-semibold">We couldn't prepare questions for this set.</p>
                    <p className="text-sm text-muted-foreground">
                        {quiz.free
                            ? "Free questions come from our question bank, which is still filling up for these topics. Try Exam mix or another subject."
                            : quiz.items.some((i) => i.fail_reason === "daily_limit")
                              ? "You've reached today's limit for brand-new questions. It resets at midnight. Exam mix or other topics may still have questions you haven't seen."
                              : "That's on us. Try again in a moment, or pick other topics."}
                    </p>
                    <button onClick={back} className="min-h-[48px] px-6 rounded-full bg-primary text-primary-foreground font-medium">
                        Back to Exam Prep
                    </button>
                </div>
            </main>
        );
    }

    const q = item?.question ?? null;
    const st = item?.answer_state ?? null;
    const doneCount = visible.filter(done).length;
    const allDone = !filling && doneCount === visible.length;
    const fig = q?.figure ?? null;
    const lowTime = secondsLeft !== null && secondsLeft <= 60;

    // ── the main button ──
    let primary: { label: ReactNode; onClick: () => void; disabled?: boolean } = { label: "Next", onClick: goNext };
    if (!item || item.state !== "ready" || !q) {
        // Only worth offering when there's a ready question to skip to.
        primary = { label: <>Skip for now <ArrowRight className="w-4 h-4" /></>, onClick: goNext, disabled: !item || !nextReadyAfter(item.position) };
    } else if (item.format === "mcq" && !st?.given) {
        primary = {
            label: <>{busy === "answer" && <Loader2 className="w-4 h-4 animate-spin" />}{quiz.timed ? "Save & next" : "Check"}</>,
            onClick: submitAnswer,
            disabled: !chosen[item.position] || busy !== null,
        };
    } else if (item.format !== "mcq" && !quiz.timed && !st?.revealed) {
        primary = {
            label: <>{busy === "reveal" && <Loader2 className="w-4 h-4 animate-spin" />}Show solution</>,
            onClick: reveal,
            disabled: busy !== null,
        };
    } else if (allDone || (visible.length === 1 && done(item)) || (quiz.timed && item.format !== "mcq" && !nextOpenAfter(item.position, new Set(visited).add(item.position)) && !filling)) {
        primary = {
            label: <>{busy === "finish" && <Loader2 className="w-4 h-4 animate-spin" />}See results <ArrowRight className="w-4 h-4" /></>,
            onClick: () => {
                if (quiz.timed && item.format !== "mcq") setVisited((v) => new Set(v).add(item.position));
                void finish();
            },
            disabled: busy !== null,
        };
    } else {
        primary = { label: <>Next <ArrowRight className="w-4 h-4" /></>, onClick: goNext, disabled: busy !== null };
    }

    return (
        // Full height (less the ~61px phone top bar) + mt-auto on the bar, so the
        // bar sits at the screen's bottom even when the content is short.
        <main className={`${fig ? "max-w-6xl" : "max-w-2xl"} mx-auto px-4 pt-6 md:px-10 md:pt-10 flex flex-col gap-5 min-h-[calc(100dvh-4rem)] md:min-h-[100dvh]`}>
            <div className="flex items-start justify-between gap-3">
                {header}
                <button
                    onClick={() => (allDone || confirmFinish ? finish() : setConfirmFinish(true))}
                    disabled={busy !== null || doneCount === 0}
                    className={`shrink-0 min-h-[44px] px-4 rounded-full text-sm font-medium disabled:opacity-40 ${
                        confirmFinish ? "text-amber-700 dark:text-amber-400 glass-chip" : "text-muted-foreground hover:text-foreground"
                    }`}
                >
                    {busy === "finish" ? <Loader2 className="w-4 h-4 animate-spin" /> : confirmFinish ? `Finish with ${visible.length - doneCount} left?` : "Finish"}
                </button>
            </div>

            {item && item.state === "ready" && q ? (
                <div className={fig ? "lg:grid lg:grid-cols-2 lg:gap-8 lg:items-start space-y-5 lg:space-y-0" : ""}>
                    {fig && (
                        <div className="lg:sticky lg:top-6">
                            <FigureView figure={fig} onZoom={() => setZoom(fig)} />
                        </div>
                    )}
                    <div className="glass-panel rounded-3xl p-5 md:p-8 space-y-5 relative overflow-hidden min-w-0">
                        <CorrectAnswerBurst triggerKey={st?.correct && burst === `${quiz.id}-${item.position}` ? burst : null} />
                        <p className="text-xs uppercase tracking-widest text-muted-foreground font-medium">
                            Question {index + 1} of {visible.length}
                            {q.format !== "mcq" && q.total_marks ? ` · ${fmtMarks(q.total_marks)} marks` : ""}
                        </p>
                        <p className="text-xs text-muted-foreground -mt-3 truncate">
                            {item.topic_name} · {PRACTICE_DIFFICULTY_LABEL[item.difficulty]}
                        </p>
                        <div className="text-[17px] leading-relaxed min-w-0">
                            <MarkdownLatex content={q.stem} />
                        </div>

                        {q.format === "mcq" ? (
                            <>
                                <OptionChoices
                                    name={`exam-${quiz.id}-${item.position}`}
                                    options={(q.options ?? []).map((o) => ({ letter: o.letter.toUpperCase(), text: o.text }))}
                                    selectedLetter={(st?.given ?? chosen[item.position] ?? null)?.toUpperCase() ?? null}
                                    correctLetter={!quiz.timed && st?.answer ? st.answer.toUpperCase() : null}
                                    onSelect={(o) => setChosen((prev) => ({ ...prev, [item.position]: o.letter.toLowerCase() }))}
                                    disabled={!!st?.given || busy !== null}
                                />
                                {!quiz.timed && st?.answer && (
                                    <>
                                        <McqFeedback state={st} />
                                        <ExplainButton onClick={() => openTutor(item.position)} />
                                    </>
                                )}
                                {quiz.timed && st?.given && (
                                    <p className="text-sm text-muted-foreground" role="status">
                                        Answer saved. You'll see how you did at the end.
                                    </p>
                                )}
                            </>
                        ) : (
                            <>
                                <TheoryParts parts={q.parts ?? []} />
                                {quiz.timed ? (
                                    <p className="text-sm text-muted-foreground rounded-2xl border border-border p-4">
                                        Work this on paper. Solutions and marking open when you finish.
                                    </p>
                                ) : st?.revealed && st.parts ? (
                                    <>
                                        <TheoryMarking state={st} onTick={(t) => tick(item.position, t)} />
                                        <ExplainButton onClick={() => openTutor(item.position)} />
                                    </>
                                ) : (
                                    <p className="text-sm text-muted-foreground rounded-2xl border border-border p-4">
                                        Work it on paper first, then show the solution and tick the marks you earned.
                                    </p>
                                )}
                            </>
                        )}
                    </div>
                </div>
            ) : (
                <Preparing />
            )}

            {error && (
                <p className="text-sm text-red-700 dark:text-red-400" role="alert">
                    {error}
                </p>
            )}

            {/* Pinned to the bottom of the screen on every size: the thumb's
                reach on a phone, and never scrolled away under a tall figure. */}
            <div className="sticky bottom-0 z-20 mt-auto -mx-4 md:-mx-10 px-4 md:px-10 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-background/85 backdrop-blur-md border-t border-border space-y-3">
                <Dots items={visible} current={position} timed={quiz.timed} isDone={done} onSelect={setPosition} />
                <div className="flex items-center gap-3">
                    {secondsLeft !== null ? (
                        <span
                            className={`shrink-0 inline-flex items-center gap-1.5 text-sm font-mono font-semibold tabular-nums px-3 min-h-[40px] rounded-full glass-chip ${
                                lowTime ? "text-red-700 dark:text-red-400" : ""
                            }`}
                            role="timer"
                            aria-label={`${Math.floor(secondsLeft / 60)} minutes ${secondsLeft % 60} seconds left`}
                        >
                            <Clock className="w-4 h-4" aria-hidden />
                            {fmtClock(secondsLeft)}
                        </span>
                    ) : (
                        <span className="text-xs text-muted-foreground min-w-0">
                            {doneCount}/{visible.length} done
                            {filling ? ` · ${quiz.items.filter(isOpen).length} preparing` : ""}
                        </span>
                    )}
                    <div className="flex-1" />
                    <button
                        onClick={primary.onClick}
                        disabled={primary.disabled}
                        className="shrink-0 whitespace-nowrap min-h-[48px] px-5 sm:px-6 rounded-full bg-primary text-primary-foreground font-medium inline-flex items-center gap-2 disabled:opacity-50"
                    >
                        {primary.label}
                    </button>
                </div>
            </div>

            <ZoomDialog figure={zoom} onClose={() => setZoom(null)} />
            {tutorSheet}
        </main>
    );
}

/** Opens the tutor on one question. Only offered once the question may be
 *  discussed: answered / solution shown, and in a timed set only after it ends. */
function ExplainButton({ onClick }: { onClick: () => void }) {
    return (
        <button
            type="button"
            onClick={onClick}
            className="min-h-[44px] px-4 rounded-full glass-chip text-sm font-medium inline-flex items-center gap-2"
        >
            <MessageSquare className="w-4 h-4" aria-hidden /> Explain with tutor
        </button>
    );
}

// ── pieces ─────────────────────────────────────────────────────────────────

function Header({ quiz, subjectName, onBack }: { quiz: ExamQuiz; subjectName: string; onBack: () => void }) {
    return (
        <div className="space-y-2 min-w-0">
            <button onClick={onBack} className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground min-h-[44px] -ml-1">
                <ChevronLeft className="w-4 h-4" /> Exam Prep
            </button>
            <div className="min-w-0">
                <p className="text-xs font-mono text-muted-foreground uppercase tracking-wider">
                    {quiz.board} · {EXAM_PAPER_LABEL[quiz.paper]} · {quiz.timed ? "Timed" : "Untimed"}
                </p>
                <h1 className="text-2xl md:text-3xl font-semibold tracking-tight mt-1 truncate">{subjectName}</h1>
            </div>
        </div>
    );
}

/** Looping lines (DiagnosticPreparing loops): a slot can take a while, and a
 *  list that walks once and freezes reads as a hang. */
const QUESTION_PHRASES = [
    "Writing your next question…",
    "Working out the answer…",
    "Building the wrong options — the tempting ones…",
    "Checking there's exactly one right answer…",
    "Drawing any diagrams…",
    "Nearly there…",
];

function Preparing() {
    return (
        <div className="space-y-3">
            <DiagnosticPreparing phrases={QUESTION_PHRASES} />
            <p className="text-sm text-muted-foreground px-1">
                Each question is written and checked just for you. Your clock isn't running while you wait.
            </p>
        </div>
    );
}

function FigureView({ figure, onZoom, compact = false }: { figure: ExamFigure; onZoom: () => void; compact?: boolean }) {
    return (
        <button
            type="button"
            onClick={onZoom}
            className={`group relative block w-full overflow-hidden rounded-2xl bg-black ring-1 ring-border ${compact ? "max-w-sm" : ""}`}
            aria-label="Zoom the figure"
        >
            <img
                src={figure.url}
                alt={figure.alt}
                width={figure.width ?? undefined}
                height={figure.height ?? undefined}
                className={`w-full h-auto object-contain ${compact ? "max-h-64" : "max-h-[60vh] lg:max-h-[80vh]"}`}
            />
            <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-full bg-black/60 text-white text-xs px-2.5 py-1">
                <Maximize2 className="w-3.5 h-3.5" aria-hidden /> Zoom
            </span>
        </button>
    );
}

/** Fit to screen; tap the picture for full size (scroll to pan). */
function ZoomDialog({ figure, onClose }: { figure: ExamFigure | null; onClose: () => void }) {
    const [full, setFull] = useState(false);
    useEffect(() => setFull(false), [figure]);
    return (
        <Dialog open={!!figure} onOpenChange={(o) => !o && onClose()}>
            <DialogContent className="max-w-[min(96vw,1100px)] w-[96vw] p-3 bg-black border-border">
                <DialogTitle className="sr-only">Figure</DialogTitle>
                {figure && (
                    <div className="overflow-auto max-h-[85vh] rounded-xl">
                        <img
                            src={figure.url}
                            alt={figure.alt}
                            onClick={() => setFull((f) => !f)}
                            style={full ? { width: figure.width ?? 1080, maxWidth: "none" } : undefined}
                            className={full ? "cursor-zoom-out" : "w-full h-auto cursor-zoom-in"}
                        />
                    </div>
                )}
                <p className="text-xs text-white/70 text-center">{full ? "Tap to fit the screen" : "Tap the figure for full size"}</p>
            </DialogContent>
        </Dialog>
    );
}

/** Progress dots: one per question, scrolling sideways on long sets. */
function Dots({
    items,
    current,
    timed,
    isDone,
    onSelect,
}: {
    items: ExamItem[];
    current: number;
    timed: boolean;
    isDone: (i: ExamItem) => boolean;
    onSelect: (position: number) => void;
}) {
    const refs = useRef<Record<number, HTMLButtonElement | null>>({});
    useEffect(() => {
        refs.current[current]?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
    }, [current]);
    return (
        <div className="flex gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden -mx-1 px-1 py-0.5" role="tablist" aria-label="Questions">
            {items.map((it, n) => {
                const s = it.answer_state;
                let tone = "border-border text-muted-foreground";
                let label = "not answered";
                if (it.state !== "ready") {
                    tone = "border-dashed border-border text-muted-foreground/60 animate-pulse";
                    label = "being prepared";
                } else if (!timed && it.format === "mcq" && s?.given && s.correct !== undefined) {
                    tone = s.correct
                        ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                        : "border-red-500/50 bg-red-500/10 text-red-700 dark:text-red-400";
                    label = s.correct ? "correct" : "wrong";
                } else if (isDone(it)) {
                    tone = "border-primary/50 bg-primary/15 text-foreground";
                    label = "done";
                }
                return (
                    <button
                        key={it.position}
                        ref={(el) => (refs.current[it.position] = el)}
                        role="tab"
                        aria-selected={it.position === current}
                        aria-label={`Question ${n + 1}: ${label}`}
                        onClick={() => onSelect(it.position)}
                        className={`shrink-0 min-w-[36px] h-9 px-2 rounded-full border text-xs font-semibold tabular-nums ${tone} ${
                            it.position === current ? "ring-2 ring-primary" : ""
                        }`}
                    >
                        {n + 1}
                    </button>
                );
            })}
        </div>
    );
}

function McqFeedback({ state }: { state: ExamAnswerState }) {
    const wrongWhy = !state.correct && state.given ? state.why_wrong?.[state.given] : null;
    return (
        <div
            role="status"
            aria-live="polite"
            className={`rounded-2xl p-4 flex gap-3 ${state.correct ? "bg-emerald-500/10 border border-emerald-500/30" : "bg-red-500/10 border border-red-500/30"}`}
        >
            {state.correct ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
            ) : (
                <XCircle className="w-5 h-5 text-red-700 dark:text-red-400 shrink-0 mt-0.5" />
            )}
            <div className="space-y-3 min-w-0 flex-1">
                {/* A div, not a p: MarkdownLatex renders its own <div>/<p>. */}
                <div className="font-semibold">
                    {state.correct ? "Correct" : `Not quite. The answer is (${state.answer?.toUpperCase()})`}
                    {state.final_answer ? (
                        <span className="font-normal text-muted-foreground">
                            {" · "}
                            <MarkdownLatex content={state.final_answer} className="inline text-inherit [&_p]:inline [&_p]:mb-0" />
                        </span>
                    ) : null}
                </div>
                {wrongWhy && (
                    <div className="text-sm">
                        <span className="font-medium">Why ({state.given?.toUpperCase()}) is tempting: </span>
                        <MarkdownLatex content={wrongWhy} className="inline text-inherit [&_p]:inline [&_p]:mb-0" />
                    </div>
                )}
                <SolutionSteps steps={state.solution_steps ?? []} />
            </div>
        </div>
    );
}

function TheoryParts({ parts }: { parts: { label: string; prompt: string; marks: number }[] }) {
    return (
        <ol className="space-y-3">
            {parts.map((p) => (
                <li key={p.label} className="flex gap-3">
                    <span className="font-semibold shrink-0">({p.label})</span>
                    <div className="flex-1 min-w-0">
                        <MarkdownLatex content={p.prompt} className="[&_p]:mb-0" />
                    </div>
                    <span className="text-xs text-muted-foreground shrink-0 mt-1 tabular-nums">[{fmtMarks(p.marks)}]</span>
                </li>
            ))}
        </ol>
    );
}

/** The solution and marking scheme, part by part, with a tick box per
 *  scheme point: the score is the ticked marks (capped per part server-side). */
function TheoryMarking({ state, onTick }: { state: ExamAnswerState; onTick: (ticks: ExamTicks) => void }) {
    const ticks = state.self_marks ?? {};
    const toggle = (label: string, idx: number) => {
        const cur = ticks[label] ?? [];
        const next = cur.includes(idx) ? cur.filter((i) => i !== idx) : [...cur, idx].sort((a, b) => a - b);
        onTick({ ...ticks, [label]: next });
    };
    const local = (state.parts ?? []).reduce((sum, p) => sum + partScore(p, ticks[p.label] ?? []), 0);
    return (
        <div className="space-y-5 border-t border-border pt-5">
            {(state.parts ?? []).map((p) => (
                <div key={p.label} className="space-y-3">
                    <p className="text-sm font-semibold">
                        ({p.label}) Solution <span className="font-normal text-muted-foreground">· {fmtMarks(p.marks)} marks</span>
                    </p>
                    <SolutionSteps steps={p.solution_steps} />
                    {p.expected_answer && (
                        <div className="text-sm">
                            <span className="font-medium">Answer: </span>
                            <MarkdownLatex content={p.expected_answer} className="inline text-inherit [&_p]:inline [&_p]:mb-0" />
                        </div>
                    )}
                    <div className="rounded-2xl border border-border p-3 space-y-1">
                        <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider px-1">
                            Marking scheme{p.any_n ? ` · any ${p.any_n}` : ""}
                        </p>
                        {p.scheme.map((s, i) => {
                            const id = `scheme-${p.label}-${i}`;
                            return (
                                <div key={i} className="flex items-start gap-3 min-h-[44px] py-1.5 px-1">
                                    <Checkbox
                                        id={id}
                                        checked={(ticks[p.label] ?? []).includes(i)}
                                        onCheckedChange={() => toggle(p.label, i)}
                                        className="h-5 w-5 mt-0.5"
                                    />
                                    <label htmlFor={id} className="flex-1 min-w-0 text-sm cursor-pointer">
                                        <MarkdownLatex content={s.point} className="inline text-inherit [&_p]:inline [&_p]:mb-0" />
                                    </label>
                                    <span className="text-xs text-muted-foreground shrink-0 tabular-nums">
                                        {fmtMarks(s.marks)}
                                        {s.kind ? ` ${s.kind[0].toUpperCase()}` : ""}
                                    </span>
                                </div>
                            );
                        })}
                    </div>
                </div>
            ))}
            <p className="text-sm font-semibold" aria-live="polite">
                Your marks: {fmtMarks(local)} / {fmtMarks(state.total_marks ?? 0)}
            </p>
        </div>
    );
}

/** Same rule as the server's self_mark_score, so the total updates as you tick. */
function partScore(p: ExamPartReveal, picked: number[]): number {
    let score = 0;
    let listItems = 0;
    for (const i of picked) {
        const s = p.scheme[i];
        if (!s) continue;
        if (s.kind === "list_item" && p.any_n) {
            if (listItems >= p.any_n) continue;
            listItems += 1;
        }
        score += s.marks;
    }
    return Math.min(score, p.marks);
}

// ── results ────────────────────────────────────────────────────────────────

function Results({
    quiz,
    header,
    visible,
    failedCount,
    onAgain,
    onBack,
    onZoom,
    onTick,
    onExplain,
    error,
}: {
    quiz: ExamQuiz;
    header: ReactNode;
    visible: ExamItem[];
    failedCount: number;
    onAgain: () => void;
    onBack: () => void;
    onZoom: (f: ExamFigure) => void;
    onTick: (position: number, ticks: ExamTicks) => void;
    onExplain: (position: number) => void;
    error: string | null;
}) {
    const result = quiz.result;
    const isTheory = quiz.paper === "PAPER2";
    const [onlyWrong, setOnlyWrong] = useState(false);
    const shown = visible.filter((i) => i.question);

    // Theory marks are summed here from the ticks, so ticking after finishing
    // updates the total straight away.
    const theoryScored = shown.reduce(
        (sum, i) => sum + (i.answer_state?.parts ?? []).reduce((s, p) => s + partScore(p, i.answer_state?.self_marks?.[p.label] ?? []), 0),
        0,
    );
    const theoryAvailable = shown.reduce((sum, i) => sum + (i.question?.total_marks ?? 0), 0);
    const marked = shown.filter((i) => Object.values(i.answer_state?.self_marks ?? {}).some((t) => t.length > 0)).length;

    const correct = result?.correct_count ?? shown.filter((i) => i.answer_state?.correct).length;
    const total = result?.question_count ?? shown.length;
    const pct = isTheory ? (theoryAvailable ? Math.round((theoryScored / theoryAvailable) * 100) : 0) : total ? Math.round((correct / total) * 100) : 0;
    const list = onlyWrong ? shown.filter((i) => !i.answer_state?.correct) : shown;

    return (
        <main className="max-w-2xl mx-auto px-4 py-8 md:p-10 space-y-6">
            {header}

            <div className="glass-panel rounded-3xl p-6 md:p-8 space-y-5">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="text-4xl font-semibold tabular-nums">
                        {isTheory ? `${fmtMarks(theoryScored)}/${fmtMarks(theoryAvailable)}` : `${correct}/${total}`}
                    </span>
                    <span className={`text-lg font-medium ${scoreTone(pct)}`}>{pct}%</span>
                    {isTheory && <span className="text-sm text-muted-foreground">marks</span>}
                </div>
                <p className="text-sm text-muted-foreground">
                    {isTheory
                        ? marked < shown.length
                            ? `Tick the scheme points you earned on each question below. ${marked} of ${shown.length} marked so far.`
                            : "Every question marked."
                        : (result?.answered_count ?? total) < total
                          ? `${total - (result?.answered_count ?? total)} left unanswered. Those count as wrong.`
                          : "Every question answered."}
                    {result?.finished_late && <span className="text-amber-700 dark:text-amber-400"> Finished after the time ran out.</span>}
                    {failedCount > 0 && ` ${failedCount} question${failedCount === 1 ? "" : "s"} couldn't be prepared and didn't count.`}
                </p>

                {!isTheory && (result?.by_topic?.length ?? 0) > 1 && (
                    <div className="space-y-3 pt-2 border-t border-border">
                        <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">By topic · weakest first</p>
                        {result!.by_topic!.map((t) => (
                            <ProgressBar
                                key={t.topic_id}
                                value={t.total ? (t.correct / t.total) * 100 : 0}
                                complete={t.total > 0 && t.correct === t.total}
                                label={`${t.topic_name} · ${t.correct}/${t.total}`}
                            />
                        ))}
                    </div>
                )}

                <div className="flex flex-wrap gap-3 pt-2">
                    <button
                        onClick={onAgain}
                        className="w-full sm:w-auto min-h-[48px] px-6 rounded-full bg-primary text-primary-foreground font-medium inline-flex items-center justify-center gap-2"
                    >
                        <RotateCcw className="w-4 h-4" /> Same again
                    </button>
                    <button onClick={onBack} className="w-full sm:w-auto min-h-[48px] px-6 rounded-full glass-chip font-medium">
                        New set
                    </button>
                </div>
                {error && (
                    <p className="text-sm text-red-700 dark:text-red-400" role="alert">
                        {error}
                    </p>
                )}
            </div>

            <section className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                    <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wider">Review</h2>
                    {!isTheory && correct < total && (
                        <button onClick={() => setOnlyWrong((v) => !v)} className="min-h-[40px] px-4 rounded-full glass-chip text-sm font-medium" aria-pressed={onlyWrong}>
                            {onlyWrong ? "Show all" : "Only wrong ones"}
                        </button>
                    )}
                </div>
                {list.map((it) => {
                    const q = it.question!;
                    const s = it.answer_state;
                    const n = visible.indexOf(it) + 1;
                    return (
                        <div key={it.position} className="glass-panel rounded-2xl p-5 space-y-4">
                            <div className="flex items-start gap-2 min-w-0">
                                <span
                                    className={`text-xs font-semibold mt-1 shrink-0 ${
                                        isTheory ? "text-muted-foreground" : s?.correct ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"
                                    }`}
                                >
                                    {n}. {isTheory ? "" : s?.correct ? "✓" : s?.given ? "✗" : "—"}
                                </span>
                                <div className="flex-1 min-w-0 space-y-1">
                                    <p className="text-xs text-muted-foreground truncate">{it.topic_name}</p>
                                    <MarkdownLatex content={q.stem} className="text-sm [&_p]:mb-0" />
                                </div>
                            </div>
                            {q.figure && <FigureView figure={q.figure} onZoom={() => onZoom(q.figure!)} compact />}
                            {q.format === "mcq" ? (
                                <>
                                    <OptionChoices
                                        name={`review-${quiz.id}-${it.position}`}
                                        options={(q.options ?? []).map((o) => ({ letter: o.letter.toUpperCase(), text: o.text }))}
                                        selectedLetter={s?.given ? s.given.toUpperCase() : null}
                                        correctLetter={s?.answer ? s.answer.toUpperCase() : null}
                                        onSelect={() => {}}
                                        disabled
                                    />
                                    {s?.answer && <McqFeedback state={s} />}
                                </>
                            ) : (
                                <>
                                    <TheoryParts parts={q.parts ?? []} />
                                    {s?.parts ? (
                                        <TheoryMarking state={s} onTick={(t) => onTick(it.position, t)} />
                                    ) : (
                                        <p className="text-sm text-muted-foreground">The solution isn't available for this question.</p>
                                    )}
                                </>
                            )}
                            <ExplainButton onClick={() => onExplain(it.position)} />
                        </div>
                    );
                })}
            </section>
        </main>
    );
}
