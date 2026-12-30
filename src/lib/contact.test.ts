import { describe, expect, it } from "vitest";
import { COMPANY } from "@/lib/company";
import { allowContact, CONTACT_LIMITS, contactEmail, readContact, spamCheck } from "@/lib/contact";
import { legalText, privacyDoc, TERMS } from "@/lib/seo/legal";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const good = { name: "Maha", email: "maha@example.com", company: "Booking.com", message: "Do you read Noon statements?" };

describe("contact form (D-129)", () => {
  it("asks for a name, a real email address and a message, and tidies what it gets", () => {
    expect(readContact(form({ ...good, name: "  Maha\n Ali " }))).toEqual({ fields: { ...good, name: "Maha Ali" }, error: undefined });
    expect(readContact(form({ ...good, name: " " })).error).toMatch(/name/);
    for (const email of ["maha", "maha@example", "a@b.com, c@d.com", "x@y.com\nBcc: z@y.com"]) expect(readContact(form({ ...good, email })).error, email).toMatch(/email/);
    expect(readContact(form({ ...good, message: "" })).error).toMatch(/message/);
    expect(readContact(form({ ...good, message: "a".repeat(3001) })).error).toMatch(/long/);
  });

  it("refuses what looks automatic and lets people through", () => {
    expect(spamCheck(good, "12.4")).toBeNull();
    expect(spamCheck({ ...good, message: "See https://a.com/x and https://b.com/y" }, "12")).toBeNull();
    expect(spamCheck({ ...good, name: "Win now www.a.com" }, "12")?.reason).toBe("link in name");
    expect(spamCheck({ ...good, company: "http://a.com" }, "12")?.reason).toBe("link in company");
    expect(spamCheck({ ...good, message: '<a href="x">x</a>' }, "12")?.reason).toBe("link code");
    expect(spamCheck({ ...good, message: "http://a.co http://b.co http://c.co" }, "12")?.reason).toBe("many links");
    expect(spamCheck(good, null)?.reason).toBe("no time");
    expect(spamCheck(good, "1.2")?.reason).toBe("too fast");
  });

  it("limits each visitor without holding up the others, and starts again after an hour", async () => {
    const now = new Date("2026-12-30T10:00:00Z");
    for (let i = 0; i < CONTACT_LIMITS.perVisitor; i++) expect(await allowContact("10.0.0.1", now)).toBe(true);
    expect(await allowContact("10.0.0.1", now)).toBe(false);
    expect(await allowContact("10.0.0.2", now)).toBe(true);
    expect(await allowContact("10.0.0.1", new Date(now.getTime() + CONTACT_LIMITS.windowMs + 1000))).toBe(true);
  });

  it("goes to the company, answers to the visitor, and can't carry HTML", () => {
    const e = contactEmail({ ...good, message: "<script>x</script>" }, "1");
    expect(e).toMatchObject({ to: COMPANY.email, replyTo: good.email });
    expect(e.html).not.toContain("<script>");
    expect(e.text).toContain("<script>x</script>");
  });
});

describe("privacy and terms (D-129)", () => {
  it("names only the analytics tools that are on", () => {
    const off = legalText(privacyDoc({ ga: false, clarity: false })).join("\n");
    expect(off).not.toMatch(/Clarity|Google Analytics/);
    const on = legalText(privacyDoc({ ga: true, clarity: true })).join("\n");
    for (const word of ["Microsoft Clarity", "Google Analytics", "Vercel", "Neon", "Resend", "Stripe", "Anthropic", "Limited Use"]) expect(on).toContain(word);
  });

  it("has one address per section, and says who the seller is", () => {
    for (const d of [TERMS, privacyDoc({ ga: true, clarity: true })]) {
      expect(new Set(d.sections.map((s) => s.id)).size).toBe(d.sections.length);
      expect(d.description.length).toBeLessThanOrEqual(160);
      expect(legalText(d).join("\n")).toContain(COMPANY.licence);
    }
  });
});
