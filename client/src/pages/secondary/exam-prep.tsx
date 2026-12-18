import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import SecondaryShell, { AccessErrorState, PageLoader } from "@/components/secondary/SecondaryShell";
import DiagnosticPreparing from "@/components/secondary/DiagnosticPreparing";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { ArrowRight, Clock, History, Minus, Plus, Shuffle } from "lucide-react";
import {
    createExamQuiz,
    EXAM_PAPER_LABEL,
    EXAM_THEORY_FORMAT_LABEL,
    PRACTICE_DIFFICULTY_LABEL,
    SecondaryApiError,
    type ExamBoard,
    type ExamCatalogSubject,
    type ExamCatalogTopic,
    type ExamHistoryItem,
    type ExamPaper,
    type ExamTheoryFormat,
    type PracticeDifficultyChoice,
} from "@/lib/secondaryApi";
import { secondaryKeys, stampExamReceived, useExamCatalog, useExamHistory } from "@/lib/secondaryQueries";
import { Chip, ChoiceRow, relativeDay, Step } from "./practice";
import SpotlightTour, { type TourStop } from "@/components/story/SpotlightTour";

/** First visit only: what this page is for, in Techcess's words. */
const EXAM_PREP_TOUR: TourStop[] = [
    {
        target: "exam-board",
        text: "This is your exam gym. Pick JAMB or WAEC. Every question is written fresh for you in the style of the real paper, so you can't just memorise answers.",
    },
    {
        target: "exam-subjects",
        text: "Then a subject and its topics. Exam mix weights the topics the way the real paper does.",
    },
    {
        target: "exam-start",
        text: "Try your first set untimed. You'll see each answer as you go, and you can ask me to explain any question using the answer you picked.",
    },
];

export const EXAM_PHRASES = [
    "Setting your paper…",
    "Writing fresh questions…",
    "Checking every answer twice…",
    "Drawing the diagrams…",
    "Almost ready…",
];

const BOARDS: ExamBoard[] = ["JAMB", "WAEC"];
const OBJ_COUNTS = [10, 20, 30, 40, 50];
const THEORY_MAX = 10;
const DIFFICULTIES: PracticeDifficultyChoice[] = ["mixed", "foundational", "standard", "extended"];
const THEORY_FORMATS: ExamTheoryFormat[] = ["theory_mixed", "theory_short", "theory_long"];
const TIME_STEP = 5;
// Matches the server's defaults when timed with no limit chosen.
const SECONDS_PER_MCQ = 60;
const SECONDS_PER_THEORY = { theory_short: 10 * 60, theory_long: 25 * 60 };

export const examSetTitle = (board: string, subjectName: string, paper: ExamPaper) =>
    `${board} ${subjectName} · ${EXAM_PAPER_LABEL[paper]}`;

/** Minutes the server would give this set by default (a minute per objective
 *  question; 10 / 25 minutes per short / long theory question). */
function defaultMinutes(paper: ExamPaper | null, count: number, fmt: ExamTheoryFormat, min: number, max: number): number {
    let seconds = count * SECONDS_PER_MCQ;
    if (paper === "PAPER2") {
        const short = fmt === "theory_short" ? count : fmt === "theory_long" ? 0 : Math.ceil(count / 2);
        seconds = short * SECONDS_PER_THEORY.theory_short + (count - short) * SECONDS_PER_THEORY.theory_long;
    }
    const m = Math.ceil(seconds / 60 / TIME_STEP) * TIME_STEP;
    return Math.min(max, Math.max(min, m));
}

/**
 * /secondary/exam-prep — set up a JAMB / WAEC practice set.
 *
 * Same stepped shape as Practice: board → subject → paper (WAEC only) →
 * topics (or "Exam mix", weighted like the real paper) → count, difficulty,
 * timer. Questions are new every time: written and checked when the set
 * starts, so the runner shows each one as soon as it's ready.
 */
export default function ExamPrepPage() {
    return <SecondaryShell>{({ accessToken }) => <ExamSetup accessToken={accessToken} />}</SecondaryShell>;
}

