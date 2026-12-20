import type { MailMessage } from "@/lib/connectors/types";
import type { CounterpartyKind, MatchReason } from "@/lib/automation/supplier-ordering/store";

// What the Inbox pulls (D-121): email tied to the workspace's work in Sawwi, as Gmail searches, so
// nothing else is ever fetched:
//
// - from or to a known counterparty: a supplier on the supplier list (its addresses and own
//   domain; never a free-mail domain, nor one two suppliers share), and the couriers, marketplaces,
//   payment providers and contacts added in the Inbox rules;
// - from a well-known courier, marketplace or payment provider (built in), only when it carries a
//   file or names a remittance, settlement or payout: their marketing never comes in;
// - a thread Sawwi sent in, and email naming one of our refs (price request codes, PO refs, COD
//   batch numbers, settlement ids, invoice numbers Sawwi has read);
// - the rules' words and Gmail labels;
// - possibly relevant: a spreadsheet or PDF attached plus a word like invoice, remittance or
//   quotation, from anyone else. These come in marked so, for a person to keep or dismiss (and,
//   with an AI key, are checked first on sender, subject and snippet only).
//
// Pure: the pull engine (inbox.ts), the page and the tests share it.

export type InboxRules = {
  /** Contacts that count, by address or domain (an agent, a group company). */
  addresses: string[];
  domains: string[];
  /** Couriers that send COD remittances, by address or domain, beyond the built-in ones. */
  couriers: string[];
  /** Marketplaces and payment providers that send settlements, by address or domain. */
  marketplaces: string[];
  /** Words or phrases that make an email relevant wherever they appear. */
  terms: string[];
  /** Gmail labels the team files Sawwi's mail under. */
  labels: string[];
  /** Also pull remittance and settlement files from the well-known couriers, marketplaces and payment providers. */
  wellKnown: boolean;
};

export const NO_RULES: InboxRules = { addresses: [], domains: [], couriers: [], marketplaces: [], terms: [], labels: [], wellKnown: true };

