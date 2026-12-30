import type { ParsedDemand } from "@/lib/automation/supplier-ordering/demand";
import type { NettingResult } from "@/lib/automation/supplier-ordering/netting";
import { getSettings as orderingSettings } from "@/lib/automation/supplier-ordering/service";
import { getDb } from "@/lib/db";
import { demoConnectionId } from "@/lib/connectors/mock";
import { DEMO_ORG_KEY, isDemoOrg } from "@/lib/demo/demo";
import type { ReconResult } from "@/lib/recon/match";
import { getTemplate } from "@/lib/templates/catalog";
import { addDays, today } from "./range";

// Sample activity for the demo workspace's Dashboard and Reports (D-125). The demo store starts empty
// each day (D-32) and the sample buttons add today's records only, so the visitor can fill the store
// with 90 days of invented history: reconciliation runs, purchase invoices, ordering rounds, COD
// remittances, settlements and Inbox email. Written into the real stores (ids start "hist-"), so every
// chart, drill-down, link and report reads them exactly as it reads real work. Demo only; the
// daily reset wipes it with everything else. Deterministic, so the same day shows the same numbers.

export const HISTORY_DAYS = 90;
const PREFIX = "hist-";

/** A small seeded random generator (mulberry32), so the history is the same on every fill. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export async function hasDemoActivity(orgKey: string): Promise<boolean> {
  const r = await getDb().get<{ n: number }>("SELECT COUNT(*) AS n FROM purchase_invoices WHERE org_key = ? AND id LIKE ?", orgKey, `${PREFIX}%`);
  return Number(r?.n ?? 0) > 0;
}

/** Fills the demo store with the sample history; nothing happens outside the demo or when it's already there. */
export async function seedDemoActivity(orgKey: string, now = Date.now()): Promise<{ added: boolean }> {
  if (!isDemoOrg(orgKey) || orgKey !== DEMO_ORG_KEY) return { added: false };
  if (await hasDemoActivity(orgKey)) return { added: false };
  const end = today(now);
  const rand = rng(Number(end.replace(/-/g, "")));
  const pickOf = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
  const between = (a: number, b: number) => a + rand() * (b - a);
  const dayAgo = (n: number) => addDays(end, -n);
  const at = (d: string, h = 9) => `${d}T${String(h).padStart(2, "0")}:${String(Math.floor(rand() * 60)).padStart(2, "0")}:00.000Z`;
  const db = getDb();
  // Supplier orders are valued in the workspace's ordering currency, so the history uses it too.
  const lcy = ((await orderingSettings(orgKey).catch(() => null))?.currency || "AED").replace(/[^A-Z]/g, "").slice(0, 3) || "AED";

  await db.tx(async (t) => {
    // ── Reconciliation runs ──
    const templates = ["mkt-settlement-vs-sales", "web-orders-vs-gateway", "b2b-cash-application", "p2p-supplier-statement", "bank-payouts"].map((id) => getTemplate(id)).filter((x) => x !== undefined);
    for (let n = 0; n < 30; n++) {
      const tpl = templates[n % templates.length];
      const d = dayAgo(Math.floor((n / 30) * HISTORY_DAYS) + Math.floor(rand() * 3));
      const id = `${PREFIX}run-${n}`;
      const leftRows = Math.round(between(180, 1400));
      const rate = between(0.9, 0.995);
      const checks = tpl.checks.slice(0, 4).map((c, k) => {
        const count = rand() < 0.2 ? 0 : Math.round(between(1, 14) / (k + 1));
        return { id: c.id, label: c.label, description: c.description, status: "done" as const, count, value: r2(count * between(80, 900)) };
      });
      const exceptions = checks.flatMap((c) => Array.from({ length: c.count }, (_, i) => ({ check: c.id, link: 0, key: `${c.id.slice(0, 3).toUpperCase()}-${10000 + n * 50 + i}`, leftValue: r2(between(100, 2000)), rightValue: r2(between(100, 2000)), diff: r2(c.value / Math.max(1, c.count)), value: r2(c.value / Math.max(1, c.count)) })));
      const result: ReconResult = {
        templateId: tpl.id,
        asOf: d,
        currency: "AED",
        links: [{ left: tpl.links[0].left, right: tpl.links[0].right, leftRows, rightRows: Math.round(leftRows * between(0.95, 1.05)), matchedLeft: Math.round(leftRows * rate), matchedRight: Math.round(leftRows * rate), groups: Math.round(leftRows * rate), withinTolerance: 0, dateGaps: 0 }],
        checks,
        exceptions,
        totals: { exceptions: exceptions.length, value: r2(checks.reduce((s, c) => s + c.value, 0)) },
      };
      await t.run("INSERT INTO runs (id, org_key, template_id, status, created_at) VALUES (?, ?, ?, 'done', ?) ON CONFLICT DO NOTHING", id, orgKey, tpl.id, at(d, 8));
      await t.run("INSERT INTO run_results (run_id, result_json, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING", id, JSON.stringify(result), at(d, 10));
    }

    // ── Purchase invoices ──
    const suppliers = [
      { name: "Gulf Lighting Trading LLC", no: "V0010", trn: "100234567800003" },
      { name: "Cool Breeze Air Conditioning", no: "V0020", trn: "100398765400003" },
      { name: "Al Noor Electrical Supplies", no: "V0030", trn: "100456789100003" },
      { name: "Desert Light Wholesale", no: "V0040", trn: "100567891200003" },
      { name: "Emirates Fans & Fittings", no: "V0050", trn: "100678912300003" },
      { name: "First Up Packaging", no: "V0060", trn: "100789123400003" },
    ];
    const methods = ["text", "text", "text", "ocr", "zatca_qr"];
    for (let n = 0; n < 48; n++) {
      const s = suppliers[Math.floor(rand() ** 1.6 * suppliers.length)];
      const age = Math.floor(rand() * HISTORY_DAYS);
      const d = dayAgo(age);
      const net = r2(between(400, 18000));
      const vat = r2(net * 0.05);
      const status = age < 6 ? pickOf(["needs_review", "ready", "failed", "needs_review"]) : age < 15 ? pickOf(["ready", "approved", "pushed", "needs_review"]) : pickOf(["pushed", "pushed", "pushed", "approved"]);
      const ai = rand() < 0.18;
      const number = `INV-${d.slice(2, 4)}${d.slice(5, 7)}-${1000 + n}`;
      const draft = { supplierName: s.name, supplierTrn: s.trn, invoiceNumber: status === "failed" ? "" : number, invoiceDate: d, dueDate: addDays(d, 30), currency: "AED", poNumber: "", subtotal: status === "failed" ? null : net, vat: status === "failed" ? null : vat, total: status === "failed" ? null : r2(net + vat), vendorNo: s.no, vendorName: s.name, lines: [] };
      const source = { method: pickOf(methods), pages: 1, checks: [], ...(ai ? { ai: { model: "claude-sonnet-5-5", reasons: ["Totals didn't add up on the text layer"], used: "ai", conflicts: [], notes: "", at: at(d) } } : {}) };
      const erp = status === "pushed" ? { connectionId: "demo-bc", company: "Demo Trading", id: `${PREFIX}${n}`, number: `PI-${20400 + n}`, erpTotal: r2(net + vat), pushedBy: "demo", pushedAt: at(addDays(d, 2), 11) } : null;
      const failure = status === "failed" ? { stage: "read", message: "The PDF is a photo too blurred to read.", at: at(d), attempts: 1 } : null;
      await t.run(
        `INSERT INTO purchase_invoices (id, org_key, file_name, file_hash, stored_path, issuer_key, status, draft_json, source_json, erp_json, failure_json, approved_at, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?) ON CONFLICT DO NOTHING`,
        `${PREFIX}inv-${n}`, orgKey, `${number}.pdf`, `${PREFIX}hash-${n}`, s.trn, status, JSON.stringify(draft), JSON.stringify(source), erp ? JSON.stringify(erp) : null, failure ? JSON.stringify(failure) : null, status === "approved" || status === "pushed" ? at(addDays(d, 1)) : null, at(d), at(d),
      );
    }

    // ── Supplier ordering, in the workspace's ordering currency (orders are valued in it) ──
    const vendors = suppliers.slice(0, 5);
    for (const [k, v] of vendors.entries()) {
      await t.run(`INSERT INTO ordering_suppliers (id, org_key, vendor_no, name, short_name, emails, currency, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, '${lcy}', TRUE, ?, ?) ON CONFLICT DO NOTHING`, `${PREFIX}sup-${k}`, orgKey, v.no, v.name, v.name.split(" ")[0], `orders@${v.name.split(" ")[0].toLowerCase()}.example`, at(dayAgo(HISTORY_DAYS)), at(dayAgo(HISTORY_DAYS)));
    }
    const items = [
      ["LED-40", "LED panel 40W 60x60"],
      ["FAN-1200", "Ceiling fan 1200mm"],
      ["SPOT-7", "Spotlight 7W warm"],
      ["TUBE-18", "LED tube 18W 120cm"],
      ["DRV-60", "LED driver 60W"],
      ["SW-2G", "Wall switch 2 gang"],
    ];
    const basePrice = [42, 165, 9.5, 11, 28, 14];
    for (let n = 0; n < 12; n++) {
      const d = dayAgo(Math.floor((n / 12) * HISTORY_DAYS) + 2);
      const roundId = `${PREFIX}round-${n}`;
      const lines = items.map(([itemNo, description], i) => ({ no: i + 1, key: `${itemNo}|DXB`, itemNo, gtin: "", description, location: i % 3 === 2 ? "AUH" : "DXB", qty: Math.round(between(20, 200)) }));
      // The supplier ordering page opens the latest round, so its demand and netting must be whole.
      const demand: ParsedDemand = {
        lines: lines.map((l) => ({ code: l.itemNo, description: l.description, location: l.location, qty: l.qty, onHand: null, rows: 1 })),
        rows: lines.length,
        skipped: 0,
        columns: { item: "Item No.", qty: "Quantity", location: "Location", onHand: null, description: "Description" },
      };
      const result: NettingResult = {
        lines: lines.map((l) => ({ key: l.key, itemNo: l.itemNo, code: l.itemNo, description: l.description, location: l.location, matchedBy: "item", needed: l.qty, inStock: 0, invoiced: 0, openPo: 0, orderedToday: 0, toOrder: l.qty, demandRows: 1, pos: [], invoices: [] })),
        unlocated: { openPo: 0, invoiced: 0 },
        tooOld: { poLines: 0, invoiceLines: 0 },
        unusedSupplyLines: 0,
        defaultLocation: "DXB",
      };
      await t.run(
        "INSERT INTO ordering_rounds (id, org_key, round_date, seq, status, demand_file, demand_json, result_json, rfq_json, created_at, updated_at) VALUES (?, ?, ?, 1, 'pricing', 'sleeping-orders.xlsx', ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING",
        roundId, orgKey, d, JSON.stringify(demand), JSON.stringify(result), JSON.stringify({ createdAt: at(d), lines, leftOut: [] }), at(d, 8), at(d, 8),
      );
      const asked = vendors.filter(() => rand() < 0.8);
      for (const [k, v] of asked.entries()) {
        const rfqId = `${PREFIX}rfq-${n}-${k}`;
        const sent = rand() < 0.95;
        const replied = sent && rand() < [0.9, 0.8, 0.6, 0.75, 0.4][vendors.indexOf(v)];
        await t.run(
          `INSERT INTO ordering_rfqs (id, org_key, round_id, supplier_id, vendor_no, name, short_name, emails, currency, code, status, sent_at, sent_via, replied_at, reply_file, reply_source, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, '', '${lcy}', ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
          rfqId, orgKey, roundId, `${PREFIX}sup-${vendors.indexOf(v)}`, v.no, v.name, v.name.split(" ")[0], `H${d.replace(/-/g, "")}${k}`, replied ? "replied" : sent ? "sent" : "draft", sent ? at(d, 9) : null, sent ? "email" : null, replied ? at(addDays(d, 1), 12) : null, replied ? "prices.xlsx" : null, replied ? "sheet" : null, at(d), at(d),
        );
        if (!replied) continue;
        for (const l of lines) {
          if (rand() < 0.15) continue;
          await t.run(`INSERT INTO ordering_quotes (org_key, rfq_id, line_no, unit_price, currency, source, updated_at) VALUES (?, ?, ?, ?, '${lcy}', 'sheet', ?) ON CONFLICT DO NOTHING`, orgKey, rfqId, l.no, r2(basePrice[l.no - 1] * between(0.88, 1.15)), at(d));
        }
        if (rand() < 0.65) {
          const value = r2(between(2500, 26000));
          const created = rand() < 0.7;
          await t.run(
            `INSERT INTO ordering_confirmations (id, org_key, round_id, rfq_id, location, po_ref, hash, lines_json, currency, value, value_local, confirmed_at, sent_at, sent_via, erp_status, erp_po_number)
             VALUES (?, ?, ?, ?, 'DXB', ?, '', ?, '${lcy}', ?, ?, ?, ?, 'email', ?, ?) ON CONFLICT DO NOTHING`,
            `${PREFIX}po-${n}-${k}`, orgKey, roundId, rfqId, `PO-${d.replace(/-/g, "").slice(2)}-${k + 1}`, JSON.stringify(lines.slice(0, 3 + (k % 3))), value, value, at(addDays(d, 1), 15), at(addDays(d, 1), 16), created ? "created" : null, created ? `106${String(n * 10 + k).padStart(3, "0")}` : null,
          );
        }
      }
    }

    // ── COD remittances ──
    const couriers = [
      { name: "Aramex", code: "ARX", fee: 5 },
      { name: "SMSA Express", code: "SMSA", fee: 7 },
      { name: "iMile", code: "IML", fee: 4.5 },
    ];
    for (let n = 0; n < 18; n++) {
      const c = couriers[n % couriers.length];
      const d = dayAgo(Math.floor((n / 18) * HISTORY_DAYS) + 1);
      const parcels = Array.from({ length: Math.round(between(6, 14)) }, (_, i) => {
        const collected = r2(Math.round(between(80, 900)));
        const fee = c.fee;
        const vat = r2(fee * 0.05);
        const roll = rand();
        const issue = roll < 0.06 ? "short" : roll < 0.1 ? "none" : roll < 0.12 ? "paid" : roll < 0.14 ? "dup" : "ok";
        return {
          awb: `${c.code}${4410030000 + n * 40 + i}`,
          orderRef: `000${100000 + n * 40 + i}`,
          collected,
          fee,
          vat,
          net: r2(collected - fee - vat),
          invoiceNumber: issue === "none" ? "" : `SI-${50000 + n * 40 + i}`,
          customerNumber: issue === "none" ? "" : "C-COD",
          openAmount: issue === "none" ? null : issue === "paid" ? 0 : issue === "short" ? r2(collected + Math.round(between(10, 60))) : collected,
          invoiceState: issue === "none" ? "none" : issue === "paid" ? "paid" : "open",
          action: issue === "none" || issue === "paid" ? null : "apply",
          ...(issue === "dup" ? { duplicateOf: `${c.code}-RMT-${dayAgo(HISTORY_DAYS + 5)}` } : {}),
        };
      });
      const net = r2(parcels.reduce((s, p) => s + p.net, 0));
      const draft = { batchId: `${c.code}-RMT-${d}`, courier: c.name, postingDate: d, currency: "AED", statedNet: net, parcels, problems: [] };
      const status = parcels.some((p) => !p.action) ? "needs_review" : n > 3 ? "pushed" : "ready";
      await t.run(
        "INSERT INTO cod_remittances (id, org_key, courier, batch_id, file_name, status, draft_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING",
        `${PREFIX}cod-${n}`, orgKey, c.name, draft.batchId, `${draft.batchId}.csv`, status, JSON.stringify(draft), at(d, 13), at(d, 13),
      );
    }

    // ── Marketplace settlements ──
    const markets = [
      { name: "Amazon.ae", days: 14 },
      { name: "noon", days: 7 },
    ];
    let k = 0;
    for (const m of markets) {
      for (let start = HISTORY_DAYS; start > m.days; start -= m.days) {
        const from = dayAgo(start);
        const to = dayAgo(start - m.days + 1);
        const sales = r2(between(18000, 52000) * (m.days / 14));
        const cat = (key: string, bucket: string, amount: number) => ({ key, amount: r2(amount), rows: Math.round(between(10, 400)), bucket, classifiedBy: "dictionary" });
        const commission = -sales * between(0.08, 0.12);
        const fulfil = -sales * between(0.05, 0.09);
        const categories = [
          cat("Principal", "sales", sales),
          cat("Shipping", "shipping", sales * 0.03),
          cat("Promotion rebates", "promotions", -sales * between(0.01, 0.03)),
          cat("Refunds", "refunds", -sales * between(0.02, 0.06)),
          cat("Commission", "commission", commission),
          cat("FBA fulfilment fee", "fulfilment", fulfil),
          cat("Storage fee", "storage", -sales * between(0.003, 0.01)),
          cat("Sponsored products", "advertising", -sales * between(0.01, 0.04)),
          cat("VAT on fees", "fee_vat", (commission + fulfil) * 0.05),
        ];
        const payout = r2(categories.reduce((s, c) => s + c.amount, 0));
        const id = `${m.name === "noon" ? "NOON" : "AMZ"}-${to.replace(/-/g, "")}`;
        const draft = { settlementId: id, marketplace: m.name, periodStart: from, periodEnd: to, postingDate: to, currency: "AED", statedPayout: payout, categories, rows: 400, orders: Math.round(sales / 160) };
        await t.run(
          "INSERT INTO settlement_journals (id, org_key, marketplace, settlement_id, file_name, status, draft_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING",
          `${PREFIX}stl-${k++}`, orgKey, m.name, id, `${id}.csv`, start < 10 ? "ready" : "pushed", JSON.stringify(draft), at(addDays(to, 1), 7), at(addDays(to, 1), 7),
        );
      }
    }

    // ── Inbox (the demo mailbox) ──
    const box = demoConnectionId("gmail");
    const senders = [
      { kind: "supplier", name: "Gulf Lighting Trading LLC", addr: "accounts@gulflighting.example", dest: "purchase_invoices", subject: "Tax invoice", file: true },
      { kind: "supplier", name: "Cool Breeze Air Conditioning", addr: "billing@coolbreeze.example", dest: "purchase_invoices", subject: "Invoice attached", file: true },
      { kind: "supplier", name: "Desert Light Wholesale", addr: "sales@desertlight.example", dest: "supplier_ordering", subject: "RE: Price request", file: true },
      { kind: "courier", name: "Aramex", addr: "cod@aramex.example", dest: "cod", subject: "COD remittance report", file: true },
      { kind: "courier", name: "SMSA Express", addr: "remit@smsa.example", dest: "cod", subject: "Remittance advice", file: true },
      { kind: "marketplace", name: "Amazon.ae", addr: "settlements@amazon.example", dest: "settlements", subject: "Your settlement report is ready", file: true },
      { kind: "marketplace", name: "noon", addr: "payouts@noon.example", dest: "settlements", subject: "Payout statement", file: true },
      { kind: "contact", name: "Auditor", addr: "audit@firm.example", dest: "", subject: "Year-end confirmations", file: false },
    ];
    for (let n = 0; n < 70; n++) {
      const s = senders[Math.floor(rand() * senders.length)];
      const d = dayAgo(Math.floor(rand() * HISTORY_DAYS));
      const msg = `${PREFIX}msg-${n}`;
      const thread = `${PREFIX}thread-${n}`;
      const files = s.file ? [{ id: `a${n}`, name: `${s.subject.replace(/\W+/g, "-").toLowerCase()}-${n}.${s.dest === "purchase_invoices" ? "pdf" : "csv"}`, mime: "application/pdf", size: 48000 }] : [];
      await t.run(
        `INSERT INTO ordering_mail (org_key, message_id, connection_id, thread_id, rfc_id, from_addr, from_name, to_addrs, subject, sent_at, snippet, body, attachments_json, outgoing, created_at, match_reason, read_at, counterparty_kind, counterparty_name)
         VALUES (?, ?, ?, ?, '', ?, ?, 'finance@demo.sawwi.invalid', ?, ?, '', '', ?, FALSE, ?, 'counterparty', ?, ?, ?) ON CONFLICT DO NOTHING`,
        orgKey, msg, box, thread, s.addr, s.name, `${s.subject} ${n + 100}`, at(d, 8), JSON.stringify(files), at(d, 8), at(d, 10), s.kind, s.name,
      );
      if (!s.dest) continue;
      const failed = rand() < 0.06;
      const auto = rand() < 0.75;
      await t.run(
        `INSERT INTO inbox_routes (id, org_key, connection_id, thread_id, message_id, attachment, destination, status, auto, records_json, error, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
        `${PREFIX}route-${n}`, orgKey, box, thread, msg, files[0]?.name ?? "", s.dest, failed ? "failed" : "done", auto, JSON.stringify(failed ? [] : [{ id: "", label: `${s.name} ${s.subject.toLowerCase()}`, href: "", facts: [] }]), failed ? "The file wasn't in a layout Sawwi knows." : null, at(d, 9),
      );
    }
    for (let n = 0; n < 4; n++) {
      const d = dayAgo(Math.floor(rand() * 20));
      await t.run(
        "INSERT INTO mailbox_misses (org_key, connection_id, item, kind, thread_id, label, reason, attempts, first_at, last_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING",
        orgKey, box, `${PREFIX}miss-${n}`, n % 2 ? "attachment" : "thread", `${PREFIX}thread-miss-${n}`, ["Statement-Nov.pdf from Al Noor Electrical", "Thread from noon payouts", "Remittance-iMile.xlsx", "Thread from First Up Packaging"][n], ["The attachment is password protected.", "Gmail returned an error for this thread.", "The file is empty.", "Gmail returned an error for this thread."][n], 1 + n, at(d), at(d, 12),
      );
    }
  });
  return { added: true };
}
