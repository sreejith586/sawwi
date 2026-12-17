import Papa from "papaparse";
import { setDemoGmailResponder, type MockReply, type SentMail } from "@/lib/connectors/mock/gmail";
import { parseUpload } from "@/lib/files/parse";
import type { MailReader } from "./mail-ai";

// The demo's suppliers on the mock mailbox (D-114). They answer what the demo sends them, in the
// same thread, the way the sample replies do (D-112): Coolbreeze returns the sheet with every
// price, Gulf Lighting returns it with a part quantity, an expired price and a blank line, and
// Al Noor writes its USD prices in the email body (read by the demo's stand-in reader, which
// costs nothing). An order gets a confirmation, anything else a short answer.

const BASE_PRICE: Record<string, number> = { "FAN-1200": 185, "LED-40": 42.5, "AC-18K": 1650, "CBL-25": 210 };
const SUPPLIERS: Record<string, { name: string; role: number }> = {
  "quotes@coolbreeze.example": { name: "Coolbreeze Air Systems", role: 0 },
  "sales@gulflighting.example": { name: "Gulf Lighting Supplies", role: 1 },
  "orders@alnoor.example": { name: "Al Noor Packaging Materials", role: 2 },
};

const price = (item: string, role: number) => Math.round((BASE_PRICE[item] ?? 100) * [1, item.startsWith("LED") ? 0.92 : 1.06, 1.02 / 3.75][role] * 100) / 100;

async function answer(sent: SentMail): Promise<MockReply[]> {
  const email = sent.to.find((e) => SUPPLIERS[e]);
  if (!email) return [];
  const { name, role } = SUPPLIERS[email];
  const sign = `\n\nBest regards,\n${name}`;
  const rfq = sent.attachments.find((a) => a.filename.startsWith("RFQ_"));
  if (rfq) {
    const table = await parseUpload(rfq.filename, rfq.data);
    const at = (h: string) => table.headers.indexOf(h);
    const rows = table.rows.map((r, n) => {
      const out = [...r];
      const item = r[at("Item No.")];
      const qty = Number(r[at("Quantity")]);
      out[at("Unit price")] = role === 1 && n === table.rows.length - 1 && table.rows.length > 2 ? "" : String(price(item, role));
      out[at("Currency")] = role === 2 ? "USD" : "SAR";
      out[at("Qty you can supply")] = role === 1 && n === 0 ? String(Math.floor(qty / 2)) : "";
      out[at("Price valid until")] = role === 1 && n === 1 ? "2026-01-31" : "";
      out[at("Remarks")] = role === 1 && n === 0 ? "Rest in 3 weeks" : "";
      return out;
    });
    if (role === 2) {
      // Al Noor writes its prices in the body instead.
      const lines = rows.map((r, n) => `${r[at("Line ref")]} ${r[at("Description")]} (${r[at("Location")]}): USD ${r[at("Unit price")]}${n === 0 ? `, minimum ${Math.ceil(Number(r[at("Quantity")]) / 10) * 10 + 50} pcs` : ""}`);
      return [{ from: email, fromName: name, text: `Dear purchasing team,\n\nThank you for your request. Our prices, ex-works, valid 30 days:\n\n${lines.join("\n")}\n\nWe can deliver all quantities within a week.${sign}\n\nOn ${new Date().toUTCString()} purchasing wrote:\n> ${sent.text.split("\n")[0]}` }];
    }
    const csv = Papa.unparse({ fields: table.headers, data: rows });
    const file = rfq.filename.replace(/\.xlsx$/i, "_prices.csv");
    return [{ from: email, fromName: name, text: `Please find our prices attached.${role === 1 ? " The LED panels are short this month: we can send half now." : ""}${sign}`, attachments: [{ filename: file, contentType: "text/csv", data: new TextEncoder().encode(csv) }] }];
  }
  const po = sent.attachments.find((a) => a.filename.startsWith("PO_"));
  if (po) return [{ from: email, fromName: name, text: `Thank you for your order. We confirm it in full and will deliver on our next run.${sign}` }];
  return [{ from: email, fromName: name, text: `Noted, thank you. We'll come back to you shortly.${sign}` }];
}

let installed = false;
export function installDemoSuppliers() {
  if (installed) return;
  installed = true;
  setDemoGmailResponder(answer);
}

/** The demo's stand-in for the AI: reads "<ref> …: USD 11.56[, minimum 100 pcs]" lines. Only for the demo's own suppliers. */
export const demoMailReader: MailReader = async (body) => {
  const lines = [...body.matchAll(/^([A-Z2-9]{5}-\d{3})[^\n:]*:\s*([A-Z]{3})\s*(\d[\d,]*(?:\.\d+)?)(?:,\s*minimum\s*(\d+))?/gm)].map((m) => ({
    ref: m[1],
    unit_price: Number(m[3].replace(/,/g, "")),
    currency: m[2],
    qty_available: null,
    moq: m[4] ? Number(m[4]) : null,
    valid_until: "",
  }));
  return { prices: { is_price_reply: lines.length > 0, lines, notes: lines.length ? "Prices are ex-works, valid 30 days." : "" }, model: "demo", usage: null };
};
