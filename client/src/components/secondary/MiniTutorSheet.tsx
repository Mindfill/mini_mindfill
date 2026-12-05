import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import ChatBubble from "@/components/chat/ChatBubble";
import ChatInput from "@/components/chat/ChatInput";
import PendingMessages from "@/components/chat/PendingMessages";
import TypingIndicator from "@/components/chat/TypingIndicator";
import MarkdownLatex from "@/components/ui/markdown-latex";
import { useSendQueue } from "@/hooks/use-send-queue";
import { useLocation } from "wouter";
import { SecondaryApiError, type MiniTutorChat, type NamedStreamHandlers, type SecondaryMessage } from "@/lib/secondaryApi";

type Blocked = { text: string; upgrade?: boolean };

/**
 * Refusals that no retry will fix (the server's access gates). These used to
 * surface as "Couldn't load your conversation" with a text box under it that
 * failed the same way on every send. Now the sheet says why and, where it
 * helps, where to go. Anything else (network, a busy model) stays a normal,
 * retryable error.
 */
function blockedFor(err: unknown): Blocked | null {
    if (!(err instanceof SecondaryApiError)) return null;
    switch (err.reason ?? (err.status === 402 ? "subscription_required" : null)) {
        case "subscription_required":
            return { text: "The tutor on this set is part of the paid plan, and your plan isn't active right now.", upgrade: true };
        case "finish_first":
            return { text: "The tutor opens once you finish this timed set, so it can't hand you answers mid-exam." };
        case "answer_first":
            return { text: "Answer this question first, then your tutor will explain it." };
        case "reveal_first":
            return { text: "Show the solution first, then your tutor will take you through it." };
        case "not_ready":
        case "question_not_found":
            return { text: "This question isn't available to discuss." };
        default:
            return null;
    }
}

/**
 * The tutor on one question, as a bottom sheet: the practice quiz's "Ask
 * tutor" and Exam Prep's "Explain" (PracticeTutorSheet / the exam runner pass
 * their own load + stream calls).
 *
 * The conversation is saved server-side per student per QUESTION, so closing
 * the sheet, leaving the quiz, or meeting the same question later all pick it
 * up where it was. The tutor can attach visuals ([VIZ:N]); they render in the
 * background and appear here when ready, even if the student closed the sheet
 * in the meantime and came back.
 */
