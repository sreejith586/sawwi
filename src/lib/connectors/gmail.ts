import { appFromEnv, parseTokens, type OAuthTokens } from "./oauth";
import { ConnectorError, type Connector, type ConnectorDeps, type MailMessage, type OAuthApp } from "./types";

// Gmail (D-114): a mailbox, not a report source. Supplier ordering reads the threads with a
// round's suppliers and sends the messages a person approved, in the same thread.
//
// Auth: OAuth 2.0 authorization code with Google (D-81's flow). Sawwi's app keys come from
// SAWWI_GOOGLE_CLIENT_ID / _SECRET; the redirect URI to register is
// <APP_URL>/api/connections/oauth/gmail/callback. Scopes are the narrowest that work:
// gmail.readonly (read threads and attachments) and gmail.send (send, nothing else: no deleting,
// no labels, no drafts in the mailbox). SAWWI_GMAIL_SCOPES overrides them. access_type=offline
// with prompt=consent gets a refresh token; Google doesn't rotate it, and a refresh answer has
// none, so the stored one is kept.
//
// Docs: https://developers.google.com/identity/protocols/oauth2/web-server
//       https://developers.google.com/gmail/api/reference/rest

export const GOOGLE_AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GMAIL_API = "https://gmail.googleapis.com/gmail/v1/users/me";
export const GMAIL_DEFAULT_SCOPES = "https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send";
const MAX_ATTEMPTS = 5;
const EARLY_MS = 2 * 60_000;
const MAX_TEXT = 20_000;

export type GmailCredentials = OAuthTokens & { email: string };

const gmailApp = () => appFromEnv("SAWWI_GOOGLE_CLIENT_ID", "SAWWI_GOOGLE_CLIENT_SECRET");
const gmailScopes = () => (process.env.SAWWI_GMAIL_SCOPES ?? "").trim() || GMAIL_DEFAULT_SCOPES;

type Doc = Record<string, unknown>;
type TokenReply = { access_token?: string; refresh_token?: string; expires_in?: number; error?: string; error_description?: string };

/** Google's token endpoint, with the app's keys in the form (Google's documented way). */
async function googleToken(app: OAuthApp, form: Record<string, string>, deps: ConnectorDeps, keepRefresh?: string): Promise<OAuthTokens> {
  const body = new URLSearchParams({ ...form, client_id: app.clientId, client_secret: app.clientSecret }).toString();
  for (let attempt = 1; ; attempt++) {
    const res = await deps.fetch(GOOGLE_TOKEN_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body });
    if ((res.status === 429 || res.status >= 500) && attempt < MAX_ATTEMPTS) {
      await deps.sleep(1000 * attempt);
      continue;
    }
    const json = (await res.json().catch(() => ({}))) as TokenReply;
    const refreshToken = json.refresh_token || keepRefresh;
    if (res.ok && json.access_token && refreshToken) return { accessToken: json.access_token, refreshToken, expiresAt: String(Date.now() + Number(json.expires_in ?? 3600) * 1000) };
    if (res.ok && json.access_token) throw new ConnectorError("Google didn't give Sawwi lasting access. Remove Sawwi under your Google Account → Security → Third-party access, then connect again.");
    if (json.error === "invalid_grant") throw new ConnectorError("Gmail sign-in has expired or was revoked. Remove this connection and connect again.");
    if (json.error === "invalid_client" || json.error === "unauthorized_client") throw new ConnectorError("Google didn't accept Sawwi's app keys. The server's Google app settings need checking.");
    throw new ConnectorError(`Gmail sign-in failed (HTTP ${res.status}${json.error ? `: ${json.error}` : ""}).`);
  }
}