/** Domains anyone can have an address on: never matched as a counterparty's own domain. */
export const FREE_MAIL = new Set(["gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "msn.com", "yahoo.com", "icloud.com", "me.com", "aol.com", "proton.me", "protonmail.com", "gmx.com", "zoho.com", "yandex.com", "mail.com"]);

/** Couriers, marketplaces and payment providers in the Gulf, by their mail domain. */
export const WELL_KNOWN: { domain: string; kind: "courier" | "marketplace"; name: string }[] = [
  { domain: "aramex.com", kind: "courier", name: "Aramex" },
  { domain: "smsaexpress.com", kind: "courier", name: "SMSA" },
  { domain: "jtexpress.ae", kind: "courier", name: "J&T" },
  { domain: "jtexpress.sa", kind: "courier", name: "J&T" },
  { domain: "quiqup.com", kind: "courier", name: "Quiqup" },
  { domain: "imile.com", kind: "courier", name: "iMile" },
  { domain: "naqel.com.sa", kind: "courier", name: "Naqel" },
  { domain: "dhl.com", kind: "courier", name: "DHL" },
  { domain: "shipa.com", kind: "courier", name: "Shipa" },
  { domain: "emiratespost.ae", kind: "courier", name: "Emirates Post" },
  { domain: "amazon.ae", kind: "marketplace", name: "Amazon.ae" },
  { domain: "amazon.sa", kind: "marketplace", name: "Amazon.sa" },
  { domain: "noon.com", kind: "marketplace", name: "Noon" },
  { domain: "namshi.com", kind: "marketplace", name: "Namshi" },
  { domain: "trendyol.com", kind: "marketplace", name: "Trendyol" },
  { domain: "stripe.com", kind: "marketplace", name: "Stripe" },
  { domain: "checkout.com", kind: "marketplace", name: "Checkout.com" },
  { domain: "tabby.ai", kind: "marketplace", name: "Tabby" },
  { domain: "tamara.co", kind: "marketplace", name: "Tamara" },
  { domain: "paytabs.com", kind: "marketplace", name: "PayTabs" },
  { domain: "telr.com", kind: "marketplace", name: "Telr" },
  { domain: "hyperpay.com", kind: "marketplace", name: "HyperPay" },
  { domain: "payfort.com", kind: "marketplace", name: "Amazon Payment Services" },
];

/** What a well-known sender's email must have to come in: a file, or one of these words. */
const WELL_KNOWN_FILTER = `{has:attachment remittance settlement payout statement "cash on delivery" COD}`;

/** Words that make an unknown sender's email with a file attached possibly relevant. */
export const CANDIDATE_WORDS = ["invoice", "\"tax invoice\"", "remittance", "settlement", "payout", "statement", "quotation", "quote", "\"price list\"", "RFQ", "\"purchase order\"", "proforma", "فاتورة", "\"عرض سعر\"", "تسعيرة", "\"أمر شراء\""];

export const domainOf = (email: string) => email.split("@")[1]?.toLowerCase() ?? "";
const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

export type Counterparty = { kind: CounterpartyKind; name: string; supplierId: string | null };
export type CounterpartyIndex = { byEmail: Map<string, Counterparty>; byDomain: Map<string, Counterparty>; wellKnown: Map<string, Counterparty> };

/** Known counterparties' addresses and own domains. A domain two counterparties share isn't used. */
export function counterpartyIndex(suppliers: { id: string; name: string; emails: string[] }[], rules: InboxRules): CounterpartyIndex {
  const byEmail = new Map<string, Counterparty>();
  const domains = new Map<string, Counterparty[]>();
  const add = (raw: string, c: Counterparty) => {
    const e = raw.trim().toLowerCase().replace(/^@/, "");
    if (!e) return;
    if (isEmail(e)) {
      if (!byEmail.has(e)) byEmail.set(e, c);
      const d = domainOf(e);
      // A supplier's own domain counts for all its people; a rule's address is that address only.
      if (c.kind === "supplier" && d && !FREE_MAIL.has(d)) domains.set(d, [...(domains.get(d) ?? []), c]);
    } else if (/^[a-z0-9.-]+\.[a-z]{2,}$/.test(e) && !FREE_MAIL.has(e)) domains.set(e, [...(domains.get(e) ?? []), c]);
  };
  for (const s of suppliers) for (const e of s.emails) add(e, { kind: "supplier", name: s.name, supplierId: s.id });
  for (const x of rules.couriers) add(x, { kind: "courier", name: wellKnownName(x) ?? labelOf(x), supplierId: null });
  for (const x of rules.marketplaces) add(x, { kind: "marketplace", name: wellKnownName(x) ?? labelOf(x), supplierId: null });
  for (const x of [...rules.addresses, ...rules.domains]) add(x, { kind: "contact", name: labelOf(x), supplierId: null });
  const same = (a: Counterparty, b: Counterparty) => a.kind === b.kind && a.name === b.name && a.supplierId === b.supplierId;
  const byDomain = new Map([...domains].filter(([, cs]) => cs.every((c) => same(c, cs[0]))).map(([d, cs]) => [d, cs[0]]));
  const wellKnown = new Map(rules.wellKnown ? WELL_KNOWN.map((w) => [w.domain, { kind: w.kind, name: w.name, supplierId: null } as Counterparty]) : []);
  return { byEmail, byDomain, wellKnown };
}

const labelOf = (x: string) => {
  const d = x.includes("@") ? domainOf(x) : x.replace(/^@/, "");
  const base = d.split(".")[0] ?? d;
  return base ? base.charAt(0).toUpperCase() + base.slice(1) : x;
};
const wellKnownName = (x: string) => {
  const d = (x.includes("@") ? domainOf(x) : x.replace(/^@/, "")).toLowerCase();
  return WELL_KNOWN.find((w) => d === w.domain || d.endsWith(`.${w.domain}`))?.name;
};

/** The counterparty an address belongs to: its own entry, its domain (or a parent domain), or a well-known one. */
export function counterpartyOf(email: string, index: CounterpartyIndex): Counterparty | null {
  const e = email.toLowerCase();
  const exact = index.byEmail.get(e);
  if (exact) return exact;
  const parts = domainOf(e).split(".");
  for (let i = 0; i < parts.length - 1; i++) {
    const d = parts.slice(i).join(".");
    const c = index.byDomain.get(d) ?? index.wellKnown.get(d);
    if (c) return c;
  }
  return null;
}

const quote = (s: string) => (/^[\w.@-]+$/.test(s) ? s : `"${s.replace(/"/g, "")}"`);
const chunks = <T,>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/** Gmail's date for after:/before:. */
export const gmailDay = (iso: string) => iso.slice(0, 10).replace(/-/g, "/");

/**
 * The searches one pull runs, all limited to `after`. Each is a Gmail query: only what matches is
 * listed and read, so mail that isn't the workspace's business never leaves the mailbox.
 */
export function inboxQueries(index: CounterpartyIndex, refs: string[], rules: InboxRules, after: string): string[] {
  const since = `after:${gmailDay(after)}`;
  const out: string[] = [];
  const who = [...new Set([...index.byEmail.keys(), ...index.byDomain.keys()])].filter(Boolean);
  for (const part of chunks(who, 25)) out.push(`{${part.map((w) => `from:${w} to:${w}`).join(" ")}} ${since}`);
  const wellKnown = [...index.wellKnown.keys()].filter((d) => !index.byDomain.has(d));
  for (const part of chunks(wellKnown, 25)) out.push(`{${part.map((d) => `from:${d}`).join(" ")}} ${WELL_KNOWN_FILTER} ${since}`);
  for (const part of chunks([...new Set(refs)].filter(Boolean), 30)) out.push(`{${part.map(quote).join(" ")}} ${since}`);
  if (rules.terms.length) out.push(`{${rules.terms.slice(0, 30).map(quote).join(" ")}} ${since}`);
  for (const l of rules.labels.filter((x) => x.trim()).slice(0, 5)) out.push(`label:${quote(l.trim())} ${since}`);
  out.push(`has:attachment {filename:pdf filename:xlsx filename:xls filename:csv} {${CANDIDATE_WORDS.join(" ")}} -from:me ${since}`);
  return out;
}

/** A record Sawwi knows a ref of: an email naming the ref is linked to it. */
export type RefTarget = { destination: string; recordId: string; label: string; href: string; roundId: string | null; rfqId: string | null; supplierId: string | null };

export type ThreadMatch = {
  reason: Exclude<MatchReason, "dismissed" | "manual">;
  counterparty: Counterparty | null;
  /** The record a ref or Sawwi's own thread ties it to. */
  ref: RefTarget | null;
};

/**
 * Why a thread is relevant, who it's with and what it belongs to. Sawwi's own thread, or one naming
 * a ref, belongs to that record; a known counterparty's address makes it theirs; a rule's word or
 * label makes it relevant without one; anything else the searches found is possibly relevant.
 */
export function classifyThread(messages: MailMessage[], ctx: { index: CounterpartyIndex; refs: Map<string, RefTarget>; sent: Map<string, RefTarget>; rules: InboxRules }): ThreadMatch {
  const threadId = messages[0]?.threadId ?? "";
  const people = messages.flatMap((m) => (m.outgoing ? [...m.to, ...m.cc] : [m.from]));
  const counterparty = people.map((e) => counterpartyOf(e, ctx.index)).find(Boolean) ?? null;
  const sent = ctx.sent.get(threadId);
  const withSupplier = (t: RefTarget, c: Counterparty | null) => (c ?? (t.supplierId ? { kind: "supplier" as const, name: "", supplierId: t.supplierId } : null));
  if (sent) return { reason: "thread", counterparty: withSupplier(sent, counterparty), ref: sent };
  const text = messages.map((m) => `${m.subject}\n${m.text}\n${m.attachments.map((a) => a.name).join(" ")}`).join("\n").toUpperCase();
  for (const [ref, target] of ctx.refs) if (text.includes(ref.toUpperCase())) return { reason: "ref", counterparty: withSupplier(target, counterparty), ref: target };
  if (counterparty) return { reason: "counterparty", counterparty, ref: null };
  const lower = text.toLowerCase();
  if (ctx.rules.terms.some((t) => t && lower.includes(t.toLowerCase()))) return { reason: "rule", counterparty: null, ref: null };
  return { reason: "candidate", counterparty: null, ref: null };
}

/** Cleans the rules typed in the Inbox's Rules tab. */
export function cleanRules(input: unknown, current: InboxRules = NO_RULES): InboxRules {
  if (typeof input !== "object" || input === null) return current;
  const i = input as Record<string, unknown>;
  const list = (v: unknown, max: number, ok: (s: string) => boolean) =>
    (Array.isArray(v) ? v.map(String) : String(v ?? "").split(/[,\n]+/))
      .map((s) => s.trim())
      .filter((s) => s && ok(s))
      .slice(0, max);
  const who = (s: string) => isEmail(s) || /^@?[a-z0-9.-]+\.[a-z]{2,}$/i.test(s);
  const lowerWho = (v: unknown, max: number) => list(v, max, who).map((s) => s.toLowerCase().replace(/^@/, ""));
  return {
    addresses: "addresses" in i ? list(i.addresses, 50, isEmail).map((s) => s.toLowerCase()) : current.addresses,
    domains: "domains" in i ? list(i.domains, 30, (s) => /^@?[a-z0-9.-]+\.[a-z]{2,}$/i.test(s)).map((s) => s.toLowerCase().replace(/^@/, "")) : current.domains,
    couriers: "couriers" in i ? lowerWho(i.couriers, 30) : current.couriers,
    marketplaces: "marketplaces" in i ? lowerWho(i.marketplaces, 30) : current.marketplaces,
    terms: "terms" in i ? list(i.terms, 30, (s) => s.length <= 60).map((s) => s.replace(/"/g, "")) : current.terms,
    labels: "labels" in i ? list(i.labels, 5, (s) => s.length <= 60) : current.labels,
    wellKnown: "wellKnown" in i ? i.wellKnown === true || i.wellKnown === "on" || i.wellKnown === "true" : current.wellKnown,
  };
}