export default function MiniTutorSheet({
    threadKey,
    title = "Ask your tutor",
    questionText,
    load,
    stream,
    open,
    onOpenChange,
}: {
    /** Identifies the conversation; a new key resets the sheet. */
    threadKey: string;
    title?: string;
    questionText: string;
    load: () => Promise<MiniTutorChat>;
    /** One turn; `null` asks for the tutor's opening. Resolves to the saved reply. */
    stream: (message: string | null, handlers: NamedStreamHandlers) => Promise<string>;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    const [messages, setMessages] = useState<SecondaryMessage[] | null>(null);
    // The chat's id in the visuals pipeline — lets [VIZ:N] tokens find their videos.
    const [vizSessionId, setVizSessionId] = useState<string | undefined>(undefined);
    const [sending, setSending] = useState(false);
    const [streaming, setStreaming] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [blocked, setBlocked] = useState<Blocked | null>(null);
    const [, navigate] = useLocation();
    const endRef = useRef<HTMLDivElement>(null);
    // Synchronous twin of `sending` — the queue calls send() again before React
    // has re-rendered, so the state would still read true in that closure.
    const inFlight = useRef(false);
    // Which thread the loaded state belongs to, so a slow load for the
    // previous question can't land on this one.
    const loadedFor = useRef<string | null>(null);
    // The callers pass fresh closures every render; the effects read the
    // latest through refs instead of re-running on each one.
    const loadRef = useRef(load);
    const streamRef = useRef(stream);
    loadRef.current = load;
    streamRef.current = stream;

    // A different question is a different conversation — including whatever
    // was still in flight for the last one.
    useEffect(() => {
        setMessages(null);
        setError(null);
        setBlocked(null);
        setSending(false);
        setStreaming(null);
        inFlight.current = false;
        loadedFor.current = null;
    }, [threadKey]);

    // Open: load the saved conversation; an empty one gets the tutor's opening.
    //
    // Deliberately NOT cancelled when the sheet closes: the opening is being
    // written and saved server-side either way, so it should land in this
    // sheet too — cancelling would make the next open ask for a second
    // opening while the first is still in flight. Only moving to another
    // question discards the result (loadedFor no longer matches).
    useEffect(() => {
        if (!open || messages !== null || loadedFor.current === threadKey) return;
        const forThread = threadKey;
        loadedFor.current = forThread;
        const current = () => loadedFor.current === forThread;

        (async () => {
            try {
                const chat = await loadRef.current();
                if (!current()) return;
                setVizSessionId(chat.viz_session_id);
                if (chat.messages.length > 0) {
                    setMessages(chat.messages);
                    return;
                }
                inFlight.current = true;
                setSending(true);
                setStreaming("");
                const opening = await streamRef.current(null, { onContent: (c) => current() && setStreaming(c) });
                if (current()) {
                    setMessages([{ role: "assistant", content: opening }]);
                    // A second load (another tab, StrictMode's double mount) may
                    // have hit "busy" while this one wrote the opening.
                    setError(null);
                }
            } catch (err) {
                if (!current()) return;
                const block = blockedFor(err);
                if (block) {
                    setMessages([]);
                    setBlocked(block);
                    return;
                }
                // Another tab opened it first (or is opening it right now) —
                // show what's saved rather than an error.
                const reason = err instanceof SecondaryApiError ? err.reason : null;
                if (reason === "already_started" || reason === "busy") {
                    try {
                        const chat = await loadRef.current();
                        if (!current()) return;
                        if (chat.messages.length > 0) {
                            setMessages(chat.messages);
                            return;
                        }
                    } catch {
                        // fall through to the error below
                    }
                }
                // Empty but usable: the student can still type their question.
                setMessages([]);
                setError(
                    reason === "busy"
                        ? "Your tutor is still writing — close this and open it again in a moment."
                        : err instanceof Error
                          ? err.message
                          : "Your tutor couldn't respond just now",
                );
            } finally {
                // A stale result for a previous question leaves the new
                // question's state alone (the thread effect already reset it).
                if (current()) {
                    inFlight.current = false;
                    setSending(false);
                    setStreaming(null);
                }
            }
        })();
    }, [open, messages, threadKey]);

    /** True only on a complete reply — gates the queue's next release. */
    const send = async (text: string): Promise<boolean> => {
        if (inFlight.current) return false;
        inFlight.current = true;
        setError(null);
        setSending(true);
        setStreaming("");
        setMessages((m) => [...(m ?? []), { role: "user", content: text }]);
        try {
            const reply = await streamRef.current(text, { onContent: setStreaming });
            setMessages((m) => [...(m ?? []), { role: "assistant", content: reply }]);
            return true;
        } catch (err) {
            // The server removes an unanswered message; the queue keeps a copy
            // with a Retry button.
            setMessages((m) => (m ?? []).slice(0, -1));
            const block = blockedFor(err);
            if (block) {
                setBlocked(block);
                return false;
            }
            const e = err instanceof SecondaryApiError ? err : null;
            setError(
                e?.reason === "busy"
                    ? "Your tutor is still answering your last message."
                    : err instanceof Error
                      ? err.message
                      : "Something went wrong",
            );
            return false;
        } finally {
            inFlight.current = false;
            setSending(false);
            setStreaming(null);
        }
    };

    const queue = useSendQueue(send);

    useEffect(() => {
        endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }, [messages, streaming, queue.pending]);

    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent side="bottom" className="h-[85dvh] max-h-[85dvh] flex flex-col p-0 rounded-t-3xl">
                <SheetHeader className="px-5 pt-5 pb-3 border-b border-border text-left space-y-2">
                    <SheetTitle>{title}</SheetTitle>
                    <SheetDescription asChild>
                        <div className="text-sm text-muted-foreground line-clamp-3 min-w-0">
                            <MarkdownLatex content={questionText} className="text-inherit [&_p]:mb-0" />
                        </div>
                    </SheetDescription>
                </SheetHeader>
                <div className="flex-1 min-w-0 overflow-y-auto px-4 py-4 space-y-4">
                    {messages === null && !streaming && !sending && (
                        <Loader2 className="w-5 h-5 animate-spin mx-auto text-muted-foreground" aria-label="Loading your conversation" />
                    )}
                    {(messages ?? []).map((m, i) => (
                        <ChatBubble
                            key={i}
                            role={m.role}
                            content={m.content}
                            sessionId={m.role === "assistant" ? vizSessionId : undefined}
                            isHistory
                        />
                    ))}
                    {/* No sessionId while streaming: these are the model's own
                        [VIZ:N] numbers, not yet the server's. */}
                    {streaming ? <ChatBubble role="assistant" content={streaming} /> : sending && <TypingIndicator />}
                    <PendingMessages pending={queue.pending} onRetry={queue.retry} onDismiss={queue.dismiss} />
                    {error && !blocked && (
                        <div role="alert" className="text-sm text-red-700 dark:text-red-400 text-center">
                            {error}
                        </div>
                    )}
                    {blocked && (
                        <div role="status" className="mx-auto max-w-sm rounded-2xl border border-border bg-card p-5 text-center space-y-4">
                            <p className="text-sm leading-relaxed">{blocked.text}</p>
                            {blocked.upgrade && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        onOpenChange(false);
                                        navigate("/upgrade");
                                    }}
                                    className="min-h-[44px] px-5 rounded-full bg-primary text-primary-foreground text-sm font-semibold"
                                >
                                    See plans
                                </button>
                            )}
                        </div>
                    )}
                    <div ref={endRef} />
                </div>
                {/* Only loading / the opening turn disables the input; a
                    streaming reply queues the next message instead. A refusal
                    no retry can fix removes it: typing would only fail again. */}
                {!blocked && <ChatInput onSend={queue.enqueue} disabled={messages === null} />}
            </SheetContent>
        </Sheet>
    );
}
