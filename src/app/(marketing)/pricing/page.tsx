import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { JsonLd } from "@/components/marketing/json-ld";
import { Breadcrumbs, ClosingCta } from "@/components/marketing/page-bits";
import { buttonClass } from "@/components/ui";
import { ctaAttrs } from "@/lib/analytics/events";
import { COMPANY } from "@/lib/company";
import { GRACE_DAYS, PLANS, planById, priceText, type Plan } from "@/lib/saas/plans";
import { getSettings } from "@/lib/saas/store";
import { breadcrumbs, faqPage, softwareApplication } from "@/lib/seo/jsonld";
import { pageMetadata } from "@/lib/seo/metadata";

const DESCRIPTION = "Sawwi's plans and prices in UAE dirhams: a Free plan, Starter, Growth and Enterprise, with what each one includes. A year costs ten months.";
export const metadata = pageMetadata({ title: "Pricing", description: DESCRIPTION, path: "/pricing" });

const plans = PLANS.filter((p) => p.public);
const trial = planById("trial");
const free = planById("free");
const upTo = (cap: number | null) => (cap === null ? "Unlimited" : cap.toLocaleString("en-US"));
const perDay = (cap: number | null) => (cap === null ? "Standard daily limit" : `${cap} a day`);

const LIMITS: { label: string; value: (p: Plan) => string }[] = [
  { label: "Reconciliations a month", value: (p) => upTo(p.runsPerMonth) },
  { label: "Purchase invoices a month", value: (p) => upTo(p.invoicesPerMonth) },
  { label: "People", value: (p) => upTo(p.members) },
  { label: "Connections", value: (p) => upTo(p.connectors) },
  { label: "Scheduled reconciliations", value: (p) => (p.schedules ? "Yes" : "No") },
  { label: "Settlements, COD and supplier ordering", value: (p) => (p.automations ? "Yes" : "No") },
  { label: "AI invoice readings", value: (p) => perDay(p.aiReadsPerDay) },
  { label: "Ask Sawwi, the assistant", value: (p) => perDay(p.agentCallsPerDay) },
];

const FAQS = [
  { q: "What happens when the free trial ends?", a: `The workspace moves to the Free plan by itself, and your records are kept. During the trial you can start ${trial.runsPerMonth} reconciliations a month with ${trial.members} people. You don't need a card.` },
  { q: "What is the Free plan for?", a: `One person with a small book: ${free.runsPerMonth} reconciliations and ${free.invoicesPerMonth} purchase invoices a month. New marketplace settlements, COD remittances, supplier orders and scheduled reconciliations need a paid plan. If your workspace has more people when it moves to Free, nobody is removed: the owner keeps working and the others can look.` },
  { q: "Can I pay by the year?", a: "Yes. A year costs ten months, so you get two months free." },
  { q: "Do I lose my trial days if I choose a plan early?", a: "No. The first payment is taken when the trial ends, unless only about two days of it are left. The limits of the plan you choose apply straight away." },
  { q: "Can I change or cancel my plan?", a: "Yes, at any time on the Plan & billing page. When you change, the difference is charged or credited. When you cancel, the plan runs until the end of the period you've paid for, and then the workspace moves to the Free plan." },
  { q: "How can I pay?", a: "By card through Stripe. If you'd rather pay by bank transfer, ask for an invoice on the Plan & billing page." },
  { q: "Is VAT added?", a: `No. ${COMPANY.legalName} isn't registered for VAT, so you pay the price you see here.` },
  { q: "What happens if a payment fails?", a: `Your plan keeps working for ${GRACE_DAYS} days while you put it right. After that the workspace moves to the Free plan until the renewal is paid.` },
  { q: "What counts as a connection?", a: "A link to a system that Sawwi reads from or writes to, such as Shopify, Business Central, QuickBooks Online or Xero. Uploading files needs no connection." },
];

