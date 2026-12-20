import type Anthropic from "@anthropic-ai/sdk";
import * as mail from "@/lib/automation/supplier-ordering/mail";
import * as orders from "@/lib/automation/supplier-ordering/orders";
import * as pricing from "@/lib/automation/supplier-ordering/pricing";
import { getSettings, OrderingError, updateSettings } from "@/lib/automation/supplier-ordering/service";
import * as store from "@/lib/automation/supplier-ordering/store";
import type { Rfq, Round } from "@/lib/automation/supplier-ordering/store";
import { proposeOrdering, type OrderingActionKind } from "./actions";
import type { ToolContext, ToolOutcome } from "./tools";

// The chat agent's supplier-ordering tools (D-118). Same three kinds as the invoice tools:
// - read: today's round, what to order, prices, the allocation, mail and drafts, download links.
// - edit: changes that stay inside Sawwi (ask for prices, pick a supplier for a line, rates, type
//   prices, check mail, write/edit/discard drafts, use prices read from an email, mark "sent it
//   myself" or undo that mark (D-117), withdraw an order's confirmation). Run at once.
// - act: anything that reaches a supplier or signs off an order (send drafts from the user's Gmail,
//   email price requests or orders from Sawwi, confirm orders, create them in Business Central
//   (D-116)). Never run by the agent: each becomes
//   a card the user confirms (actions.ts).

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object" as const, properties, required, additionalProperties: false });
const roundRef = { type: "string", description: "The round's id, or a date (YYYY-MM-DD) for that day's latest round. Leave out for the latest round." };
const supplierRef = { type: "string", description: "The supplier's name, short name or Business Central vendor no., as the tools show it." };
const supplierRefs = { type: "array", items: supplierRef, minItems: 1, maxItems: 50 };

