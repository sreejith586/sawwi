import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { demoConnectionId, resetDemoErpWrites } from "@/lib/connectors/mock";
import { startPull, stepPull } from "@/lib/connectors/open-pos";
import { DEMO_ORG_KEY } from "@/lib/demo/demo";
import { wipeOrgData } from "@/lib/demo/store";
import * as cod from "@/lib/automation/cod/service";
import * as settlements from "@/lib/automation/settlements/service";
import * as pricing from "@/lib/automation/supplier-ordering/pricing";
import * as service from "@/lib/automation/supplier-ordering/service";
import * as store from "@/lib/automation/supplier-ordering/store";
import { decide } from "./actions";
import { AGENT_INSTRUCTIONS } from "./agent";
import { runTool, TOOLS, type ToolContext } from "./tools";

// The agent's supplier-ordering, COD and settlement tools (D-118), in the demo store. Nothing is
// emailed for real (the demo mailbox is a mock) and nothing reaches an ERP.

const env = process.env as Record<string, string | undefined>;
let dir: string;
beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "sawwi-agent-ordering-"));
  env.SAWWI_DATA_DIR = dir;
  env.SAWWI_CONNECTOR_KEY = randomBytes(32).toString("base64");
  resetDemoErpWrites();
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const ORG = DEMO_ORG_KEY;
const ctx: ToolContext = { orgKey: ORG, userId: "u-agent", canEdit: true, aiAvailable: false, userName: "Maha", workspaceName: "Sawwi Demo Trading" };
const call = async (name: string, input: Record<string, unknown> = {}, c: ToolContext = ctx) => runTool(c, name, input);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const res = (o: { result: unknown }) => o.result as any;

async function freshRound() {
  await wipeOrgData(ORG);
  resetDemoErpWrites();
  let pull = await startPull(ORG, demoConnectionId("business-central"), null);
  while (pull.status === "running") pull = await stepPull(ORG, pull.id);
  return service.captureSample(ORG, null, "2026-12-17");
}

describe("the agent knows every automation (D-118)", () => {
  it("has a tool for each, and its instructions say not to stand in one action for another", () => {
    const names = TOOLS.map((t) => t.name);
    for (const n of ["list_invoices", "ordering_overview", "ordering_propose", "ordering_mark_sent_myself", "postings_list", "postings_propose"]) expect(names).toContain(n);
    expect(new Set(names).size).toBe(names.length);
    expect(AGENT_INSTRUCTIONS).toMatch(/never do a different action instead/);
    expect(AGENT_INSTRUCTIONS).toMatch(/Supplier ordering/);
  });
});

