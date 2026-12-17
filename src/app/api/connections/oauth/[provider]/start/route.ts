import { cookies } from "next/headers";
import { OAUTH_COOKIE, OAUTH_COOKIE_MAX_AGE, OAUTH_COOKIE_PATH, startOAuth } from "@/lib/connectors/oauth-flow";
import { ConnectorError } from "@/lib/connectors/types";
import { listConnections } from "@/lib/connectors/store";
import { blockFor } from "@/lib/saas/limits";
import { connectorById } from "@/lib/connectors/registry";
import { canManageTeam, canRun, getCurrentSession } from "@/lib/saas/session";

// "Connect with QuickBooks / Xero" (D-81): sends an owner or admin to the provider to sign in.
export async function GET(request: Request, ctx: RouteContext<"/api/connections/oauth/[provider]/start">) {
  const { provider } = await ctx.params;
  const back = new URL("/settings/connections", request.url);
  const session = await getCurrentSession();
  if (!session) return seeOther(new URL("/login", request.url));
  try {
    // A user's own mailbox (D-115) is theirs to connect and doesn't count toward the plan's connectors.
    const personal = Boolean(connectorById(provider)?.mailbox);
    // A new connection counts toward the plan (D-99); signing in again to one already there doesn't.
    if (!personal && !(await listConnections(session.org.key)).some((c) => c.provider === provider)) {
      const overPlan = await blockFor(session.org, "connector");
      if (overPlan) throw new ConnectorError(overPlan.message);
    }
    const allowed = (personal ? canRun(session.access) : canManageTeam(session.access)) && session.org.status !== "suspended";
    const { url, cookie } = startOAuth(provider, session.org.key, allowed);
    (await cookies()).set(OAUTH_COOKIE, cookie, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: OAUTH_COOKIE_PATH, maxAge: OAUTH_COOKIE_MAX_AGE });
    return seeOther(url);
  } catch (error) {
    back.searchParams.set("error", error instanceof ConnectorError ? error.message : "Couldn't start the sign-in.");
    return seeOther(back);
  }
}

/** A plain 303, so the cookie set above is added to it (Response.redirect's headers are immutable). */
const seeOther = (to: URL | string) => new Response(null, { status: 303, headers: { Location: String(to) } });