function ExamSetup({ accessToken }: { accessToken: string }) {
    const [, navigate] = useLocation();
    const queryClient = useQueryClient();
    const catalog = useExamCatalog(accessToken);
    const history = useExamHistory(accessToken);

    const [board, setBoard] = useState<ExamBoard | null>(null);
    const [subject, setSubject] = useState<string | null>(null);
    const [paper, setPaper] = useState<ExamPaper | null>(null);
    const [examMix, setExamMix] = useState(true);
    const [topicIds, setTopicIds] = useState<string[]>([]);
    const [objCount, setObjCount] = useState(20);
    const [theoryCount, setTheoryCount] = useState(3);
    const [theoryFormat, setTheoryFormat] = useState<ExamTheoryFormat>("theory_mixed");
    const [difficulty, setDifficulty] = useState<PracticeDifficultyChoice>("mixed");
    const [timed, setTimed] = useState(false);
    const [minutes, setMinutes] = useState<number | null>(null);
    const [starting, setStarting] = useState(false);
    const [startError, setStartError] = useState<unknown>(null);

    useEffect(() => {
        document.title = "Exam Prep | TECHCESS";
    }, []);

    const subjects = catalog.data?.subjects ?? [];
    const boardSubjects = useMemo(() => (board ? subjects.filter((s) => s.boards[board]) : []), [subjects, board]);
    const subj: ExamCatalogSubject | null = subjects.find((s) => s.subject === subject) ?? null;
    const papers: ExamPaper[] = board && subj ? (Object.keys(subj.boards[board] ?? {}) as ExamPaper[]) : [];
    const topics: ExamCatalogTopic[] = (board && subj && paper && subj.boards[board]?.[paper]) || [];
    const isTheory = paper === "PAPER2";
    const count = isTheory ? theoryCount : objCount;
    const limits = catalog.data?.time_limit_minutes ?? { min: 5, max: 240 };
    const timeMinutes = minutes ?? defaultMinutes(paper, count, theoryFormat, limits.min, limits.max);
    const paid = catalog.data?.paid ?? false;
    const freeLeft = subj?.free_questions_left ?? 0;
    const topicsDone = examMix || topicIds.length > 0;
    const ready = !!board && !!subj && !!paper && topicsDone;

    // Each choice clears what depended on it.
    const chooseBoard = (b: ExamBoard) => {
        if (b === board) return;
        setBoard(b);
        const keep = subject && subjects.find((s) => s.subject === subject)?.boards[b];
        if (!keep) setSubject(null);
        setPaper(b === "JAMB" ? "OBJ" : null);
        setTopicIds([]);
        setStartError(null);
    };
    const chooseSubject = (s: string) => {
        if (s === subject) return;
        setSubject(s);
        setPaper(board === "JAMB" ? "OBJ" : null);
        setTopicIds([]);
        setStartError(null);
    };
    const choosePaper = (p: ExamPaper) => {
        if (p === paper) return;
        setPaper(p);
        setTopicIds([]);
        setMinutes(null);
        setStartError(null);
    };
    const toggleTopic = (id: string) =>
        setTopicIds((prev) => (prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]));

    const start = async () => {
        if (!ready || !board || !subject || !paper) return;
        setStarting(true);
        setStartError(null);
        try {
            const quiz = await createExamQuiz(
                {
                    subject,
                    board,
                    paper,
                    ...(isTheory ? { theory_format: theoryFormat } : {}),
                    topic_ids: examMix ? [] : topicIds,
                    exam_mix: examMix,
                    question_count: count,
                    difficulty,
                    timed,
                    ...(timed ? { time_limit_minutes: timeMinutes } : {}),
                },
                accessToken,
            );
            queryClient.setQueryData(secondaryKeys.examQuiz(quiz.id), stampExamReceived(quiz));
            void queryClient.invalidateQueries({ queryKey: secondaryKeys.examHistory() });
            void queryClient.invalidateQueries({ queryKey: secondaryKeys.examCatalog() });
            navigate(`/secondary/exam-prep/quiz/${quiz.id}`);
        } catch (err) {
            setStartError(err);
            setStarting(false);
        }
    };

    if (catalog.error && !catalog.data) return <AccessErrorState error={catalog.error} onRetry={() => catalog.refetch()} />;
    if (!catalog.data) return <PageLoader />;

    if (starting) {
        return (
            <main className="max-w-3xl mx-auto px-4 py-8 md:p-10 space-y-6">
                <h1 className="text-3xl md:text-4xl font-semibold tracking-tight">Exam Prep</h1>
                <DiagnosticPreparing phrases={EXAM_PHRASES} />
            </main>
        );
    }

    const unfinished = history.data?.quizzes.find((q) => q.status === "in_progress") ?? null;
    let step = 3;
    const paperStep = board === "WAEC" ? step++ : null;
    const topicStep = step++;
    const settingsStep = step;

    return (
        <main className="max-w-3xl mx-auto px-4 py-8 md:p-10 space-y-8">
            <header className="space-y-2">
                <h1 className="text-3xl md:text-4xl font-semibold tracking-tight">Exam Prep</h1>
                <p className="text-muted-foreground">JAMB and WAEC practice. New questions every time, written in the style of the real paper.</p>
            </header>

            <SpotlightTour id="exam-prep" stops={EXAM_PREP_TOUR} />

            {unfinished && (
                <button
                    onClick={() => navigate(`/secondary/exam-prep/quiz/${unfinished.id}`)}
                    className="w-full glass-panel rounded-2xl p-4 flex items-center justify-between gap-3 text-left ring-2 ring-primary/40 min-h-[56px]"
                >
                    <span className="min-w-0">
                        <span className="block text-sm font-semibold">Finish your last set</span>
                        <span className="block text-xs text-muted-foreground truncate">
                            {examSetTitle(unfinished.board, unfinished.subject_name, unfinished.paper)} · {unfinished.question_count} questions
                        </span>
                    </span>
                    <ArrowRight className="w-5 h-5 text-primary shrink-0" />
                </button>
            )}

            <section className="glass-panel rounded-3xl p-5 md:p-8 space-y-7" aria-label="Set up an exam set">
                <Step number={1} title="Choose your exam" done={!!board} active>
                    <div className="inline-flex glass-chip rounded-full p-1" role="tablist" aria-label="Exam board" data-tour="exam-board">
                        {BOARDS.map((b) => (
                            <button
                                key={b}
                                type="button"
                                role="tab"
                                aria-selected={board === b}
                                onClick={() => chooseBoard(b)}
                                className={`min-h-[40px] min-w-[80px] px-4 rounded-full text-sm font-medium transition-colors ${
                                    board === b ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                                }`}
                            >
                                {b}
                            </button>
                        ))}
                    </div>
                </Step>

                <Step number={2} title="Choose a subject" hint={board ? undefined : "Pick JAMB or WAEC first."} done={!!subj} active={!!board} tour="exam-subjects">
                    {boardSubjects.length === 0 ? (
                        <p className="text-sm text-muted-foreground">Subjects for {board} are on the way.</p>
                    ) : (
                        <div className="flex flex-wrap gap-2">
                            {boardSubjects.map((s) => (
                                <button
                                    key={s.subject}
                                    onClick={() => chooseSubject(s.subject)}
                                    aria-pressed={subject === s.subject}
                                    className={`min-h-[44px] px-4 rounded-full text-sm font-medium border transition-colors ${
                                        subject === s.subject
                                            ? "border-primary bg-primary/10 text-foreground"
                                            : "border-border text-muted-foreground hover:text-foreground"
                                    }`}
                                >
                                    {s.display_name}
                                </button>
                            ))}
                        </div>
                    )}
                    {subj && !paid && (
                        <p className="text-xs text-muted-foreground">
                            {freeLeft > 0
                                ? `${freeLeft} free question${freeLeft === 1 ? "" : "s"} left in ${subj.display_name}.`
                                : `You've used your free questions in ${subj.display_name}.`}
                        </p>
                    )}
                </Step>

                {paperStep !== null && (
                    <Step number={paperStep} title="Choose a paper" hint={subj ? undefined : "Pick a subject first."} done={!!paper} active={!!subj}>
                        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Paper">
                            {papers.map((p) => (
                                <Chip key={p} selected={paper === p} onClick={() => choosePaper(p)}>
                                    {EXAM_PAPER_LABEL[p]}
                                </Chip>
                            ))}
                        </div>
                    </Step>
                )}

                <Step
                    number={topicStep}
                    title="Choose topics"
                    hint={paper ? "Exam mix weights topics the way the real paper does." : board === "WAEC" ? "Pick a paper first." : "Pick a subject first."}
                    done={!!paper && topicsDone}
                    active={!!paper}
                >
                    <label className="flex items-center justify-between gap-4 min-h-[44px] cursor-pointer">
                        <span className="flex items-center gap-2 text-sm font-medium">
                            <Shuffle className="w-4 h-4" aria-hidden /> Exam mix
                        </span>
                        <Switch checked={examMix} onCheckedChange={setExamMix} aria-label="Exam mix" />
                    </label>
                    {!examMix && <TopicPicker topics={topics} picked={topicIds} onToggle={toggleTopic} />}
                </Step>

                <Step
                    number={settingsStep}
                    title="Set up the set"
                    hint={ready ? undefined : "Finish the steps above first."}
                    done={false}
                    active={ready}
                    last
                >
                    {ready && (
                        <div className="space-y-6">
                            {isTheory ? (
                                <>
                                    <ChoiceRow label="Questions">
                                        {THEORY_FORMATS.map((f) => (
                                            <Chip key={f} selected={theoryFormat === f} onClick={() => { setTheoryFormat(f); setMinutes(null); }}>
                                                {EXAM_THEORY_FORMAT_LABEL[f]}
                                            </Chip>
                                        ))}
                                    </ChoiceRow>
                                    <Stepper
                                        label="How many questions"
                                        value={theoryCount}
                                        display={`${theoryCount}`}
                                        min={1}
                                        max={THEORY_MAX}
                                        onChange={(n) => { setTheoryCount(n); setMinutes(null); }}
                                    />
                                </>
                            ) : (
                                <ChoiceRow label="Questions">
                                    {OBJ_COUNTS.map((n) => (
                                        <Chip key={n} selected={objCount === n} onClick={() => { setObjCount(n); setMinutes(null); }} wide>
                                            {n}
                                        </Chip>
                                    ))}
                                </ChoiceRow>
                            )}
                            <ChoiceRow label="Difficulty">
                                {DIFFICULTIES.map((d) => (
                                    <Chip key={d} selected={difficulty === d} onClick={() => setDifficulty(d)}>
                                        {PRACTICE_DIFFICULTY_LABEL[d]}
                                    </Chip>
                                ))}
                            </ChoiceRow>
                            <div className="space-y-3">
                                <label className="flex items-center justify-between gap-4 min-h-[44px] cursor-pointer">
                                    <span className="min-w-0">
                                        <span className="flex items-center gap-2 text-sm font-medium">
                                            <Clock className="w-4 h-4" aria-hidden /> Timed
                                        </span>
                                        <span className="block text-xs text-muted-foreground mt-0.5">
                                            {timed
                                                ? isTheory
                                                    ? "Exam pressure. Solutions and marking open when you finish."
                                                    : "Exam pressure. Answers are shown at the end."
                                                : isTheory
                                                  ? "Off. Work each question on paper, then mark it with the scheme."
                                                  : "Off. See each answer and its working as you go."}
                                        </span>
                                    </span>
                                    <Switch checked={timed} onCheckedChange={setTimed} aria-label="Timed mode" />
                                </label>
                                {timed && (
                                    <Stepper
                                        label="Time for the whole set"
                                        sub="The clock only runs while a question is on screen."
                                        value={timeMinutes}
                                        display={`${timeMinutes} min`}
                                        min={limits.min}
                                        max={limits.max}
                                        step={TIME_STEP}
                                        onChange={setMinutes}
                                    />
                                )}
                            </div>
                        </div>
                    )}
                </Step>

                {startError != null && <StartError error={startError} onUpgrade={() => navigate("/upgrade")} />}

                <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-4 border-t border-border" data-tour="exam-start">
                    <button
                        onClick={start}
                        disabled={!ready || (!paid && freeLeft <= 0)}
                        className="w-full sm:w-auto min-h-[48px] px-6 rounded-full bg-primary text-primary-foreground font-medium inline-flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                        Start set <ArrowRight className="w-4 h-4" />
                    </button>
                    <p className="text-xs text-muted-foreground min-w-0">
                        {!ready
                            ? "Finish the steps above to start."
                            : !paid && freeLeft <= 0
                              ? "Subscribe to keep practising this subject."
                              : [
                                    board,
                                    subj?.display_name,
                                    paper === "OBJ" ? null : EXAM_PAPER_LABEL[paper!],
                                    examMix ? "exam mix" : `${topicIds.length} topic${topicIds.length === 1 ? "" : "s"}`,
                                    `${!paid ? Math.min(count, freeLeft) : count} question${count === 1 ? "" : "s"}`,
                                    PRACTICE_DIFFICULTY_LABEL[difficulty],
                                    timed ? `${timeMinutes} min` : "untimed",
                                ]
                                    .filter(Boolean)
                                    .join(" · ")}
                    </p>
                </div>
                {!paid && freeLeft <= 0 && ready && (
                    <button onClick={() => navigate("/upgrade")} className="min-h-[44px] px-5 rounded-full glass-chip text-sm font-medium">
                        See plans
                    </button>
                )}
            </section>

            <ExamHistory
                loading={history.isLoading}
                quizzes={history.data?.quizzes ?? []}
                onOpen={(id) => navigate(`/secondary/exam-prep/quiz/${id}`)}
            />
        </main>
    );
}