describe("supplier ordering through the agent", () => {
  it("reads the round, asks for prices, picks a supplier, and confirms orders only on the user's click", async () => {
    const round = await freshRound();
    let o = res(await call("ordering_overview"));
    expect(o.round).toMatchObject({ id: round.id, date: round.roundDate });
    expect(o.step).toMatch(/^1 What to order/);
    expect(res(await call("ordering_needs", { search: "LED-40" })).lines.length).toBeGreaterThan(0);

    const asked = await call("ordering_ask_for_prices");
    expect(asked.changed).toBe(true);
    await pricing.loadSampleReplies(ORG, round.id);
    o = res(await call("ordering_overview", { round: round.roundDate }));
    expect(o.price_requests.map((r: { vendor_no: string }) => r.vendor_no).sort()).toEqual(["V0001", "V0002", "V0003"]);
    expect(o.price_requests.every((r: { replied: unknown }) => r.replied !== "no reply yet")).toBe(true);

    const prices = res(await call("ordering_prices", { search: "AC-18K" }));
    expect(prices.lines[0].quotes.length).toBeGreaterThan(1);

    // A supplier by vendor no. or by part of its name; an unknown one is named back with the choices.
    const ac = prices.lines[0].line;
    await call("ordering_choose_supplier", { line: ac, choice: "supplier", supplier: "al noor", reason: "Faster" });
    let alloc = res(await call("ordering_allocation"));
    expect(alloc.lines.find((l: { line: number }) => l.line === ac).going_to[0]).toMatch(/Al Noor/);
    await expect(call("ordering_choose_supplier", { line: ac, choice: "supplier", supplier: "Nobody Ltd" })).rejects.toThrow(/No supplier in this round matches .*Coolbreeze/);

    // Confirming is a card; nothing is confirmed until the user decides.
    const card = await call("ordering_propose", { action: "confirm_orders" });
    expect(card.proposal).toMatchObject({ kind: "confirm_orders", status: "pending" });
    expect(card.proposal!.invoices.every((i) => i.href?.includes("step=orders"))).toBe(true);
    expect(await store.listConfirmations(ORG, round.id)).toEqual([]);
    const done = await decide(ORG, "u-agent", card.proposal!.id, "confirm");
    expect(done.results!.every((r) => r.ok)).toBe(true);
    expect((await store.listConfirmations(ORG, round.id)).length).toBe(card.proposal!.invoices.length);

    // A card for lines that change before the click is refused, not confirmed as they now stand.
    await call("ordering_choose_supplier", { line: ac, choice: "lowest" });
    const again = await call("ordering_propose", { action: "confirm_orders" });
    await call("ordering_choose_supplier", { line: ac, choice: "supplier", supplier: "V0003" });
    const refused = await decide(ORG, "u-agent", again.proposal!.id, "confirm");
    expect(refused.results!.some((r) => !r.ok && /changed since the card was made/.test(r.message))).toBe(true);

    // Download links point at the page's own Excel routes.
    expect(res(await call("ordering_download_link", { file: "bc" })).url).toBe(`/api/automation/supplier-ordering/export?round=${round.id}&step=bc`);
    alloc = res(await call("ordering_allocation"));
    expect(alloc.orders.length).toBeGreaterThan(0);
  });

  it("drafts supplier emails into Approve and send, and sends them only from a confirmed card", async () => {
    const round = await freshRound();
    await call("ordering_ask_for_prices");
    const drafted = res(await call("ordering_draft_emails", { kind: "rfq" }));
    expect(drafted.drafted).toBe(3);
    expect((await store.listRfqs(ORG, round.id)).every((r) => !r.sentAt)).toBe(true);

    const m = res(await call("ordering_mail"));
    expect(m.your_mailbox).toMatch(/@/);
    const ids = m.drafts.map((d: { id: string }) => d.id);
    await call("ordering_edit_draft", { draft: ids[0], subject: "Prices please" });
    const card = await call("ordering_propose", { action: "send_drafts", drafts: ids });
    expect(card.proposal!.title).toBe("Send 3 emails from your Gmail");
    // Cancelled: nothing goes out.
    await decide(ORG, "u-agent", card.proposal!.id, "cancel");
    expect((await store.listDrafts(ORG, round.id)).every((d) => d.status === "draft")).toBe(true);

    const card2 = await call("ordering_propose", { action: "send_drafts", drafts: ids });
    const sent = await decide(ORG, "u-agent", card2.proposal!.id, "confirm");
    expect(sent.results!.map((r) => r.ok)).toEqual([true, true, true]);
    expect((await store.listRfqs(ORG, round.id)).every((r) => r.sentVia === "email")).toBe(true);
  });

  it("marks 'Sent it myself' only for the named supplier, and viewers can only look", async () => {
    const round = await freshRound();
    await call("ordering_ask_for_prices");
    const out = await call("ordering_mark_sent_myself", { supplier: "Gulf", what: "price_request" });
    expect(out.summary).toMatch(/Gulf Lighting/);
    const rfqs = await store.listRfqs(ORG, round.id);
    expect(rfqs.filter((r) => r.sentAt).map((r) => [r.vendorNo, r.sentVia])).toEqual([["V0002", "download"]]);

    const viewer = { ...ctx, canEdit: false };
    expect(res(await call("ordering_mark_sent_myself", { supplier: "V0001", what: "price_request" }, viewer)).error).toMatch(/viewer/);
    expect(res(await call("ordering_propose", { action: "confirm_orders" }, viewer)).error).toMatch(/viewer/);
    expect(res(await call("ordering_overview", {}, viewer)).round.id).toBe(round.id);
  });
});

