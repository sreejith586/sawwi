"use client";

import { useState } from "react";
import { buttonClass } from "@/components/ui";

/** Pictures load as you scroll, so this loads them all before it opens the print window. */
export function PrintButton() {
  const [busy, setBusy] = useState(false);
  const print = async () => {
    setBusy(true);
    const pictures = [...document.querySelectorAll<HTMLImageElement>("main img")];
    for (const p of pictures) p.loading = "eager";
    const loaded = pictures.map(
      (p) =>
        new Promise<unknown>((done) => {
          if (p.complete) return done(null);
          p.addEventListener("load", done, { once: true });
          p.addEventListener("error", done, { once: true });
        }),
    );
    await Promise.race([Promise.all(loaded), new Promise((r) => setTimeout(r, 20_000))]);
    setBusy(false);
    window.print();
  };
  return (
    <button type="button" onClick={() => void print()} disabled={busy} className={buttonClass("primary")}>
      {busy ? "Getting the pictures…" : "Print or save as PDF"}
    </button>
  );
}
