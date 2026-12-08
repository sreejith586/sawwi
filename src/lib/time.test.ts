import { describe, expect, it } from "vitest";
import { localTime, utcTime } from "./time";

describe("times shown to people (D-107)", () => {
  const iso = "2026-12-08T06:06:13.238Z";

  it("renders the same UTC text whatever the machine's time zone", () => {
    expect(utcTime(iso)).toBe("Dec 8, 2026, 6:06 AM UTC");
    expect(utcTime(iso, "date")).toBe("Dec 8, 2026");
  });

  it("renders local time in the viewer's zone", () => {
    expect(localTime(iso, "datetime", "Asia/Dubai")).toBe("Dec 8, 2026, 10:06 AM");
    expect(localTime(iso, "datetime", "Asia/Riyadh")).toBe("Dec 8, 2026, 9:06 AM");
  });

  it("passes through text that isn't a date", () => {
    expect(utcTime("not a date")).toBe("not a date");
    expect(localTime("")).toBe("");
  });
});