/** The trial's length and whether plans are on are settings, so this part is read when the page is opened. */
async function TrialNote() {
  await connection();
  const { paywallEnabled, trialDays } = await getSettings();
  return paywallEnabled ? (
    <p className="mt-3 text-muted">Every new workspace starts with a {trialDays}-day free trial, without a card.</p>
  ) : (
    <p className="mt-3 text-success">Sawwi is free for now, while it&apos;s in early access. These prices apply when paid plans start.</p>
  );
}

export default function PricingPage() {
  const trail = [
    { name: "Home", path: "/" },
    { name: "Pricing", path: "/pricing" },
  ];
  const offers = plans.flatMap((p) => (p.monthly !== null ? [{ name: `${p.name}, a month`, price: p.monthly, url: "/pricing" }] : p.id === "free" ? [{ name: p.name, price: 0, url: "/pricing" }] : []));
  return (
    <>
      <JsonLd data={breadcrumbs(trail)} />
      <JsonLd data={softwareApplication(DESCRIPTION, offers)} />
      <JsonLd data={faqPage(FAQS)} />
      <div className="mx-auto max-w-6xl px-4 pb-16 pt-10 sm:px-6">
        <Breadcrumbs items={trail} />
        <h1 className="mt-6 text-4xl font-semibold tracking-tight">Pricing</h1>
        <p className="mt-4 max-w-2xl text-lg text-muted">Every plan has all reconciliation templates and purchase invoice capture. The paid plans add your team, schedules and the other automations, and let you do more each month. Prices are in UAE dirhams, with no VAT added.</p>
        <Suspense fallback={<p className="mt-3 text-muted">Every new workspace starts with a free trial, without a card.</p>}>
          <TrialNote />
        </Suspense>

        <div className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {plans.map((p) => (
            <section key={p.id} aria-labelledby={`plan-${p.id}`} className={`flex flex-col rounded-2xl border bg-surface p-6 ${p.id === "growth" ? "border-foreground ring-1 ring-foreground" : "border-border"}`}>
              <h2 id={`plan-${p.id}`} className="font-semibold">
                {p.name}
              </h2>
              <p className="mt-1 text-sm text-muted lg:min-h-15">{p.blurb}</p>
              <p className="mt-4 text-2xl font-semibold tracking-tight">{p.price}</p>
              <p className="mt-1 min-h-5 text-sm text-muted">{p.monthly !== null && `or ${priceText(p, "year")}`}</p>
              {p.id === "enterprise" ? (
                <Link href="/contact" className={`${buttonClass("secondary")} mt-5`}>
                  Contact us
                </Link>
              ) : (
                <Link href="/signup" className={`${buttonClass(p.id === "growth" ? "primary" : "secondary")} mt-5`} {...ctaAttrs("choose_plan", "pricing")}>
                  {p.id === "free" ? "Start free" : "Start free trial"}
                </Link>
              )}
              <dl className="mt-6 divide-y divide-border text-sm">
                {LIMITS.map((l) => (
                  <div key={l.label} className="flex items-baseline justify-between gap-3 py-2.5">
                    <dt className="text-muted">{l.label}</dt>
                    <dd className="text-right font-medium">{l.value(p)}</dd>
                  </div>
                ))}
                {p.id === "enterprise" && <div className="py-2.5 text-muted">Also custom templates and priority support</div>}
              </dl>
            </section>
          ))}
        </div>

        <section className="mt-16 max-w-3xl">
          <h2 className="text-2xl font-semibold tracking-tight">Questions about pricing</h2>
          <dl className="mt-6 space-y-6">
            {FAQS.map((f) => (
              <div key={f.q}>
                <dt className="font-medium">{f.q}</dt>
                <dd className="mt-1.5 text-muted">{f.a}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-8 text-muted">
            Something else?{" "}
            <Link href="/contact" className="text-foreground underline underline-offset-4">
              Contact us
            </Link>
            . The{" "}
            <Link href="/terms" className="text-foreground underline underline-offset-4">
              terms of service
            </Link>{" "}
            have the details.
          </p>
        </section>
      </div>
      <ClosingCta />
    </>
  );
}
