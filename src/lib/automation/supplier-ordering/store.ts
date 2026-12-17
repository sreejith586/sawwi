import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db";
import type { ParsedDemand } from "./demand";
import type { NettingResult, NettingSettings } from "./netting";

// All SQL for supplier ordering (D-110, migration 14). Every query is scoped by org key, so a
// workspace wipe and the demo's daily reset clear it. A round keeps its demand file's merged lines
// and the netting worked out from them, as JSON: the dashboard reads one row.

export type RoundStatus = "draft";

/** Where the round's supply numbers came from, kept with them. */
export type RoundSources = {
  computedAt: string;
  pull: { id: string; connectionId: string; source: string; finishedAt: string; lines: number } | null;
  invoices: { counted: number; lines: number };
  settings: NettingSettings;
  /** Whether the ERP's item list was available to match the file's codes. */
  items: boolean;
};

export type Round = {
  id: string;
  orgKey: string;
  roundDate: string;
  seq: number;
  status: RoundStatus;
  demandFile: string;
  demand: ParsedDemand;
  result: NettingResult & { sources: RoundSources };
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
};

type Row = Record<string, string | number | null>;

const toRound = (r: Row): Round => ({
  id: String(r.id),
  orgKey: String(r.org_key),
  roundDate: String(r.round_date),
  seq: Number(r.seq),
  status: String(r.status) as RoundStatus,
  demandFile: String(r.demand_file),
  demand: JSON.parse(String(r.demand_json)) as ParsedDemand,
  result: JSON.parse(String(r.result_json)) as Round["result"],
  createdBy: r.created_by === null ? null : String(r.created_by),
  createdAt: String(r.created_at),
  updatedAt: String(r.updated_at),
});

const now = () => new Date().toISOString();

export async function getSettings(orgKey: string): Promise<Partial<NettingSettings> | undefined> {
  const r = await getDb().get<Row>("SELECT settings_json FROM ordering_settings WHERE org_key = ?", orgKey);
  return r ? (JSON.parse(String(r.settings_json)) as Partial<NettingSettings>) : undefined;
}

export async function saveSettings(orgKey: string, settings: NettingSettings) {
  await getDb().run(
    `INSERT INTO ordering_settings (org_key, settings_json, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (org_key) DO UPDATE SET settings_json = EXCLUDED.settings_json, updated_at = EXCLUDED.updated_at`,
    orgKey,
    JSON.stringify(settings),
    now(),
  );
}

/** The day's open round (nothing sent to suppliers yet), if any: a new file replaces its demand. */
export async function openRoundFor(orgKey: string, roundDate: string): Promise<Round | undefined> {
  const r = await getDb().get<Row>("SELECT * FROM ordering_rounds WHERE org_key = ? AND round_date = ? AND status = 'draft' ORDER BY seq DESC LIMIT 1", orgKey, roundDate);
  return r ? toRound(r) : undefined;
}

export async function createRound(orgKey: string, input: { roundDate: string; demandFile: string; demand: ParsedDemand; result: Round["result"]; createdBy: string | null }): Promise<Round> {
  const id = randomUUID();
  await getDb().tx(async (db) => {
    const last = await db.get<Row>("SELECT MAX(seq) AS seq FROM ordering_rounds WHERE org_key = ? AND round_date = ?", orgKey, input.roundDate);
    const t = now();
    await db.run(
      "INSERT INTO ordering_rounds (id, org_key, round_date, seq, status, demand_file, demand_json, result_json, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?)",
      id,
      orgKey,
      input.roundDate,
      Number(last?.seq ?? 0) + 1,
      input.demandFile,
      JSON.stringify(input.demand),
      JSON.stringify(input.result),
      input.createdBy,
      t,
      t,
    );
  });
  return (await getRound(orgKey, id))!;
}

export async function replaceDemand(orgKey: string, id: string, demandFile: string, demand: ParsedDemand, result: Round["result"]) {
  await getDb().run("UPDATE ordering_rounds SET demand_file = ?, demand_json = ?, result_json = ?, updated_at = ? WHERE id = ? AND org_key = ?", demandFile, JSON.stringify(demand), JSON.stringify(result), now(), id, orgKey);
}

export async function saveResult(orgKey: string, id: string, result: Round["result"]) {
  await getDb().run("UPDATE ordering_rounds SET result_json = ?, updated_at = ? WHERE id = ? AND org_key = ?", JSON.stringify(result), now(), id, orgKey);
}

export async function getRound(orgKey: string, id: string): Promise<Round | undefined> {
  const r = await getDb().get<Row>("SELECT * FROM ordering_rounds WHERE id = ? AND org_key = ?", id, orgKey);
  return r ? toRound(r) : undefined;
}

export async function latestRound(orgKey: string): Promise<Round | undefined> {
  const r = await getDb().get<Row>("SELECT * FROM ordering_rounds WHERE org_key = ? ORDER BY round_date DESC, seq DESC LIMIT 1", orgKey);
  return r ? toRound(r) : undefined;
}

export type RoundSummary = { id: string; roundDate: string; seq: number; demandFile: string; updatedAt: string };

export async function listRounds(orgKey: string, limit = 14): Promise<RoundSummary[]> {
  const rows = await getDb().all<Row>("SELECT id, round_date, seq, demand_file, updated_at FROM ordering_rounds WHERE org_key = ? ORDER BY round_date DESC, seq DESC LIMIT ?", orgKey, limit);
  return rows.map((r) => ({ id: String(r.id), roundDate: String(r.round_date), seq: Number(r.seq), demandFile: String(r.demand_file), updatedAt: String(r.updated_at) }));
}
