// Sandbox and production (D-104). Every connection is one or the other, and a workspace works in
// one mode at a time: in Sandbox mode Sawwi reads from and writes to sandbox connections only, so
// testing never touches the live ERP; in Production mode, production connections only.
// Client-safe: no server imports.

export type Environment = "production" | "sandbox";
export const ENVIRONMENTS: Environment[] = ["production", "sandbox"];
export const ENV_LABEL: Record<Environment, string> = { production: "Production", sandbox: "Sandbox" };

export const isEnvironment = (v: unknown): v is Environment => v === "production" || v === "sandbox";

const TEST_WORDS = /(^|[^a-z])(sandbox|test|testing|uat|dev|development|staging|qa|demo)([^a-z]|$)/i;

/**
 * A new connection's environment, from what the provider says about it: Business Central's
 * environment name, QuickBooks' sandbox flag, a NetSuite sandbox or release-preview account, Xero's
 * demo company; otherwise words like "sandbox" or "test" in the account name. The user can change it.
 */
export function detectEnvironment(provider: string, credentials: Record<string, string>, accountLabel: string): Environment {
  switch (provider) {
    case "business-central":
      return TEST_WORDS.test(credentials.environment ?? "") ? "sandbox" : "production";
    case "quickbooks":
      return credentials.environment === "sandbox" ? "sandbox" : "production";
    case "netsuite":
      return /_(SB|RP)\d*$/i.test(credentials.accountId ?? "") ? "sandbox" : "production";
    default:
      return TEST_WORDS.test(accountLabel) ? "sandbox" : "production";
  }
}

/** Why a connection can't be used right now, or undefined if it can. */
export function modeMismatch(connection: { accountLabel: string; environment: Environment }, mode: Environment): string | undefined {
  if (connection.environment === mode) return undefined;
  return `“${connection.accountLabel}” is a ${ENV_LABEL[connection.environment]} connection and this workspace is in ${ENV_LABEL[mode]} mode. Switch to ${ENV_LABEL[connection.environment]} in Settings → Connections to use it.`;
}
