import { COMPANY } from "@/lib/company";

// The Agentic Resource Discovery manifest (D-131): tells AI agents and registries what they can use here.
// Specification: https://agenticresourcediscovery.org/spec/. List only what exists: Sawwi has no public agent or MCP server.
// Served at two addresses. Readers may fetch both and compare them, so both answer the same.

export function ardManifest(origin: string) {
  return {
    specVersion: "0.9", // of the AI Catalog format that ARD 1.0 builds on
    host: { displayName: `Sawwi by ${COMPANY.legalName}`, documentationUrl: `${origin}/developers` },
    entries: [
      {
        identifier: `urn:air:${new URL(origin).hostname}:rest-api`,
        displayName: "Sawwi API",
        type: "application/vnd.oai.openapi+json",
        url: `${origin}/api/v1/openapi.json`,
        description: "Read-only REST API to a workspace's own reconciliation results, exceptions, purchase invoices, marketplace settlements, COD remittances and supplier orders in Sawwi. Needs an API key from that workspace.",
        representativeQueries: ["which orders did the marketplace pay short in Sawwi", "list purchase invoices waiting for approval in Sawwi", "show COD remittances with missing cash in Sawwi"],
      },
    ],
  };
}

export const ardResponse = (origin: string) =>
  new Response(JSON.stringify(ardManifest(origin), null, 2), { headers: { "content-type": "application/ai-catalog+json", "access-control-allow-origin": "*", "cache-control": "public, max-age=3600" } });
