import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as orders from "./orders";
import * as pricing from "./pricing";
import * as store from "./store";

// Undo for "Sent it myself" (D-117): a price request or order marked sent by hand, by mistake, goes
// back to not sent, but only while nothing has come back, and never for an email Sawwi sent.
// The store enforces it too, whatever the page shows.

beforeAll(() => {
  process.env.SAWWI_CONNECTOR_KEY = randomBytes(32).toString("base64");
  vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-12-17T10:00:00Z"));
});
afterAll(() => {
  vi.useRealTimers();
});

async function roundWith(org: string, suppliers: { vendorNo: string; name: string; emails?: string }[]) {
  const round = await store.createRound(org, {
    roundDate: "2026-12-17",
    demandFile: "f.xlsx",
    demand: { lines: [], rows: 0, skipped: 0, columns: { item: "Item", qty: "Qty", location: null, onHand: null, description: null } },
    result: { lines: [{ key: "A|RUH", itemNo: "A-1", code: "A-1", description: "Widget", location: "RUH", matchedBy: "item", needed: 10, inStock: 0, invoiced: 0, openPo: 0, orderedToday: 0, toOrder: 10, demandRows: 1, pos: [], invoices: [] }], unlocated: { openPo: 0, invoiced: 0 }, tooOld: { poLines: 0, invoiceLines: 0 }, unusedSupplyLines: 0, defaultLocation: "", sources: {} } as never,
    createdBy: null,
  });
  for (const s of suppliers) await pricing.saveSupplier(org, s);
  const { rfqs } = await pricing.askForPrices(org, round.id);
  return { round, rfqs };
}

const incoming = (org: string, roundId: string, rfq: store.Rfq, id: string, sentAt = new Date().toISOString()) =>
  store.saveMail(org, { messageId: id, connectionId: "c", threadId: "t", rfcId: "", from: "x@supplier.example", fromName: "", to: ["me@x.sa"], subject: "Re: prices", sentAt, snippet: "", body: "", attachments: [], outgoing: false, supplierId: rfq.supplierId, roundId, rfqId: rfq.id });

describe("undo 'Sent it myself'", () => {
  it("on a price request: back to not sent while nothing has come back; never for an email; not once prices or a reply are in", async () => {
    const org = "so-undo-rfq";
    const { round, rfqs } = await roundWith(org, [{ vendorNo: "V-1", name: "First Up Consultants" }]);
    const [r] = rfqs;

    await expect(pricing.undoSent(org, r.id)).rejects.toThrow(/isn't marked as sent/);
    await pricing.markSent(org, r.id);
    let view = await pricing.pricingView(org, (await store.getRound(org, round.id))!);
    expect(view.rfqs[0]).toMatchObject({ status: "sent", sentVia: "download", undoable: true });

    await pricing.undoSent(org, r.id);
    expect(await store.getRfq(org, r.id)).toMatchObject({ status: "draft", sentAt: null, sentVia: null });
    view = await pricing.pricingView(org, (await store.getRound(org, round.id))!);
    expect(view.rfqs[0].undoable).toBe(false);

    // Prices typed in: it stays sent.
    await pricing.markSent(org, r.id);
    await pricing.saveQuotes(org, r.id, [{ lineNo: 1, unitPrice: "9" }]);
    await expect(pricing.undoSent(org, r.id)).rejects.toThrow(/Prices are in already/);
    // The store refuses too, whatever the page sent.
    expect(await store.unmarkSent(org, r.id)).toBe(false);
    await pricing.saveQuotes(org, r.id, [{ lineNo: 1, unitPrice: "" }]);
  });

  it("refused for an email Sawwi sent, and once the supplier's reply is in the mailbox", async () => {
    const org = "so-undo-rfq-2";
    const { round, rfqs } = await roundWith(org, [
      { vendorNo: "V-1", name: "Emailed Co", emails: "a@emailed.example" },
      { vendorNo: "V-2", name: "Replied Co" },
    ]);
    const emailed = rfqs.find((x) => x.vendorNo === "V-1")!;
    const replied = rfqs.find((x) => x.vendorNo === "V-2")!;
    await store.markSent(org, emailed.id, "email");
    await expect(pricing.undoSent(org, emailed.id)).rejects.toThrow(/Sawwi emailed this price request/);
    expect(await store.unmarkSent(org, emailed.id)).toBe(false);

    await pricing.markSent(org, replied.id);
    await incoming(org, round.id, replied, "m-1");
    await expect(pricing.undoSent(org, replied.id)).rejects.toThrow(/has replied already/);
    expect(await store.unmarkSent(org, replied.id)).toBe(false);
    const view = await pricing.pricingView(org, (await store.getRound(org, round.id))!);
    expect(view.rfqs.every((x) => !x.undoable)).toBe(true);
  });

  it("on an order sheet: back to not sent until the supplier replies; never for an emailed order; nothing else changes", async () => {
    const org = "so-undo-order";
    const { round, rfqs } = await roundWith(org, [{ vendorNo: "V-1", name: "First Up Consultants" }]);
    await pricing.saveQuotes(org, rfqs[0].id, [{ lineNo: 1, unitPrice: "9" }]);
    await orders.confirm(org, round.id, undefined, "u1");
    const [c] = await store.listConfirmations(org, round.id);

    await orders.markOrderSent(org, c.id);
    let view = await orders.allocationView(org, (await store.getRound(org, round.id))!);
    expect(view.groups[0].confirmation).toMatchObject({ sentVia: "download", undoable: true, current: true });
    await orders.undoOrderSent(org, c.id);
    const back = (await store.getConfirmation(org, c.id))!;
    expect(back).toMatchObject({ sentAt: null, sentVia: null, poRef: c.poRef, hash: c.hash });

    // The supplier replies after it's marked sent: it stays sent.
    await orders.markOrderSent(org, c.id);
    vi.setSystemTime(new Date(Date.now() + 60_000));
    await incoming(org, round.id, rfqs[0], "m-2");
    await expect(orders.undoOrderSent(org, c.id)).rejects.toThrow(/replied since/);
    expect(await store.unmarkConfirmationSent(org, c.id)).toBe(false);
    view = await orders.allocationView(org, (await store.getRound(org, round.id))!);
    expect(view.groups[0].confirmation!.undoable).toBe(false);

    // An order Sawwi emailed can't be marked unsent.
    await store.markConfirmationSent(org, c.id, "email");
    await expect(orders.undoOrderSent(org, c.id)).rejects.toThrow(/Sawwi emailed this order/);
  });
});