async function accessToken(creds: GmailCredentials, deps: ConnectorDeps, now = Date.now()): Promise<string> {
  if (creds.accessToken && Number(creds.expiresAt) - EARLY_MS > now) return creds.accessToken;
  const app = gmailApp();
  if (!app) throw new ConnectorError("Gmail isn't set up on this server, so Sawwi can't renew the sign-in.");
  const tokens = await googleToken(app, { grant_type: "refresh_token", refresh_token: creds.refreshToken }, deps, creds.refreshToken);
  Object.assign(creds, tokens);
  await deps.saveCredentials?.({ ...creds });
  return tokens.accessToken;
}

async function call(creds: GmailCredentials, deps: ConnectorDeps, path: string, init: { method: string; body?: unknown } = { method: "GET" }): Promise<Doc> {
  const url = `${GMAIL_API}${path}`;
  const token = await accessToken(creds, deps);
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, Accept: "application/json" };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  for (let attempt = 1; ; attempt++) {
    const res = await deps.fetch(url, { method: init.method, headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) });
    if (res.status === 401) throw new ConnectorError("Gmail rejected the sign-in. Remove this connection and connect again.");
    if (res.status === 403) {
      const j = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      throw new ConnectorError(`Gmail didn't allow this${j.error?.message ? `: ${j.error.message}` : ""}. The connection may be missing a permission; connect again.`);
    }
    if (res.status === 429 || res.status >= 500) {
      if (attempt >= MAX_ATTEMPTS) throw new ConnectorError(`Gmail is busy (HTTP ${res.status}). Try again in a minute.`);
      const after = Number(res.headers.get("Retry-After"));
      await deps.sleep(Number.isFinite(after) && after > 0 ? Math.min(after, 60) * 1000 : 1000 * attempt);
      continue;
    }
    const json = (await res.json().catch(() => ({}))) as Doc & { error?: { message?: string } };
    if (!res.ok) throw new ConnectorError(`Gmail: ${json.error?.message || `HTTP ${res.status}`}`);
    return json;
  }
}

// ─── Reading messages ─────────────────────────────────────────────────────────

type Part = { mimeType?: string; filename?: string; headers?: { name: string; value: string }[]; body?: { data?: string; size?: number; attachmentId?: string }; parts?: Part[] };

const b64url = (s: string) => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");

/** "Name <a@b.com>" → { name, email }. */
export function address(v: string): { name: string; email: string } {
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(v);
  if (m) return { name: m[1].trim(), email: m[2].trim().toLowerCase() };
  return { name: "", email: v.trim().toLowerCase() };
}
const addresses = (v: string) => (v ? v.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map((x) => address(x).email).filter((e) => e.includes("@")) : []);

/** HTML to readable text: block ends to newlines, tags dropped, common entities decoded. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h\d)>/gi, "\n")
    .replace(/<\/t[dh]>/gi, "\t")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** A Gmail message resource (format=full) as a MailMessage. */
export function toMailMessage(d: Doc, self: string): MailMessage {
  const payload = (d.payload ?? {}) as Part;
  const header = (n: string) => payload.headers?.find((h) => h.name.toLowerCase() === n)?.value ?? "";
  let plain = "";
  let html = "";
  const attachments: MailMessage["attachments"] = [];
  const walk = (p: Part) => {
    if (p.filename && p.body?.attachmentId) attachments.push({ id: p.body.attachmentId, name: p.filename, mime: p.mimeType ?? "", size: Number(p.body.size ?? 0) });
    else if (p.mimeType === "text/plain" && p.body?.data && !plain) plain = b64url(p.body.data);
    else if (p.mimeType === "text/html" && p.body?.data && !html) html = b64url(p.body.data);
    for (const c of p.parts ?? []) walk(c);
  };
  walk(payload);
  const from = address(header("from"));
  const internal = Number(d.internalDate);
  const dated = Date.parse(header("date"));
  return {
    id: String(d.id),
    threadId: String(d.threadId),
    rfcId: header("message-id"),
    from: from.email,
    fromName: from.name,
    to: addresses(header("to")),
    cc: addresses(header("cc")),
    subject: header("subject"),
    date: new Date(Number.isFinite(internal) && internal > 0 ? internal : Number.isFinite(dated) ? dated : Date.now()).toISOString(),
    snippet: String(d.snippet ?? ""),
    text: (plain || htmlToText(html)).slice(0, MAX_TEXT),
    attachments,
    outgoing: from.email === self.toLowerCase() || ((d.labelIds as string[] | undefined) ?? []).includes("SENT"),
  };
}