describe("undo 'Sent it myself' and Create in Business Central through the agent (D-117, D-116)", () => {
  it("undoes a hand-made mark for the named supplier only, and refuses once the supplier has replied", async () => {
    const round = await freshRound();
    await call("ordering_ask_for_prices");
    await call("ordering_mark_sent_myself", { supplier: "Coolbreeze", what: "price_request" });
    const out = await call("ordering_undo_sent", { supplier: "V0001", what: "price_request" });
    expect(out.summary).toMatch(/Coolbreeze.*back to not sent/);
    expect((await store.listRfqs(ORG, round.id)).every((r) => !r.sentAt)).toBe(true);
    // Nothing to undo now, and a sheet back from the supplier keeps a mark in place.
    await expect(call("ordering_undo_sent", { supplier: "V0001", what: "price_request" })).rejects.toThrow();
    await call("ordering_mark_sent_myself", { supplier: "V0001", what: "price_request" });
    await pricing.loadSampleReplies(ORG, round.id);
    await expect(call("ordering_undo_sent", { supplier: "V0001", what: "price_request" })).rejects.toThrow();
    expect(res(await call("ordering_undo_sent", { supplier: "V0001", what: "price_request" }, { ...ctx, canEdit: false })).error).toMatch(/viewer/);
  });

  it("creates the confirmed orders in Business Central only from a confirmed card, once each", async () => {
    const round = await freshRound();
    await call("ordering_ask_for_prices");
    await pricing.loadSampleReplies(ORG, round.id);
    await expect(call("ordering_propose", { action: "create_in_business_central" })).rejects.toThrow(/Confirm the orders first/);
    await decide(ORG, "u-agent", (await call("ordering_propose", { action: "confirm_orders" })).proposal!.id, "confirm");

    const card = await call("ordering_propose", { action: "create_in_business_central" });
    expect(card.proposal!.title).toMatch(/^Create \d+ purchase orders? in Business Central$/);
    expect((await store.listConfirmations(ORG, round.id)).every((c) => !c.erp)).toBe(true);
    const done = await decide(ORG, "u-agent", card.proposal!.id, "confirm");
    expect(done.results!.every((r) => r.ok && /Created as PO-/.test(r.message))).toBe(true);
    const confs = await store.listConfirmations(ORG, round.id);
    expect(confs.every((c) => c.erp?.status === "created")).toBe(true);
    // The agent sees them as created, and won't offer them again.
    const alloc = res(await call("ordering_allocation"));
    expect(alloc.orders.every((o: { in_business_central: { po_number?: string } }) => o.in_business_central.po_number?.startsWith("PO-"))).toBe(true);
    await expect(call("ordering_propose", { action: "create_in_business_central" })).rejects.toThrow(/Nothing to create/);
  });
});

describe("COD remittances and settlements through the agent", () => {
  it("lists and opens them, and approves only through a card, refusing what's blocked up front", async () => {
    await wipeOrgData(ORG);
    resetDemoErpWrites();
    const [r] = await cod.captureSample(ORG, "u1", "aramex-2026-11-07");
    const list = res(await call("postings_list", { kind: "cod" }));
    expect(list.items[0]).toMatchObject({ id: r.id, status: "needs review", page: `/automation/cod/${r.id}` });
    const one = res(await call("postings_get", { kind: "cod", item: "ARX-RMT-2026-11-07" }));
    expect(one.parcels.length).toBe(6);
    expect(one.blockers.length).toBeGreaterThan(0);
    // Blocked: the card isn't even offered.
    await expect(runTool(ctx, "postings_propose", { kind: "cod", action: "approve", items: [r.id] })).rejects.toThrow(/not yet/);

    const [sId] = await settlements.captureSample(ORG, "u1", "generic-oct").then((x) => (Array.isArray(x) ? x : [x]));
    const sl = res(await call("postings_list", { kind: "settlement" }));
    expect(sl.count).toBeGreaterThan(0);
    expect(res(await call("postings_download_link", { kind: "settlement" })).url).toBe("/api/automation/settlements/export?approved=1");
    expect(sId).toBeTruthy();
  });
});