export const ORDERING_TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: "ordering_overview",
    description:
      "Supplier ordering: a round (today's latest by default) with its step, what's left to order, each supplier's price request (sent or not and how, replied, lines priced), drafts waiting in Approve and send, confirmed orders, and the page link. Start here for anything about supplier orders, price requests or suppliers' replies.",
    input_schema: obj({ round: roundRef }),
  },
  {
    name: "ordering_needs",
    description: "Step 1, What to order: each item and location with needed, in stock, invoiced on the way, open POs, ordered earlier today and left to order. Optional search on item no., code or description.",
    input_schema: obj({ round: roundRef, search: { type: "string" } }),
  },
  {
    name: "ordering_prices",
    description: "Step 2: every price-request line with each supplier's quote (price, currency, quantity they can supply, MOQ, valid until, how it came in), plus notes (part supply, other currency, MOQ, expired).",
    input_schema: obj({ round: roundRef, search: { type: "string" } }),
  },
  {
    name: "ordering_allocation",
    description:
      "Steps 3 and 4: which supplier gets each line (lowest valid price in the workspace currency, splits, flags), the orders that makes (one per supplier and location) with their confirmation and sent state, exchange rates missing, and lines nobody is ordering today.",
    input_schema: obj({ round: roundRef }),
  },
  {
    name: "ordering_mail",
    description:
      "Supplier email for a round: whether this user's Gmail is connected, every draft (id, kind, supplier, to, subject, status, who sent it), and this user's recent threads with each supplier, including prices read from an email that still wait for 'Use these prices'.",
    input_schema: obj({ round: roundRef, supplier: supplierRef }),
  },
  {
    name: "ordering_download_link",
    description: "A link to a supplier-ordering Excel file: needs (step 1), prices, allocation, orders, bc (the Business Central PO workbook), one supplier's price-request sheet (rfq), or one confirmed order's sheet (po).",
    input_schema: obj({ round: roundRef, file: { type: "string", enum: ["needs", "prices", "allocation", "orders", "bc", "rfq", "po"] }, supplier: supplierRef, location: { type: "string" } }, ["file"]),
  },
  {
    name: "ordering_ask_for_prices",
    description: "Edit: freeze the round's lines to order and make a price request for every active supplier (step 2). Sends nothing.",
    input_schema: obj({ round: roundRef }),
  },
  {
    name: "ordering_choose_supplier",
    description: "Edit (step 3): send one line to a chosen supplier, take it out of today's order (choice none), or put it back on the lowest price (choice lowest). Withdraws the confirmation of any order it changes.",
    input_schema: obj({ round: roundRef, line: { type: "integer", minimum: 1 }, choice: { type: "string", enum: ["supplier", "none", "lowest"] }, supplier: supplierRef, reason: { type: "string" } }, ["line", "choice"]),
  },
  {
    name: "ordering_move_supplier_lines",
    description: "Edit (step 3): move every line now going to one supplier to another (where the other priced them). Withdraws the confirmation of orders it changes.",
    input_schema: obj({ round: roundRef, from: supplierRef, to: supplierRef, reason: { type: "string" } }, ["from", "to"]),
  },
  {
    name: "ordering_set_rate",
    description: "Edit: set an exchange rate into the workspace currency (e.g. USD 3.75 means 1 USD = 3.75 SAR), used to compare quotes in other currencies.",
    input_schema: obj({ currency: { type: "string" }, rate: { type: "number", exclusiveMinimum: 0 } }, ["currency", "rate"]),
  },
  {
    name: "ordering_type_prices",
    description: "Edit: record prices a supplier gave (by phone, chat or in a document you were shown by the user) against price-request line numbers. Only prices the user gave you; never invent them.",
    input_schema: obj(
      {
        round: roundRef,
        supplier: supplierRef,
        prices: {
          type: "array",
          minItems: 1,
          maxItems: 200,
          items: obj({ line: { type: "integer", minimum: 1 }, unit_price: { type: "number", minimum: 0 }, currency: { type: "string" }, qty: { type: "number" }, moq: { type: "number" }, valid_until: { type: "string" }, remarks: { type: "string" } }, ["line", "unit_price"]),
        },
      },
      ["supplier", "prices"],
    ),
  },
  {
    name: "ordering_check_mail",
    description: "Edit: look in this user's own Gmail for the round's suppliers' replies. Returned sheets attached to replies are read in; prices written in an email are read by AI and wait for the user to use them.",
    input_schema: obj({ round: roundRef }),
  },
  {
    name: "ordering_use_email_prices",
    description: "Edit: use the prices AI read from one supplier email (the message id from ordering_mail), after the user has checked them and asked you to.",
    input_schema: obj({ message_id: { type: "string" } }, ["message_id"]),
  },
  {
    name: "ordering_draft_emails",
    description:
      "Edit: write drafts into Approve and send. kind rfq = price requests not sent yet; follow_up = reminders to suppliers who haven't priced every line; order = emails for confirmed orders not sent yet. Each carries its supplier's sheet. Sends nothing.",
    input_schema: obj({ round: roundRef, kind: { type: "string", enum: ["rfq", "follow_up", "order"] } }, ["kind"]),
  },
  {
    name: "ordering_draft_reply",
    description: "Edit: write a reply draft to one supplier email (message id from ordering_mail), into Approve and send. Sends nothing.",
    input_schema: obj({ message_id: { type: "string" } }, ["message_id"]),
  },
  {
    name: "ordering_edit_draft",
    description: "Edit: change a draft's recipients, subject or text before it's approved. Give only what changes.",
    input_schema: obj({ draft: { type: "string", description: "The draft id from ordering_mail." }, to: { type: "string", description: "Comma-separated addresses." }, subject: { type: "string" }, body: { type: "string" } }, ["draft"]),
  },
  {
    name: "ordering_discard_draft",
    description: "Edit: discard a draft that hasn't been sent.",
    input_schema: obj({ draft: { type: "string" } }, ["draft"]),
  },
  {
    name: "ordering_mark_sent_myself",
    description: "Edit: record that the user sent a supplier's price request (or one confirmed order's sheet, with location) from their own mailbox. Only when the user says they did.",
    input_schema: obj({ round: roundRef, supplier: supplierRef, what: { type: "string", enum: ["price_request", "order"] }, location: { type: "string" } }, ["supplier", "what"]),
  },
  {
    name: "ordering_undo_sent",
    description:
      "Edit: undo a 'Sent it myself' mark made by mistake, on a supplier's price request or on one confirmed order (with location), putting it back to not sent. Only a mark made by hand, and only while nothing has come back from that supplier; the tool says why when it can't. It never undoes an email Sawwi sent.",
    input_schema: obj({ round: roundRef, supplier: supplierRef, what: { type: "string", enum: ["price_request", "order"] }, location: { type: "string" } }, ["supplier", "what"]),
  },
  {
    name: "ordering_withdraw_order",
    description: "Edit: withdraw the confirmation of one supplier's order (at a location), so it can be changed and confirmed again.",
    input_schema: obj({ round: roundRef, supplier: supplierRef, location: { type: "string" } }, ["supplier"]),
  },
  {
    name: "ordering_propose",
    description:
      "Ask the user to confirm something that reaches a supplier or signs off orders; you can't run these yourself. send_drafts: approve and send drafts (ids from ordering_mail) from the user's own Gmail. email_price_requests: email suppliers' price requests from Sawwi (replies go to the user). email_orders: email confirmed orders from Sawwi. confirm_orders: confirm the orders for the named suppliers (all orders when none named). create_in_business_central: create the confirmed orders (for the named suppliers, or all) as purchase orders in Business Central; anything Business Central would refuse is named and left out. The user sees a card and a Confirm button; say what it will do and wait.",
    input_schema: obj({ round: roundRef, action: { type: "string", enum: ["send_drafts", "email_price_requests", "email_orders", "confirm_orders", "create_in_business_central"] }, drafts: { type: "array", items: { type: "string" }, maxItems: 50 }, suppliers: supplierRefs }, ["action"]),
  },
];