// ─── The connector ─────────────────────────────────────────────────────────────

export const gmail: Connector<GmailCredentials> = {
  id: "gmail",
  label: "Gmail",
  description: "Read supplier replies and send price requests and orders from your own mailbox, only after you approve each one.",
  fields: [],
  reports: [],

  oauth: {
    app: gmailApp,
    envVars: ["SAWWI_GOOGLE_CLIENT_ID", "SAWWI_GOOGLE_CLIENT_SECRET"],
    authorizeUrl(app, redirectUri, state) {
      const q = new URLSearchParams({ response_type: "code", client_id: app.clientId, redirect_uri: redirectUri, scope: gmailScopes(), state, access_type: "offline", prompt: "consent", include_granted_scopes: "true" });
      return `${GOOGLE_AUTHORIZE_URL}?${q}`;
    },
    async complete(app, query, redirectUri, deps) {
      const code = query.get("code") ?? "";
      if (!code) throw new ConnectorError("Google didn't send a sign-in code. Try connecting again.");
      const granted = (query.get("scope") ?? "").split(/\s+/);
      if (query.get("scope") && !granted.some((s) => s.endsWith("/gmail.readonly"))) throw new ConnectorError("Sawwi needs to read your mail to find supplier replies. Connect again and tick that permission.");
      const tokens = await googleToken(app, { grant_type: "authorization_code", code, redirect_uri: redirectUri }, deps);
      const profile = await call({ ...tokens, email: "" }, deps, "/profile");
      return { ...tokens, email: String(profile.emailAddress ?? "").toLowerCase() };
    },
  },

  parseCredentials(input) {
    const email = (input.email ?? "").trim().toLowerCase();
    if (!email.includes("@")) throw new ConnectorError("Connect Gmail with the “Connect with Gmail” button.");
    return { ...parseTokens(input, "Gmail"), email };
  },

  async test(creds, deps) {
    const profile = await call(creds, deps, "/profile");
    return { accountLabel: String(profile.emailAddress ?? creds.email) };
  },

  async pull() {
    throw new ConnectorError("Gmail is a mailbox, not a report source.");
  },

  mailbox: {
    async threads(creds, query, max, deps) {
      const out: MailMessage[][] = [];
      for (const id of await gmail.mailbox!.listThreads(creds, query, max, deps)) out.push(await gmail.mailbox!.thread(creds, id, deps));
      return out;
    },
    async listThreads(creds, query, max, deps) {
      const list = await call(creds, deps, `/threads?${new URLSearchParams({ q: query, maxResults: String(Math.min(max, 100)) })}`);
      return ((list.threads as Doc[] | undefined) ?? []).map((t) => String(t.id));
    },
    async thread(creds, id, deps) {
      const t = await call(creds, deps, `/threads/${encodeURIComponent(id)}?format=full`);
      return ((t.messages as Doc[] | undefined) ?? []).map((m) => toMailMessage(m, creds.email));
    },
    async attachment(creds, messageId, attachmentId, deps) {
      const a = await call(creds, deps, `/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`);
      return new Uint8Array(Buffer.from(String(a.data ?? "").replace(/-/g, "+").replace(/_/g, "/"), "base64"));
    },
    async send(creds, raw, threadId, deps) {
      const r = await call(creds, deps, "/messages/send", { method: "POST", body: { raw, ...(threadId ? { threadId } : {}) } });
      return { id: String(r.id), threadId: String(r.threadId) };
    },
  },
};
