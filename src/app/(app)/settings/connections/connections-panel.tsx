"use client";

import { LimitText } from "@/components/billing/limit-text";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useActionState, useEffect, useState, useTransition } from "react";
import { addConnectionAction, removeConnectionAction, setConnectionEnvironmentAction, setWorkspaceModeAction, type ConnectionActionState } from "@/app/actions/connections";
import { ENV_LABEL, ENVIRONMENTS, type Environment } from "@/lib/connectors/environment";
import { Pill } from "@/components/data-table";
import { QueryTable, type QueryColumn } from "@/components/query-table";
import { buttonClass } from "@/components/ui";
import { track } from "@/lib/analytics/track";
import { SYNC_SEARCH } from "@/lib/connectors/columns";
import type { SyncRow } from "@/lib/connectors/rows";
import type { CredentialField } from "@/lib/connectors/types";

const when = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const field = "h-9 w-full rounded-lg border border-border bg-surface px-3 text-sm text-foreground outline-none focus:border-foreground/40";

export type ConnectorOption = {
  id: string;
  label: string;
  description: string;
  fields: CredentialField[];
  /** Connected by signing in at the provider (D-81); `ready` is false until the server has its app keys. */
  oauth?: { ready: boolean; envVars: string[] };
};

/** The result of a "Connect with …" sign-in, which comes back as ?connected= or ?error= (D-81). */
export function OAuthResult() {
  const params = useSearchParams();
  const connected = params.get("connected");
  const error = params.get("error");
  // Once per return from the provider; the account name and message are never sent.
  useEffect(() => {
    if (connected) track("connector_connect", { provider: "oauth" });
    else if (error) track("connector_connect_failed", { provider: "oauth" });
  }, [connected, error]);
  if (error) {
    return (
      <p role="alert" className="rounded-lg border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">
        <LimitText text={error} />
      </p>
    );
  }
  if (!connected) return null;
  return (
    <p role="status" className="rounded-lg border border-success/30 bg-success/5 px-4 py-3 text-sm text-success">
      Connected to {connected}.
    </p>
  );
}
export type ConnectionItem = { id: string; provider: string; accountLabel: string; status: string; lastError: string | null; lastSyncAt: string | null; createdAt: string; environment: Environment };

const ENV_HINT: Record<Environment, string> = {
  production: "Your live ERP and stores. Imports, matching and pushes use production connections only.",
  sandbox: "For testing. Imports, matching and pushes use sandbox connections only; nothing reaches your live systems.",
};