export const ORDERING_EDITS = new Set([
  "ordering_ask_for_prices",
  "ordering_choose_supplier",
  "ordering_move_supplier_lines",
  "ordering_set_rate",
  "ordering_type_prices",
  "ordering_check_mail",
  "ordering_use_email_prices",
  "ordering_draft_emails",
  "ordering_draft_reply",
  "ordering_edit_draft",
  "ordering_discard_draft",
  "ordering_mark_sent_myself",
  "ordering_undo_sent",
  "ordering_withdraw_order",
  "ordering_propose",
]);

export const isOrderingTool = (name: string) => name.startsWith("ordering_");

// ─── Lookups ───────────────────────────────────────────────────────────────

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9؀-ۿ]+/g, " ").trim();

export async function findRound(orgKey: string, ref: string): Promise<Round> {
  const r = ref.trim();
  const round = !r
    ? await store.latestRound(orgKey)
    : /^\d{4}-\d{2}-\d{2}$/.test(r)
      ? await (async () => {
          const day = (await store.listRounds(orgKey, 60)).filter((x) => x.roundDate === r).sort((a, b) => b.seq - a.seq)[0];
          return day ? store.getRound(orgKey, day.id) : undefined;
        })()
      : await store.getRound(orgKey, r);
  if (!round) throw new OrderingError(r ? `There's no supplier-ordering round for ${r}.` : "There's no supplier-ordering round yet. Pull open sales orders or upload the sleeping orders file on the Supplier ordering page.");
  return round;
}

