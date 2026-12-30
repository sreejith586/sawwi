import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_COOKIE } from "./cookies";
import * as store from "./store";

// The Free plan is for one person (D-132): only the owner can make changes; nobody loses access to look.

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (k: string) => (jar.has(k) ? { value: jar.get(k) } : undefined), set: () => undefined }) }));
vi.mock("next/server", () => ({ connection: async () => undefined }));

const { canManageTeam, canRun, getCurrentSession, runBlocker } = await import("./session");

const env = process.env as Record<string, string | undefined>;
let dir: string;
let org: store.Org;
const tokens: Record<string, string> = {};
beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "sawwi-owner-"));
  env.SAWWI_DATA_DIR = dir;
  org = await store.createOrg("Team Co", -1);
  for (const role of ["owner", "admin", "editor"] as const) {
    const user = await store.createUser(`${role}@team.test`, role, "hash");
    await store.addMembership(org.id, user.id, role);
    tokens[role] = (await store.createSession(user.id, org.id)).token;
  }
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));
beforeEach(async () => {
  await store.setSetting("paywallEnabled", true);
  await store.setOrgPlan(org.id, "free");
});
const as = (role: string) => jar.set(SESSION_COOKIE, tokens[role]);

describe("one person on Free (D-132)", () => {
  it("lets the owner work, and everyone else only look", async () => {
    as("owner");
    expect(await runBlocker("work")).toBeUndefined();
    for (const role of ["admin", "editor"]) {
      as(role);
      const s = (await getCurrentSession())!;
      expect(s).toMatchObject({ access: "viewer", role });
      expect(canRun(s.access)).toBe(false);
      expect(await runBlocker("work")).toMatchObject({ reason: "member_limit", message: expect.stringContaining("one person") });
    }
  });

  it("still lets an admin upgrade and manage the team", async () => {
    as("admin");
    expect(canManageTeam((await getCurrentSession())!.role)).toBe(true);
  });

  it("gives everyone their access back on a paid plan, and locks nobody while the paywall is off", async () => {
    as("editor");
    await store.setOrgPlan(org.id, "starter");
    expect((await getCurrentSession())!.access).toBe("editor");
    await store.setOrgPlan(org.id, "free");
    await store.setSetting("paywallEnabled", false);
    expect((await getCurrentSession())!.access).toBe("editor");
  });
});