/** Sandbox or Production for the whole workspace (D-104), with what each mode uses. */
export function ModeSwitch({ mode, counts, canManage }: { mode: Environment; counts: Record<Environment, number>; canManage: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  const sandbox = mode === "sandbox";
  return (
    <section className={`rounded-xl border p-4 ${sandbox ? "border-warn/40 bg-warn-soft/60" : "border-success/30 bg-success-soft/50"}`}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium uppercase tracking-wide text-muted">This workspace is in</p>
          <p className={`text-lg font-semibold ${sandbox ? "text-warn" : "text-success"}`}>{ENV_LABEL[mode]} mode</p>
        </div>
        <div role="radiogroup" aria-label="Sandbox or Production" className="flex rounded-lg border border-border bg-surface p-0.5">
          {ENVIRONMENTS.map((env) => (
            <button
              key={env}
              type="button"
              role="radio"
              aria-checked={mode === env}
              disabled={!canManage || pending || mode === env}
              onClick={() => {
                const confirmText =
                  env === "production"
                    ? `Switch to Production? Imports and pushes will use your ${counts.production} production connection${counts.production === 1 ? "" : "s"}, including your live ERP.`
                    : `Switch to Sandbox? Imports and pushes will use your ${counts.sandbox} sandbox connection${counts.sandbox === 1 ? "" : "s"} only.`;
                if (!confirm(confirmText)) return;
                track("settings_change", { setting: "workspace_mode", value: env });
                start(async () => setError((await setWorkspaceModeAction(env)).error));
              }}
              className={`rounded-md px-3 py-1.5 text-sm ${mode === env ? (env === "sandbox" ? "bg-warn-soft font-semibold text-warn" : "bg-success-soft font-semibold text-success") : "text-muted hover:text-foreground disabled:hover:text-muted"}`}
            >
              {ENV_LABEL[env]} <span className="text-xs font-normal text-muted">{counts[env]}</span>
            </button>
          ))}
        </div>
      </div>
      <p className="mt-2 text-sm text-muted">{ENV_HINT[mode]}</p>
      {!canManage && <p className="mt-1 text-xs text-muted">Only owners and admins can switch.</p>}
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
    </section>
  );
}

export function AddConnection({ connectors }: { connectors: ConnectorOption[] }) {
  const [provider, setProvider] = useState(connectors[0]?.id ?? "");
  const [values, setValues] = useState<Record<string, string>>({});
  const [state, action, pending] = useActionState<ConnectionActionState, FormData>(async (prev, form) => {
    const result = await addConnectionAction(prev, form);
    const provider = String(form.get("provider") ?? "");
    if (result.added) setValues({}); // keep the source, clear what was typed
    track(result.added ? "connector_connect" : "connector_connect_failed", { provider });
    return result;
  }, {});
  const [, startSubmit] = useTransition();
  const c = connectors.find((x) => x.id === provider);
  return (
    // Submitted by hand rather than with `action=`, so React doesn't reset the fields (and the
    // source picker) behind our state after each attempt.
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        startSubmit(() => action(form));
      }}
      autoComplete="off"
      className="space-y-4 rounded-xl border border-border bg-surface shadow-xs p-5"
    >
      <label className="block text-sm">
        <span className="font-medium">Source</span>
        <select
          name="provider"
          value={provider}
          onChange={(e) => {
            setProvider(e.target.value);
            setValues({});
          }}
          className={`${field} mt-1.5`}
        >
          {connectors.map((x) => (
            <option key={x.id} value={x.id}>
              {x.label}
            </option>
          ))}
        </select>
        {c && <span className="mt-1 block text-xs text-muted">{c.description}</span>}
      </label>
      {c?.oauth ? (
        <div className="flex flex-wrap items-center gap-3">
          {c.oauth.ready ? (
            // A plain link: the sign-in leaves Sawwi and comes back to this page.
            <a href={`/api/connections/oauth/${c.id}/start`} className={buttonClass("primary")}>
              Connect with {c.label}
            </a>
          ) : (
            <span className="text-sm text-muted">
              {c.label} isn&rsquo;t set up on this server yet: it needs Sawwi&rsquo;s app keys ({c.oauth.envVars.map((v) => <code key={v} className="mx-0.5">{v}</code>)}).
            </span>
          )}
          <span className="text-xs text-muted">You sign in at {c.label} and pick the company. Sawwi gets read-only access and stores it encrypted.</span>
        </div>
      ) : null}
      {c?.oauth ? null : c?.fields.map((f) => (
        <label key={`${provider}-${f.key}`} className="block text-sm">
          <span className="font-medium">
            {f.label}
            {f.optional && <span className="font-normal text-muted"> (optional)</span>}
          </span>
          <input
            name={f.key}
            type={f.secret ? "password" : "text"}
            placeholder={f.placeholder}
            required={!f.optional}
            value={values[f.key] ?? ""}
            onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
            autoComplete="off"
            spellCheck={false}
            className={`${field} mt-1.5`}
          />
          {f.help && <span className="mt-1 block text-xs text-muted">{f.help}</span>}
        </label>
      ))}
      <div className={`flex flex-wrap items-center gap-3 ${c?.oauth ? "hidden" : ""}`}>
        <button type="submit" disabled={pending || !c || !!c.oauth} className={buttonClass("primary")}>
          {pending ? "Checking…" : "Test and connect"}
        </button>
        <span className="text-xs text-muted">Sawwi checks the credentials with a read-only call, then stores them encrypted. Secrets are never shown again.</span>
      </div>
      {state.error && (
        <p role="alert" className="text-sm text-danger">
          <LimitText text={state.error} />
        </p>
      )}
      {state.added && (
        <p role="status" className="text-sm text-success">
          Connected to {state.added}.
        </p>
      )}
    </form>
  );
}