export async function findRfq(orgKey: string, round: Round, ref: string): Promise<Rfq> {
  const rfqs = await store.listRfqs(orgKey, round.id);
  if (!rfqs.length) throw new OrderingError("Prices haven't been asked for in this round yet.");
  const n = norm(ref);
  const exact = rfqs.filter((r) => [r.vendorNo, r.name, r.shortName, r.id].some((x) => norm(x) === n));
  const loose = exact.length ? exact : rfqs.filter((r) => norm(r.name).includes(n) || norm(r.shortName).includes(n));
  if (loose.length === 1) return loose[0];
  if (loose.length > 1) throw new OrderingError(`"${ref}" could be ${loose.map((r) => `${r.name} (${r.vendorNo})`).join(" or ")}. Say which.`);
  throw new OrderingError(`No supplier in this round matches "${ref}". The round has ${rfqs.map((r) => `${r.name} (${r.vendorNo})`).join(", ")}.`);
}

const page = (round: Round, step?: "prices" | "pick" | "orders") => `/automation/supplier-ordering?round=${round.id}${step ? `&step=${step}` : ""}`;
const download = (q: string) => `/api/automation/supplier-ordering/export?${q}`;

function rfqState(r: Rfq, priced: number, lines: number) {
  return {
    supplier: r.name,
    vendor_no: r.vendorNo,
    emails: r.emails.length ? r.emails : "none on file",
    currency: r.currency,
    sent: r.sentAt ? { at: r.sentAt, how: r.sentVia === "email" ? "emailed (from Sawwi or the user's Gmail)" : "marked 'Sent it myself'" } : "not sent",
    replied: r.repliedAt ? { at: r.repliedAt, how: r.replySource === "sheet" ? `returned sheet ${r.replyFile ?? ""}`.trim() : "prices typed in" } : "no reply yet",
    lines_priced: `${priced} of ${lines}`,
  };
}

const bcState = (erp: store.Confirmation["erp"]) =>
  !erp ? "not created" : erp.status === "created" ? { po_number: erp.poNumber, company: erp.company, link: erp.link, at: erp.pushedAt } : erp.status === "failed" ? { failed: erp.error } : "being created";

async function groupFor(orgKey: string, round: Round, supplier: string, location: string) {
  const rfq = await findRfq(orgKey, round, supplier);
  const view = await orders.allocationView(orgKey, round);
  const mine = view.groups.filter((g) => g.rfqId === rfq.id && (!location || norm(g.location) === norm(location)));
  if (!mine.length) throw new OrderingError(`${rfq.name} has no order${location ? ` for ${location}` : ""} in this round.`);
  if (mine.length > 1) throw new OrderingError(`${rfq.name} has orders for ${mine.map((g) => g.location || "no location").join(" and ")}. Say which location.`);
  return { rfq, group: mine[0], view };
}

// ─── Running a tool ────────────────────────────────────────────────────────