/** Topics grouped by the pack's blocks, in pack order. */
function TopicPicker({ topics, picked, onToggle }: { topics: ExamCatalogTopic[]; picked: string[]; onToggle: (id: string) => void }) {
    const groups = useMemo(() => {
        const out: { block: string; topics: ExamCatalogTopic[] }[] = [];
        for (const t of topics) {
            const block = t.block || "Topics";
            const g = out.find((x) => x.block === block);
            if (g) g.topics.push(t);
            else out.push({ block, topics: [t] });
        }
        return out;
    }, [topics]);

    return (
        <div className="space-y-4">
            <p className="text-xs text-muted-foreground">Tick one or more. {picked.length > 0 ? `${picked.length} ticked.` : ""}</p>
            {groups.map((g) => (
                <div key={g.block} className="space-y-1">
                    {groups.length > 1 && (
                        <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider px-1 pt-1">{g.block}</p>
                    )}
                    <ul className="space-y-1">
                        {g.topics.map((t) => {
                            const id = `exam-topic-${t.id}`;
                            const on = picked.includes(t.id);
                            return (
                                <li key={t.id} className={`rounded-xl border ${on ? "bg-primary/5 border-primary/40" : "border-border"}`}>
                                    <div className="flex items-center gap-3 px-3 min-h-[48px]">
                                        <Checkbox id={id} checked={on} onCheckedChange={() => onToggle(t.id)} className="h-5 w-5" />
                                        <label htmlFor={id} className="flex-1 min-w-0 text-sm font-medium leading-snug py-2 cursor-pointer">
                                            {t.name}
                                        </label>
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                </div>
            ))}
        </div>
    );
}

function Stepper({
    label,
    sub,
    value,
    display,
    min,
    max,
    step = 1,
    onChange,
}: {
    label: string;
    sub?: string;
    value: number;
    display: string;
    min: number;
    max: number;
    step?: number;
    onChange: (n: number) => void;
}) {
    const move = (dir: 1 | -1) => {
        // Snap to the grid first, so 12 → 15 / 10 rather than 17 / 7.
        const snapped = dir === 1 ? Math.floor(value / step) * step + step : Math.ceil(value / step) * step - step;
        onChange(Math.min(max, Math.max(min, snapped)));
    };
    return (
        <div className="rounded-2xl border border-border p-4 flex items-center justify-between gap-4">
            <div className="min-w-0">
                <p className="text-sm font-medium">{label}</p>
                {sub && <p className="text-xs text-muted-foreground mt-0.5">{sub}</p>}
            </div>
            <div className="flex items-center gap-2 shrink-0">
                <button
                    type="button"
                    onClick={() => move(-1)}
                    disabled={value <= min}
                    aria-label={`Less: ${label}`}
                    className="w-11 h-11 rounded-full glass-chip flex items-center justify-center disabled:opacity-40"
                >
                    <Minus className="w-4 h-4" />
                </button>
                <span className="w-16 text-center font-semibold tabular-nums" aria-live="polite">
                    {display}
                </span>
                <button
                    type="button"
                    onClick={() => move(1)}
                    disabled={value >= max}
                    aria-label={`More: ${label}`}
                    className="w-11 h-11 rounded-full glass-chip flex items-center justify-center disabled:opacity-40"
                >
                    <Plus className="w-4 h-4" />
                </button>
            </div>
        </div>
    );
}

function StartError({ error, onUpgrade }: { error: unknown; onUpgrade: () => void }) {
    const e = error instanceof SecondaryApiError ? error : null;
    let message = error instanceof Error ? error.message : "Couldn't start your set";
    let upgrade = false;
    if (e?.status === 402 || e?.reason === "subscription_required") {
        message = "You've used your free questions in this subject. Subscribe for unlimited sets.";
        upgrade = true;
    } else if (e?.reason === "no_usable_topics" || e?.reason === "no_topics") {
        message = "Those topics don't have questions for this paper yet. Try Exam mix or other topics.";
    } else if (e?.status === 403) {
        message = "This device isn't registered for your plan. Manage your devices from your profile.";
    }
    return (
        <div className="text-sm text-red-700 dark:text-red-400 space-y-2" role="alert">
            <p>{message}</p>
            {upgrade && (
                <button onClick={onUpgrade} className="min-h-[44px] px-5 rounded-full bg-primary text-primary-foreground text-sm font-medium">
                    See plans
                </button>
            )}
        </div>
    );
}

export function examScore(q: { paper: ExamPaper; correct_count: number | null; marks_scored: number | null; marks_available: number | null; question_count: number }) {
    if (q.paper === "PAPER2") {
        const got = q.marks_scored ?? 0;
        const of = q.marks_available ?? 0;
        return { text: `${fmtMarks(got)}/${fmtMarks(of)} marks`, pct: of ? Math.round((got / of) * 100) : 0 };
    }
    const got = q.correct_count ?? 0;
    return { text: `${got}/${q.question_count}`, pct: q.question_count ? Math.round((got / q.question_count) * 100) : 0 };
}

export const fmtMarks = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export const scoreTone = (pct: number) =>
    pct >= 70 ? "text-emerald-700 dark:text-emerald-400" : pct >= 50 ? "text-amber-700 dark:text-amber-400" : "text-red-700 dark:text-red-400";

function ExamHistory({ loading, quizzes, onOpen }: { loading: boolean; quizzes: ExamHistoryItem[]; onOpen: (id: string) => void }) {
    if (loading) return null;
    if (quizzes.length === 0) {
        return (
            <section className="glass-panel rounded-2xl p-6 text-sm text-muted-foreground flex items-center gap-3">
                <History className="w-5 h-5 shrink-0" aria-hidden />
                Your sets and scores will show up here.
            </section>
        );
    }
    return (
        <section className="space-y-3">
            <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-wider">Recent sets</h2>
            <ul className="space-y-2">
                {quizzes.map((q) => {
                    const s = examScore(q);
                    return (
                        <li key={q.id}>
                            <button
                                onClick={() => onOpen(q.id)}
                                className="w-full glass-panel rounded-2xl px-4 py-3 min-h-[56px] flex items-center justify-between gap-3 text-left"
                            >
                                <span className="min-w-0">
                                    <span className="block text-sm font-medium truncate">{examSetTitle(q.board, q.subject_name, q.paper)}</span>
                                    <span className="block text-xs text-muted-foreground">
                                        {relativeDay(q.finished_at ?? q.started_at)} · {q.question_count} question{q.question_count === 1 ? "" : "s"} ·{" "}
                                        {PRACTICE_DIFFICULTY_LABEL[q.difficulty]}
                                        {q.timed ? " · Timed" : ""}
                                    </span>
                                </span>
                                {q.status === "finished" ? (
                                    <span className={`text-sm font-semibold shrink-0 ${scoreTone(s.pct)}`}>{s.text}</span>
                                ) : (
                                    <span className="text-xs font-medium text-primary shrink-0">Continue</span>
                                )}
                            </button>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}