export function ConnectionList({ items, canManage, labels = {}, mode }: { items: ConnectionItem[]; canManage: boolean; labels?: Record<string, string>; mode: Environment }) {
  const [pending, start] = useTransition();
  if (items.length === 0) return <p className="text-sm text-muted">No connections yet.</p>;
  return (
    <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface shadow-xs">
      {items.map((c) => (
        <li key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{c.accountLabel}</p>
            <p className="text-xs text-muted">
              {labels[c.provider] ?? c.provider} · connected {when(c.createdAt)}
              {c.lastSyncAt ? ` · last import ${when(c.lastSyncAt)}` : " · not used yet"}
            </p>
            {c.lastError && <p className="mt-1 text-xs text-danger">{c.lastError}</p>}
          </div>
          {canManage ? (
            <select
              aria-label={`Environment of ${c.accountLabel}`}
              value={c.environment}
              disabled={pending}
              onChange={(e) => {
                const env = e.target.value;
                track("settings_change", { setting: "connection_environment", value: env });
                start(async () => void (await setConnectionEnvironmentAction(c.id, env)));
              }}
              className={`h-7 rounded-full border px-2 text-xs font-medium ${c.environment === "sandbox" ? "border-warn/40 bg-warn-soft text-warn" : "border-success/30 bg-success-soft text-success"}`}
            >
              {ENVIRONMENTS.map((env) => (
                <option key={env} value={env}>
                  {ENV_LABEL[env]}
                </option>
              ))}
            </select>
          ) : (
            <Pill tone={c.environment === "sandbox" ? "high" : "ok"}>{ENV_LABEL[c.environment]}</Pill>
          )}
          {c.environment === mode ? (
            <Pill tone={c.status === "connected" ? "ok" : "high"}>{c.status === "connected" ? "Connected" : "Needs attention"}</Pill>
          ) : (
            <span className="text-xs text-muted">Not used in {ENV_LABEL[mode]} mode</span>
          )}
          {canManage && (
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                if (confirm("Remove this connection? Sawwi deletes its stored credentials. Files already imported stay in their runs.")) {
                  track("connector_disconnect", { provider: c.provider });
                  start(() => removeConnectionAction(c.id));
                }
              }}
              className="text-sm text-muted hover:text-danger disabled:opacity-40"
            >
              Remove
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

const syncColumns: QueryColumn<SyncRow>[] = [
  { key: "at", header: "When", render: (r) => <span className="whitespace-nowrap text-muted">{when(r.at)}</span> },
  { key: "connection", header: "Connection" },
  { key: "report", header: "Report" },
  { key: "from", header: "Period", render: (r) => <span className="whitespace-nowrap">{r.from} → {r.to}</span> },
  { key: "rows", header: "Rows", align: "right", render: (r) => r.rows.toLocaleString("en-US") },
  {
    key: "status",
    header: "Status",
    render: (r) => (
      <span title={r.error || undefined}>
        <Pill tone={r.status === "Imported" ? "ok" : "high"}>{r.status}</Pill>
      </span>
    ),
  },
  {
    key: "runId",
    header: "Run",
    sortable: false,
    render: (r) =>
      r.runId ? (
        <Link href={`/runs/${r.runId}`} className="text-muted hover:text-foreground hover:underline">
          Open
        </Link>
      ) : (
        ""
      ),
  },
];

export function SyncHistory({ rows }: { rows: SyncRow[] }) {
  return (
    <QueryTable
      rows={rows}
      columns={syncColumns}
      searchFields={[...SYNC_SEARCH]}
      searchPlaceholder="Search imports"
      filters={[
        { key: "status", label: "Status", allLabel: "All statuses" },
        { key: "connection", label: "Connection", allLabel: "All connections" },
      ]}
      initialSort={{ sort: "at", dir: "desc" }}
      exportHref={(params) => `/api/connections/syncs${params ? `?${params}` : ""}`}
      emptyMessage="Nothing imported yet. On a reconciliation, open a file slot and choose “Import from a connection”."
      dense
    />
  );
}

/**
 * Your own mailbox (D-115): each user connects their own Gmail; supplier ordering reads their
 * threads and sends what they approve from it. Disconnecting affects only them.
 */
export function PersonalMailbox(props: {
  mailbox: { id: string; address: string; status: string; lastError: string | null; createdAt: string } | null;
  ready: boolean;
  envVars: string[];
  /** For owners and admins: teammates' mailboxes, to disconnect one when someone leaves. */
  teammates: { id: string; address: string; owner: string }[] | null;
}) {
  const [pending, start] = useTransition();
  const m = props.mailbox;
  return (
    <div className="rounded-xl border border-border bg-surface shadow-xs px-4 py-3">
      {m ? (
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{m.address}</p>
            <p className="text-xs text-muted">Your Gmail · connected {when(m.createdAt)} · only you read and send through it</p>
            {m.lastError && <p className="mt-1 text-xs text-danger">{m.lastError}</p>}
          </div>
          <Pill tone={m.status === "connected" ? "ok" : "high"}>{m.status === "connected" ? "Connected" : "Needs attention"}</Pill>
          {props.ready && (
            <a href="/api/connections/oauth/gmail/start" className="text-sm text-muted hover:text-foreground">
              Connect again
            </a>
          )}
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              if (confirm("Disconnect your Gmail? Sawwi deletes your stored sign-in. Drafts stay; you can send them another way or connect again.")) {
                track("connector_disconnect", { provider: "gmail" });
                start(() => removeConnectionAction(m.id));
              }
            }}
            className="text-sm text-muted hover:text-danger disabled:opacity-40"
          >
            Disconnect
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <p className="min-w-0 flex-1 text-sm text-muted">
            Connect your own Gmail for supplier ordering: Sawwi shows your threads with suppliers, reads the price sheets they send back, and sends price requests and orders from your address, each only after you approve it.
          </p>
          {props.ready ? (
            <a href="/api/connections/oauth/gmail/start" className={buttonClass("primary")}>
              Connect your Gmail
            </a>
          ) : (
            <p className="text-xs text-muted">
              Gmail isn&rsquo;t set up on this server yet: it needs Sawwi&rsquo;s Google app keys ({props.envVars.map((v) => <code key={v} className="mx-0.5">{v}</code>)}).
            </p>
          )}
        </div>
      )}
      {props.teammates && props.teammates.length > 0 && (
        <div className="mt-3 border-t border-border pt-2 text-xs text-muted">
          <p>Teammates&rsquo; Gmail (each private to its owner; you can disconnect one, e.g. when someone leaves):</p>
          <ul className="mt-1 space-y-0.5">
            {props.teammates.map((t) => (
              <li key={t.id} className="flex items-center gap-2">
                <span className="text-foreground">{t.owner}</span> · {t.address}
                <button
                  type="button"
                  disabled={pending}
                  className="ml-auto hover:text-danger disabled:opacity-40"
                  onClick={() => {
                    if (confirm(`Disconnect ${t.owner}'s Gmail? Their stored sign-in is deleted; they can connect again.`)) start(() => removeConnectionAction(t.id));
                  }}
                >
                  Disconnect
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