export async function runOrderingTool(ctx: ToolContext, name: string, input: Record<string, unknown>): Promise<ToolOutcome> {
  const s = (k: string) => (typeof input[k] === "string" ? (input[k] as string).trim() : "");
  const list = (k: string) => (Array.isArray(input[k]) ? (input[k] as unknown[]).filter((x): x is string => typeof x === "string") : []);
  const round = name === "ordering_set_rate" || name === "ordering_use_email_prices" || name === "ordering_draft_reply" || name === "ordering_edit_draft" || name === "ordering_discard_draft" ? undefined : await findRound(ctx.orgKey, s("round"));
  const drafter = { name: ctx.userName ?? "", workspace: ctx.workspaceName ?? "", userId: ctx.userId };

  switch (name) {
    case "ordering_overview": {
      const r = round!;
      const left = r.result.lines.filter((l) => l.toOrder > 0);
      const base = {
        round: { id: r.id, date: r.roundDate, number: r.seq, demand_from: r.demandFile, updated: r.updatedAt, page: page(r) },
        to_order: { lines: left.length, units: left.reduce((n, l) => n + l.toOrder, 0), of_lines_needed: r.result.lines.length },
      };
      if (!r.rfq) return { summary: `Looked at the ${r.roundDate} round`, result: { ...base, step: "1 What to order: prices not asked for yet", next: "Ask for prices (ordering_ask_for_prices) when the lines look right." } };
      const [view, drafts, confirmations] = await Promise.all([pricing.pricingView(ctx.orgKey, r), store.listDrafts(ctx.orgKey, r.id), store.listConfirmations(ctx.orgKey, r.id)]);
      const lines = r.rfq.lines.length;
      const step = confirmations.length ? "4 Send orders" : view.rfqs.some((x) => x.quotes.length) ? "3 Pick suppliers (replies are coming in)" : "2 Ask for prices";
      return {
        summary: `Looked at the ${r.roundDate} round`,
        result: {
          ...base,
          step,
          lines_asked: lines,
          left_out_not_erp_items: r.rfq.leftOut.length,
          price_requests: view.rfqs.map((x) => rfqState(x, x.quotes.length, lines)),
          drafts_waiting_for_approval: drafts.filter((d) => d.status === "draft").map((d) => ({ id: d.id, kind: d.kind, to: d.to, subject: d.subject })),
          drafts_failed: drafts.filter((d) => d.status === "failed").map((d) => ({ id: d.id, subject: d.subject, error: d.error })),
          confirmed_orders: confirmations.map((c) => ({ po_ref: c.poRef, supplier: view.rfqs.find((x) => x.id === c.rfqId)?.name, location: c.location, value: `${c.currency} ${c.value.toFixed(2)}`, sent: c.sentAt ? (c.sentVia === "email" ? "emailed" : "marked 'Sent it myself'") : "not sent", in_business_central: bcState(c.erp) })),
          pages: { prices: page(r, "prices"), pick: page(r, "pick"), orders: page(r, "orders") },
        },
      };
    }
    case "ordering_needs": {
      const r = round!;
      const q = norm(s("search"));
      const rows = r.result.lines
        .filter((l) => !q || [l.itemNo, l.code, l.description].some((x) => norm(x).includes(q)))
        .map((l) => ({ item: l.itemNo || null, code: l.code, description: l.description.slice(0, 80), location: l.location, needed: l.needed, in_stock: l.inStock, invoiced_on_the_way: l.invoiced, open_po: l.openPo, ordered_earlier_today: l.orderedToday, to_order: l.toOrder, matched_by: l.matchedBy }));
      return { summary: `Listed ${rows.length} line${rows.length === 1 ? "" : "s"} to order`, result: { count: rows.length, lines: rows.slice(0, 150), truncated: rows.length > 150, download: download(`round=${r.id}&step=needs`) } };
    }
    case "ordering_prices": {
      const r = round!;
      if (!r.rfq) return { summary: "No prices yet", result: { error: "Prices haven't been asked for in this round yet." } };
      const view = await pricing.pricingView(ctx.orgKey, r);
      const q = norm(s("search"));
      const lines = r.rfq.lines
        .filter((l) => !q || [l.itemNo, l.gtin, l.description].some((x) => norm(x).includes(q)))
        .map((l) => ({
          line: l.no,
          item: l.itemNo,
          description: l.description.slice(0, 80),
          location: l.location,
          qty: l.qty,
          quotes: view.rfqs.flatMap((x) => {
            const quote = x.quotes.find((qq) => qq.lineNo === l.no);
            return quote ? [{ supplier: x.name, price: quote.unitPrice, currency: quote.currency, can_supply: quote.qty ?? "all", moq: quote.moq, valid_until: quote.validUntil, from: quote.source, remarks: quote.remarks || undefined }] : [];
          }),
        }));
      return { summary: `Looked at prices for ${lines.length} line${lines.length === 1 ? "" : "s"}`, result: { lines: lines.slice(0, 150), truncated: lines.length > 150, notes: view.notes.map((n) => n.text).slice(0, 40), download: download(`round=${r.id}&step=prices`) } };
    }
    case "ordering_allocation": {
      const r = round!;
      if (!r.rfq) return { summary: "No prices yet", result: { error: "Prices haven't been asked for in this round yet." } };
      const v = await orders.allocationView(ctx.orgKey, r);
      const sup = new Map(v.suppliers.map((x) => [x.rfqId, x.name]));
      return {
        summary: "Looked at who gets each line",
        result: {
          currency: v.currency,
          rates: v.rates,
          missing_rates: v.missingRates,
          lines: v.allocations.slice(0, 150).map((a) => ({
            line: a.line.no,
            item: a.line.itemNo,
            location: a.line.location,
            qty: a.line.qty,
            going_to: a.picks.map((p) => `${sup.get(p.rfqId)}: ${p.qty} at ${p.currency} ${p.unitPrice}${p.currency !== v.currency ? ` (${v.currency} ${p.unitLocal.toFixed(2)})` : ""}${p.reason === "manual" ? ", chosen by hand" : ""}`),
            short: a.short || undefined,
            flags: a.flags.length ? a.flags : undefined,
          })),
          orders: v.groups.map((g) => ({ supplier: g.name, vendor_no: g.vendorNo, location: g.location || "no location", lines: g.lines.length, units: g.units, value: `${g.currency} ${g.value.toFixed(2)}`, po_ref: g.poRef, confirmed: g.confirmation ? (g.confirmation.current ? "yes" : "changed since it was confirmed: confirm again") : "no", sent: g.confirmation?.sentAt ? (g.confirmation.sentVia === "email" ? "emailed" : "marked 'Sent it myself'") : "not sent", in_business_central: bcState(g.confirmation?.erp ?? null), sheet: g.fileName })),
          not_ordered_today: v.carried.map((c) => ({ line: c.line.no, item: c.line.itemNo, qty: c.qty, why: c.why })),
          bc_workbook_downloaded: v.bcExportedAt,
          pages: { pick: page(r, "pick"), orders: page(r, "orders") },
        },
      };
    }
    case "ordering_mail": {
      const r = round!;
      const v = await mail.mailView(ctx.orgKey, r, ctx.userId);
      const only = s("supplier") ? (await findRfq(ctx.orgKey, r, s("supplier"))).id : null;
      return {
        summary: "Looked at supplier email",
        result: {
          your_mailbox: v.source ? v.source.address : "not connected: connect your own Gmail in Settings → Connections",
          drafts: v.drafts.filter((d) => !only || d.rfqId === only).map((d) => ({ id: d.id, kind: d.kind, supplier: d.supplier, to: d.to, subject: d.subject, body: d.body.slice(0, 1500), attachment: d.attachment?.name ?? null, status: d.status, error: d.error, sent: d.sentAt ? `by ${d.sentBy || "a teammate"} from ${d.sentFrom ?? "their mailbox"} at ${d.sentAt}` : null })),
          threads: v.suppliers
            .filter((x) => !only || x.rfqId === only)
            .map((x) => ({
              supplier: x.name,
              threads: x.threads.slice(0, 4).map((t) => ({
                subject: t.subject,
                this_round: t.inRound,
                messages: t.messages.slice(-4).map((m) => ({
                  message_id: m.messageId,
                  from: m.outgoing ? "you" : m.fromName || m.from,
                  at: m.sentAt,
                  text: m.body.slice(0, 1200),
                  attachments: m.attachments.map((a) => a.name),
                  sheets_read: m.results ?? undefined,
                  prices_read_by_ai: m.ai?.status === "read" ? { prices: m.ai.quotes.length, used: Boolean(m.ai.appliedAt) } : undefined,
                })),
              })),
            })),
        },
      };
    }
    case "ordering_download_link": {
      const r = round!;
      const file = s("file");
      if (file === "rfq") return { summary: "Made a download link", result: { url: download(`rfq=${(await findRfq(ctx.orgKey, r, s("supplier"))).id}&step=rfq`) } };
      if (file === "po") {
        const { group } = await groupFor(ctx.orgKey, r, s("supplier"), s("location"));
        if (!group.confirmation) return { summary: "Not confirmed yet", result: { error: "That order isn't confirmed yet; confirm it first." } };
        return { summary: "Made a download link", result: { url: download(`order=${group.confirmation.id}&step=po`) } };
      }
      return { summary: "Made a download link", result: { url: download(`round=${r.id}&step=${file}`) } };
    }
    case "ordering_ask_for_prices": {
      const out = await pricing.askForPrices(ctx.orgKey, round!.id);
      return { changed: true, summary: `Made ${out.rfqs.length} price request${out.rfqs.length === 1 ? "" : "s"}`, result: { price_requests: out.rfqs.map((x) => x.name), lines: out.round.rfq?.lines.length, page: page(round!, "prices") } };
    }
    case "ordering_choose_supplier": {
      const choice = s("choice");
      const rfqId = choice === "supplier" ? (await findRfq(ctx.orgKey, round!, s("supplier"))).id : choice === "none" ? null : undefined;
      await orders.chooseSupplier(ctx.orgKey, round!.id, Number(input.line), rfqId, s("reason") || "Asked in chat", ctx.userId);
      return { changed: true, summary: `Line ${input.line}: ${choice === "supplier" ? s("supplier") : choice === "none" ? "not ordered today" : "back to the lowest price"}`, result: { ok: true, page: page(round!, "pick") } };
    }
    case "ordering_move_supplier_lines": {
      const [from, to] = [await findRfq(ctx.orgKey, round!, s("from")), await findRfq(ctx.orgKey, round!, s("to"))];
      const out = await orders.moveSupplierLines(ctx.orgKey, round!.id, from.id, to.id, s("reason") || "Asked in chat", ctx.userId);
      return { changed: true, summary: `Moved ${out.moved} line${out.moved === 1 ? "" : "s"} from ${from.name} to ${to.name}`, result: out };
    }
    case "ordering_set_rate": {
      const ccy = s("currency").toUpperCase();
      const now = await getSettings(ctx.orgKey);
      const rates = Object.fromEntries(Object.entries({ ...now.fxRates, [ccy]: Number(input.rate) }).map(([k, v]) => [k, String(v)]));
      await updateSettings(ctx.orgKey, { fxRates: rates });
      return { changed: true, summary: `Set 1 ${ccy} = ${input.rate} ${now.currency}`, result: { ok: true } };
    }
    case "ordering_type_prices": {
      const rfq = await findRfq(ctx.orgKey, round!, s("supplier"));
      const rows = (Array.isArray(input.prices) ? (input.prices as Record<string, unknown>[]) : []).map((p) => ({ lineNo: p.line, unitPrice: p.unit_price, currency: p.currency ?? rfq.currency, qty: p.qty, moq: p.moq, validUntil: p.valid_until, remarks: p.remarks }));
      await pricing.saveQuotes(ctx.orgKey, rfq.id, rows);
      return { changed: true, summary: `Recorded ${rows.length} price${rows.length === 1 ? "" : "s"} for ${rfq.name}`, result: { ok: true } };
    }
    case "ordering_check_mail": {
      const out = await mail.syncMail(ctx.orgKey, round!.id, ctx.userId);
      return { changed: true, summary: `Checked mail: ${out.newMessages} new message${out.newMessages === 1 ? "" : "s"}`, result: out };
    }
    case "ordering_use_email_prices": {
      const n = await mail.useEmailPrices(ctx.orgKey, s("message_id"), ctx.userId);
      return { changed: true, summary: `Used ${n} price${n === 1 ? "" : "s"} from the email`, result: { used: n } };
    }
    case "ordering_draft_emails": {
      const kind = s("kind");
      const out = kind === "rfq" ? await mail.draftPriceRequests(ctx.orgKey, round!.id, drafter) : kind === "order" ? await mail.draftOrders(ctx.orgKey, round!.id, drafter) : await mail.draftFollowUps(ctx.orgKey, round!.id, drafter);
      return { changed: true, summary: `Drafted ${out.drafted} email${out.drafted === 1 ? "" : "s"}`, result: { drafted: out.drafted, no_email_on_file: "noEmail" in out ? out.noEmail : [], next: "They wait in Approve and send; nothing was sent." } };
    }
    case "ordering_draft_reply": {
      const d = await mail.draftReply(ctx.orgKey, s("message_id"), drafter);
      return { changed: true, summary: "Drafted a reply", result: { draft: d.id, to: d.to, subject: d.subject, body: d.body } };
    }
    case "ordering_edit_draft": {
      const d = await store.getDraft(ctx.orgKey, s("draft"));
      if (!d) throw new OrderingError("That draft no longer exists.");
      await mail.editDraft(ctx.orgKey, d.id, { to: s("to") || d.to.join(", "), subject: s("subject") || d.subject, body: s("body") || d.body });
      return { changed: true, summary: "Edited the draft", result: { ok: true } };
    }
    case "ordering_discard_draft": {
      await mail.discardDraft(ctx.orgKey, s("draft"));
      return { changed: true, summary: "Discarded the draft", result: { ok: true } };
    }
    case "ordering_mark_sent_myself": {
      if (s("what") === "order") {
        const { rfq, group } = await groupFor(ctx.orgKey, round!, s("supplier"), s("location"));
        if (!group.confirmation) throw new OrderingError(`${rfq.name}'s order isn't confirmed yet.`);
        await orders.markOrderSent(ctx.orgKey, group.confirmation.id);
        return { changed: true, summary: `Marked ${rfq.name}'s order as sent by you`, result: { ok: true } };
      }
      const rfq = await findRfq(ctx.orgKey, round!, s("supplier"));
      await pricing.markSent(ctx.orgKey, rfq.id);
      return { changed: true, summary: `Marked ${rfq.name}'s price request as sent by you`, result: { ok: true } };
    }
    case "ordering_undo_sent": {
      if (s("what") === "order") {
        const { rfq, group } = await groupFor(ctx.orgKey, round!, s("supplier"), s("location"));
        if (!group.confirmation) throw new OrderingError(`${rfq.name}'s order isn't confirmed.`);
        await orders.undoOrderSent(ctx.orgKey, group.confirmation.id);
        return { changed: true, summary: `${rfq.name}'s order is back to not sent`, result: { ok: true, page: page(round!, "orders") } };
      }
      const rfq = await findRfq(ctx.orgKey, round!, s("supplier"));
      await pricing.undoSent(ctx.orgKey, rfq.id);
      return { changed: true, summary: `${rfq.name}'s price request is back to not sent`, result: { ok: true, page: page(round!, "prices") } };
    }
    case "ordering_withdraw_order": {
      const { rfq, group } = await groupFor(ctx.orgKey, round!, s("supplier"), s("location"));
      if (!group.confirmation) throw new OrderingError(`${rfq.name}'s order isn't confirmed.`);
      await orders.withdraw(ctx.orgKey, group.confirmation.id);
      return { changed: true, summary: `Withdrew ${rfq.name}'s confirmation`, result: { ok: true } };
    }
    case "ordering_propose": {
      const kind = s("action") as OrderingActionKind;
      const suppliers = await Promise.all(list("suppliers").map((x) => findRfq(ctx.orgKey, round!, x)));
      const proposal = await proposeOrdering(ctx.orgKey, ctx.userId, kind, round!, { drafts: list("drafts"), rfqIds: suppliers.map((x) => x.id) });
      return {
        proposal,
        summary: `Asked you to confirm: ${proposal.title}`,
        result: { status: "waiting for the user to click Confirm on the card", action: proposal.title, items: proposal.invoices.map((i) => i.label) },
      };
    }
    default:
      return { summary: `Unknown tool ${name}`, result: { error: `There's no tool called ${name}.` } };
  }
}
