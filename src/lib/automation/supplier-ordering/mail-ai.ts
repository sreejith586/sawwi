import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { anthropicClient } from "@/lib/anthropic";
import type { LlmUsage } from "@/lib/mapping/llm";
import { dateCell, lineRef, type ParsedReply, type RfqLine } from "./rfq";

// Reading prices a supplier wrote in the body of an email (D-114) rather than in the sheet.
// LLM-light: only for a reply in a price request's thread with no sheet attached, whose text
// names a line we asked about; once per message (the reading is kept with it); within the plan's
// AI allowance and a daily cap. Sonnet at medium effort: the text is short and the task is
// copying figures. Its lines come back as a returned sheet's rows, so the same matching applies,
// and a person checks them before they count as quotes.

export const MAIL_MODEL = "claude-sonnet-5-5";
const CACHE = { type: "ephemeral", ttl: "1h" } as const;

/** Byte-stable, so every reading after the first reads it from cache. */
export const MAIL_INSTRUCTIONS = `You read a supplier's email reply to a buyer's price request and copy the prices it states into a structured record, for a purchasing team to check.

Rules:
- Copy figures exactly as written. Never compute, estimate or convert. A figure the email doesn't state is null.
- The buyer's lines are listed with a line ref (like K7Q2M-003), item no., description, location and quantity. For each line the supplier prices, give its line ref. If the supplier names an item that matches more than one line (the same item at two locations) and doesn't say which location, give one entry per line with the same figures.
- unit_price is per unit as the supplier states it, in the currency they state. currency is the ISO code (SAR, USD, AED, EUR…); "" when the email doesn't say.
- qty_available is how many they say they can supply of that line; null if they don't limit it. moq is a stated minimum order; null if none.
- valid_until as YYYY-MM-DD when the email states a validity date; "" otherwise. Dates written with numbers are day first (31/12/2026).
- Leave out lines the supplier doesn't price. Ignore quoted text from the buyer's own earlier message.
- is_price_reply is false when the email gives no prices at all (a question, an acknowledgement, an out-of-office).
- In notes, say anything the team should check: conditions, a price that depends on quantity, a line you couldn't tie to a ref.`;

const Line = z.object({ ref: z.string(), unit_price: z.number().nullable(), currency: z.string(), qty_available: z.number().nullable(), moq: z.number().nullable(), valid_until: z.string() });
export const MailPricesSchema = z.object({ is_price_reply: z.boolean(), lines: z.array(Line), notes: z.string() });
export type MailPrices = z.infer<typeof MailPricesSchema>;

export type MailReading = { prices: MailPrices; model: string; usage: LlmUsage | null };
/** Reads one email body against the request's lines. Tests and the demo pass their own. */
export type MailReader = (body: string, lines: RfqLine[], code: string) => Promise<MailReading>;

export class MailReadError extends Error {}

const usageOf = (model: string, u: Anthropic.Beta.BetaUsage): LlmUsage => ({ model, inputTokens: u.input_tokens, cacheReadTokens: u.cache_read_input_tokens ?? 0, cacheWriteTokens: u.cache_creation_input_tokens ?? 0, outputTokens: u.output_tokens });

const linesText = (lines: RfqLine[], code: string) => lines.map((l) => `${lineRef(code, l.no)} | ${l.itemNo} | ${l.description} | ${l.location || "-"} | ${l.qty}`).join("\n");

export const readMailWithAi: MailReader = async (body, lines, code) => {
  const response = await anthropicClient().beta.messages.parse({
    model: MAIL_MODEL,
    max_tokens: 4000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: betaZodOutputFormat(MailPricesSchema) },
    system: [{ type: "text", text: MAIL_INSTRUCTIONS, cache_control: CACHE }],
    messages: [{ role: "user", content: `The buyer's lines (ref | item no. | description | location | quantity):\n${linesText(lines, code)}\n\nThe supplier's email:\n"""\n${body.slice(0, 12_000)}\n"""` }],
  });
  const usage = usageOf(response.model, response.usage);
  if (response.stop_reason === "refusal" || response.stop_reason === "max_tokens" || !response.parsed_output) throw Object.assign(new MailReadError("The AI couldn't read this email."), { usage });
  return { prices: response.parsed_output, model: response.model, usage };
};

/** The AI's lines as a returned sheet's rows, for the usual matching (quotesFromReply). */
export function replyFromPrices(p: MailPrices, code: string): ParsedReply {
  const rows = p.lines.map((l) => {
    const m = /^\s*([A-Z2-9]{5})-(\d{1,5})\s*$/i.exec(l.ref);
    return {
      ref: m ? { code: m[1].toUpperCase(), no: Number(m[2]) } : undefined,
      itemNo: "",
      gtin: "",
      location: "",
      price: l.unit_price !== null && l.unit_price > 0 ? l.unit_price : undefined,
      currency: l.currency.toUpperCase().slice(0, 3),
      qty: l.qty_available ?? undefined,
      moq: l.moq ?? undefined,
      validUntil: dateCell(l.valid_until),
      remarks: "",
    };
  });
  return { codes: [code], rows, columns: { price: "email", matchedOn: ["line ref"] } };
}
