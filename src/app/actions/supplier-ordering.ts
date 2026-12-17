"use server";

import { refresh } from "next/cache";
import { ConnectorError } from "@/lib/connectors/types";
import { isDemoOrg } from "@/lib/demo/demo";
import { canRun, getCurrentSession, runBlocker } from "@/lib/saas/session";
import * as service from "@/lib/automation/supplier-ordering/service";

// Supplier ordering (D-110). Starting a round goes through runBlocker(); working it out again and
// settings need edit rights. Viewers look and download only.

type Fail = { error: string };

const message = (error: unknown) => (error instanceof service.OrderingError || error instanceof ConnectorError ? error.message : "Something went wrong. Try again.");

async function canEdit(): Promise<string | undefined> {
  const session = await getCurrentSession();
  return session && canRun(session.access) ? session.org.key : undefined;
}

export async function loadSampleDemandAction(clientDate: string): Promise<{ roundId?: string } & Partial<Fail>> {
  const blocked = await runBlocker("work");
  if (blocked) return { error: blocked.message };
  const session = (await getCurrentSession())!;
  if (!isDemoOrg(session.org.key)) return { error: "The sample is for the demo store. Upload your own sleeping orders file here." };
  try {
    const round = await service.captureSample(session.org.key, session.user.id, clientDate);
    refresh();
    return { roundId: round.id };
  } catch (error) {
    return { error: message(error) };
  }
}

export async function pullSalesOrdersAction(connectionId: string, clientDate: string): Promise<{ roundId?: string } & Partial<Fail>> {
  const blocked = await runBlocker("work");
  if (blocked) return { error: blocked.message };
  const session = (await getCurrentSession())!;
  try {
    const round = await service.pullSalesOrders(session.org.key, session.user.id, connectionId, clientDate);
    refresh();
    return { roundId: round.id };
  } catch (error) {
    if (!(error instanceof service.OrderingError || error instanceof ConnectorError)) console.error("Pull open sales orders failed", error);
    return { error: message(error) };
  }
}

export async function recomputeRoundAction(roundId: string): Promise<Partial<Fail>> {
  const orgKey = await canEdit();
  if (!orgKey) return { error: "Viewers can't change this." };
  try {
    await service.recompute(orgKey, roundId);
    refresh();
    return {};
  } catch (error) {
    return { error: message(error) };
  }
}

export async function updateOrderingSettingsAction(input: service.SettingsInput, roundId?: string): Promise<Partial<Fail>> {
  const orgKey = await canEdit();
  if (!orgKey) return { error: "Viewers can't change this." };
  try {
    await service.updateSettings(orgKey, input, roundId);
    refresh();
    return {};
  } catch (error) {
    return { error: message(error) };
  }
}
