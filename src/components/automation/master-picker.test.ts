import { describe, expect, it } from "vitest";
import { searchOptions, type PickerOption } from "./master-picker";

const opt = (code: string, name: string, group = "Item"): PickerOption => ({ value: `item:${code}`, code, name, group });

describe("item and account search on an invoice line", () => {
  const options = [opt("AC-18K", "Split AC 18,000 BTU"), opt("AC-180", "AC bracket"), opt("LED-40", "LED panel 40 W"), opt("4010", "Freight in", "G/L account")];

  it("puts an exact code first, then codes that start with it, then names", () => {
    expect(searchOptions(options, "ac-18k").map((o) => o.code)).toEqual(["AC-18K"]);
    expect(searchOptions(options, "ac-18").map((o) => o.code)).toEqual(["AC-180", "AC-18K"]);
    expect(searchOptions(options, "panel").map((o) => o.code)).toEqual(["LED-40"]);
    expect(searchOptions(options, "split btu").map((o) => o.code)).toEqual(["AC-18K"]); // every word, any order
    expect(searchOptions(options, "freight").map((o) => o.group)).toEqual(["G/L account"]);
    expect(searchOptions(options, "nothing like it")).toEqual([]);
  });

  it("shows at most 30, and stays quick on a large item master", () => {
    const big = Array.from({ length: 50_000 }, (_, i) => opt(`IT-${String(i).padStart(5, "0")}`, `Item number ${i} carton`));
    const t = performance.now();
    const hits = searchOptions(big, "carton");
    expect(performance.now() - t).toBeLessThan(250);
    expect(hits).toHaveLength(30);
    expect(searchOptions(big, "IT-04999").map((o) => o.code)).toEqual(["IT-04999"]);
    expect(searchOptions(big, "")).toHaveLength(30);
  });
});
