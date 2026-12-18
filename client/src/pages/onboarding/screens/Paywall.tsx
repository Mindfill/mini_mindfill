import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { Check, Loader2, Sparkles } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
    fetchPaywallStatus,
    initiatePayment,
    completeOnboarding,
    redeemPromoCode,
    PromoCodeError,
    PaymentPlan,
} from "@/lib/api";
import { useUserProfile } from "@/hooks/use-user-profile";
import {
    SECONDARY_PLANS as PLANS,
    displayPlan,
    PRICE_EXTRAS_NOTE,
    PRICING_TBD,
    TBD_PRICING_NOTE,
} from "@/lib/plans";
import TechcessBot from "@/components/brand/TechcessBot";
import { NarratorSays, StoryRise } from "@/components/story/Narrator";
import JourneyReveal, { SECONDARY_JOURNEY } from "@/components/story/JourneyReveal";
import { ScreenProps } from "../utils";

export default function Paywall({ accessToken, collected }: ScreenProps) {
    const [, navigate] = useLocation();
    const { refresh: refreshProfile } = useUserProfile();
    const [checkingMembership, setCheckingMembership] = useState(true);
    const [isMember, setIsMember] = useState(false);
    const [ownerName, setOwnerName] = useState<string | null>(null);

    const [selectedPlan, setSelectedPlan] = useState<PaymentPlan>("secondary_individual_yearly");
    // Which action is in flight, if any. Only that action's button spins; the
    // others are blocked so two can't race, but "pay" can always be cancelled.
    const [pending, setPending] = useState<"pay" | "free" | "member" | null>(null);
    const payingOrSkipping = pending !== null;
    // Bumped on cancel, so a checkout request that resolves afterwards knows
    // it was abandoned and doesn't redirect.
    const payAttemptRef = useRef(0);
    const redirectingRef = useRef(false);
    const [payError, setPayError] = useState<string | null>(null);

    // While pricing is undecided an access code is the only way in, so the
    // field is open from the start rather than hidden behind a link.
    const [promoOpen, setPromoOpen] = useState(PRICING_TBD);
    const [promoCode, setPromoCode] = useState("");
    const [redeemingPromo, setRedeemingPromo] = useState(false);
    const [promoError, setPromoError] = useState<string | null>(null);

    useEffect(() => {
        fetchPaywallStatus(accessToken)
            .then((res) => {
                setIsMember(res.is_member);
                setOwnerName(res.owner_name);
            })
            .catch((err) => console.error("Failed to check paywall status:", err))
            .finally(() => setCheckingMembership(false));
    }, [accessToken]);

    // Coming back from Paystack with the browser's Back button can restore
    // this page from the back/forward cache with the spinner still frozen
    // mid-redirect. Start clean instead.
    useEffect(() => {
        const onPageShow = (e: PageTransitionEvent) => {
            if (e.persisted) {
                payAttemptRef.current += 1;
                redirectingRef.current = false;
                setPending(null);
            }
        };
        window.addEventListener("pageshow", onPageShow);
        return () => window.removeEventListener("pageshow", onPageShow);
    }, []);

    const handleMemberContinue = async () => {
        if (payingOrSkipping) return;
        setPending("member");
        try {
            await completeOnboarding(accessToken);
            await refreshProfile();
            navigate("/dashboard");
        } catch (err) {
            console.error("Failed to complete onboarding:", err);
            setPending(null);
        }
    };

    const handlePay = async () => {
        // Guard as well as disable — this is the call that reaches Paystack.
        if (PRICING_TBD || payingOrSkipping) return;
        const attempt = ++payAttemptRef.current;
        setPending("pay");
        setPayError(null);
        try {
            // Must run before initiatePayment: the onboarding_gate middleware
            // 403s /payments/initiate until onboarding_completed is true, and
            // onboarding is considered done the moment someone reaches this
            // action — independent of payment outcome.
            await completeOnboarding(accessToken);
            const { payment_url } = await initiatePayment(selectedPlan, accessToken);
            if (attempt !== payAttemptRef.current) return; // cancelled meanwhile
            redirectingRef.current = true;
            window.location.href = payment_url;
        } catch (err) {
            if (attempt !== payAttemptRef.current) return;
            console.error("Failed to start checkout:", err);
            setPayError("Couldn't start checkout. Please try again.");
            setPending(null);
        }
    };

    const handleCancelPay = () => {
        payAttemptRef.current += 1;
        // If the redirect has already been kicked off, abort it too. Only
        // then — window.stop() also kills any other in-flight requests.
        if (redirectingRef.current) window.stop();
        redirectingRef.current = false;
        setPending(null);
    };

    const handleFreeChapter = async () => {
        if (payingOrSkipping) return;
        setPending("free");
        try {
            await completeOnboarding(accessToken);
            await refreshProfile();
            // Straight into the next lesson of the first free chapter (Number Bases).
            navigate("/secondary/start");
        } catch (err) {
            console.error("Failed to complete onboarding:", err);
            setPending(null);
        }
    };

    const handleRedeemPromo = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!promoCode.trim() || redeemingPromo) return;
        setRedeemingPromo(true);
        setPromoError(null);
        try {
            await redeemPromoCode(promoCode.trim(), accessToken);
            await refreshProfile();
            navigate("/dashboard");
        } catch (err) {
            if (err instanceof PromoCodeError) {
                setPromoError(err.message);
            } else {
                console.error("Failed to redeem promo code:", err);
                setPromoError("Something went wrong — please try again.");
            }
        } finally {
            setRedeemingPromo(false);
        }
    };

    const name = collected.fullName?.trim();

    if (checkingMembership) {
        return (
            <div className="flex justify-center">
                <TechcessBot mood="thinking" size={64} title="Loading" />
            </div>
        );
    }

    if (isMember) {
        return (
            <div className="space-y-6">
                <NarratorSays mood="happy">
                    You're all set{name ? `, ${name}` : ""}.{ownerName ? ` ${ownerName} has got you covered.` : ""} Here's how we'll do this.
                </NarratorSays>
                <StoryRise delay={0.2}>
                    <JourneyReveal stops={SECONDARY_JOURNEY} />
                </StoryRise>
                <StoryRise delay={2}>
                    <Button size="lg" onClick={handleMemberContinue} disabled={payingOrSkipping} className="w-full gap-2 rounded-full">
                        {pending === "member" && <Loader2 className="w-4 h-4 animate-spin" />}
                        Let's go
                    </Button>
                </StoryRise>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            <NarratorSays mood="happy">
                {name ? `${name}, you're ready.` : "You're ready."} Here's how we'll do this.
            </NarratorSays>

            <StoryRise delay={0.2}>
                <JourneyReveal stops={SECONDARY_JOURNEY} />
            </StoryRise>

            <StoryRise delay={2} className="space-y-3">
                <p className="text-sm text-muted-foreground">First stop: Number Bases. It's free.</p>
                <Button size="lg" onClick={handleFreeChapter} disabled={payingOrSkipping} className="w-full gap-2 rounded-full">
                    {pending === "free" && <Loader2 className="w-4 h-4 animate-spin" />}
                    Start my first lesson
                </Button>
            </StoryRise>

            <StoryRise delay={2.3} className="space-y-6 pt-4 border-t border-border">
            <h2 className="font-display text-lg font-semibold">Want everything unlocked?</h2>

            <div className="grid grid-cols-2 gap-2.5">
                {PLANS.map((source) => {
                    const plan = displayPlan(source);
                    const active = !PRICING_TBD && selectedPlan === plan.id;
                    return (
                        <button
                            key={plan.id}
                            onClick={() => setSelectedPlan(plan.id)}
                            disabled={PRICING_TBD || payingOrSkipping}
                            aria-disabled={PRICING_TBD || payingOrSkipping}
                            className={`text-left p-4 rounded-2xl border transition-all ${
                                PRICING_TBD ? "opacity-70 cursor-not-allowed" : "disabled:opacity-60"
                            } ${
                                active ? "border-primary bg-primary/5 ring-1 ring-primary" : "border-border bg-card"
                            }`}
                        >
                            {/* Badge sits inline after the name and wraps to its own
                                line if the card is too narrow — never overlaps. */}
                            <div className="flex items-center gap-1.5 mb-2 flex-wrap">
                                <span
                                    className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center flex-shrink-0 ${
                                        active ? "bg-primary border-primary" : "border-border"
                                    }`}
                                >
                                    {active && <Check className="w-2.5 h-2.5 text-primary-foreground" />}
                                </span>
                                <span className="text-xs font-bold">{plan.name}</span>
                                {plan.badge && (
                                    <span className="text-[10px] font-bold uppercase tracking-wider bg-primary text-primary-foreground px-2 py-0.5 rounded-full whitespace-nowrap">
                                        {plan.badge}
                                    </span>
                                )}
                            </div>
                            <div className="flex items-baseline gap-1 flex-wrap">
                                <span
                                    className={`font-bold ${
                                        PRICING_TBD ? "text-sm text-muted-foreground italic" : "text-lg"
                                    }`}
                                >
                                    {plan.price}
                                </span>
                                <span className="text-[11px] text-muted-foreground">{plan.cadence}</span>
                            </div>
                            {plan.subtitle && (
                                <p className="text-[11px] text-muted-foreground mt-1 leading-snug">{plan.subtitle}</p>
                            )}
                        </button>
                    );
                })}
            </div>

            <p className="text-[11px] text-muted-foreground leading-relaxed">
                {PRICING_TBD ? TBD_PRICING_NOTE : PRICE_EXTRAS_NOTE}
            </p>

            {payError && <p className="text-sm text-red-700 dark:text-red-400">{payError}</p>}

            <Button
                size="lg"
                variant="outline"
                onClick={handlePay}
                disabled={PRICING_TBD || payingOrSkipping}
                className="w-full gap-2 rounded-full"
            >
                {PRICING_TBD ? (
                    <>
                        <Sparkles className="w-4 h-4" /> Payment coming soon
                    </>
                ) : pending === "pay" ? (
                    <>
                        <Loader2 className="w-4 h-4 animate-spin" /> Opening secure checkout…
                    </>
                ) : (
                    <>
                        <Sparkles className="w-4 h-4" /> Continue to payment
                    </>
                )}
            </Button>
            {!PRICING_TBD && pending === "pay" && (
                <button
                    type="button"
                    onClick={handleCancelPay}
                    className="block w-full text-sm text-muted-foreground hover:text-foreground"
                >
                    Cancel — pick a different option
                </button>
            )}

            <div className="space-y-3">
                {!promoOpen ? (
                    <button
                        onClick={() => setPromoOpen(true)}
                        disabled={payingOrSkipping}
                        className="text-sm text-muted-foreground hover:text-foreground pt-3 disabled:opacity-50"
                    >
                        Have a school code?
                    </button>
                ) : (
                    <form onSubmit={handleRedeemPromo} className="space-y-2 pt-3">
                        {PRICING_TBD && (
                            <label className="block text-sm font-semibold">
                                Have an access code? Enter it here.
                            </label>
                        )}
                        <div className="flex gap-2">
                        <Input
                            value={promoCode}
                            onChange={(e) => setPromoCode(e.target.value)}
                            placeholder="Enter code"
                            disabled={redeemingPromo}
                            className="flex-1 h-11"
                        />
                        <Button type="submit" disabled={!promoCode.trim() || redeemingPromo} className="gap-2 h-11">
                            {redeemingPromo && <Loader2 className="w-4 h-4 animate-spin" />}
                            Apply
                        </Button>
                        </div>
                    </form>
                )}
                {promoError && <p className="text-sm text-red-700 dark:text-red-400">{promoError}</p>}
            </div>
            </StoryRise>
        </div>
    );
}
