import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { pushTargets } from "@/lib/automation/purchase-invoices/service";
import * as runStore from "@/lib/runs/store";
import { detectEnvironment, modeMismatch } from "./environment";
import { DEMO_BC_CREDENTIALS, mockBusinessCentral } from "./mock/business-central";
import { openPoSources, startPull } from "./open-pos";
import { addConnection, openConnection, pullIntoRun } from "./service";
import { importSources } from "./sources";
import * as store from "./store";
import { ModeMismatchError, type ConnectorDeps } from "./types";

// Sandbox and production (D-104): connections are one or the other, and a workspace uses only the
// ones of its mode. Against the in-process mock Business Central; nothing calls Microsoft.

const deps: ConnectorDeps = { fetch: mockBusinessCentral({ pageSize: 50 }), sleep: async () => {} };
const october = { from: "2026-10-01", to: "2026-10-31" };

beforeAll(() => {
  process.env.SAWWI_CONNECTOR_KEY = randomBytes(32).toString("base64");
});

describe("which environment a connection is", () => {
  it("reads it from what the provider says, else from the account name", () => {
    expect(detectEnvironment("business-central", { environment: "Sandbox" }, "")).toBe("sandbox");
    expect(detectEnvironment("business-central", { environment: "UAT-2" }, "")).toBe("sandbox");
    expect(detectEnvironment("business-central", { environment: "Production" }, "Acme (Production)")).toBe("production");
    expect(detectEnvironment("business-central", { environment: "Latest" }, "")).toBe("production"); // "test" only as a word
    expect(detectEnvironment("quickbooks", { environment: "sandbox" }, "Acme")).toBe("sandbox");
    expect(detectEnvironment("quickbooks", { environment: "production" }, "Acme (Sandbox)")).toBe("production"); // the flag wins
    expect(detectEnvironment("netsuite", { accountId: "1234567_SB1" }, "")).toBe("sandbox");
    expect(detectEnvironment("netsuite", { accountId: "1234567" }, "")).toBe("production");
    expect(detectEnvironment("xero", {}, "Demo Company (Global)")).toBe("sandbox");
    expect(detectEnvironment("shopify", {}, "acme-test.myshopify.com")).toBe("sandbox");
    expect(detectEnvironment("shopify", {}, "acme.myshopify.com")).toBe("production");
  });

  it("says plainly why a connection of the other environment can't be used", () => {
    expect(modeMismatch({ accountLabel: "Acme (Sandbox)", environment: "sandbox" }, "sandbox")).toBeUndefined();
    expect(modeMismatch({ accountLabel: "Acme (Sandbox)", environment: "sandbox" }, "production")).toBe(
      "“Acme (Sandbox)” is a Sandbox connection and this workspace is in Production mode. Switch to Sandbox in Settings → Connections to use it.",
    );
  });
});

describe("a workspace's mode", () => {
  const ORG = "env-org";

  it("starts in Production, and the first connection sets it", async () => {
    expect(await store.getWorkspaceMode(ORG)).toBe("production");
    const bc = await addConnection(ORG, "business-central", { ...DEMO_BC_CREDENTIALS }, null, deps);
    expect(bc.environment).toBe("sandbox");
    expect(await store.getWorkspaceMode(ORG)).toBe("sandbox");
    // A second connection doesn't switch it.
    await store.setWorkspaceMode(ORG, "production", null);
    await addConnection(ORG, "business-central", { ...DEMO_BC_CREDENTIALS, company: "Sawwi Demo Store LLC" }, null, deps).catch(() => undefined);
    expect(await store.getWorkspaceMode(ORG)).toBe("production");
    await store.setWorkspaceMode(ORG, "sandbox", null);
  });

  it("offers only the mode's connections, everywhere", async () => {
    const [bc] = await store.listConnections(ORG);
    expect((await importSources(ORG)).map((s) => s.connectionId)).toContain(bc.id);
    expect((await pushTargets(ORG)).map((t) => t.connectionId)).toContain(bc.id);
    expect((await openPoSources(ORG)).map((s) => s.connectionId)).toContain(bc.id);

    await store.setWorkspaceMode(ORG, "production", null);
    expect(await importSources(ORG)).toEqual([]);
    expect(await pushTargets(ORG)).toEqual([]);
    expect(await openPoSources(ORG)).toEqual([]);
    await store.setWorkspaceMode(ORG, "sandbox", null);
  });

  it("refuses a connection of the other environment on the server, without flagging it as broken", async () => {
    const [bc] = await store.listConnections(ORG);
    await store.setWorkspaceMode(ORG, "production", null);
    await expect(openConnection(ORG, bc.id, deps)).rejects.toBeInstanceOf(ModeMismatchError);
    const run = await runStore.createRun(ORG, "p2p-three-way-match");
    await expect(pullIntoRun(run, "po", bc.id, "purchase_order_lines", october, { countries: ["AE"] }, deps)).rejects.toThrow(/Sandbox connection and this workspace is in Production mode/);
    await expect(startPull(ORG, bc.id, null)).rejects.toThrow(/can't list open purchase orders/);
    expect((await store.getConnection(ORG, bc.id))?.status).toBe("connected");

    // Marking the connection Production makes it usable in Production mode.
    await store.setConnectionEnvironment(ORG, bc.id, "production");
    expect((await openConnection(ORG, bc.id, deps)).accountLabel).toBe(bc.accountLabel);
    expect(await pullIntoRun(run, "po", bc.id, "purchase_order_lines", october, { countries: ["AE"] }, deps)).toEqual({ rows: 4 });
  });

  it("is kept per workspace", async () => {
    await store.setWorkspaceMode("env-other", "sandbox", null);
    expect(await store.getWorkspaceMode("env-other")).toBe("sandbox");
    expect(await store.getWorkspaceMode("env-third")).toBe("production");
  });
});
