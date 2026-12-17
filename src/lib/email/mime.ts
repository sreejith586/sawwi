import { randomBytes } from "node:crypto";

// Raw RFC 5322 messages for sending through a mailbox API (Gmail's messages.send takes the whole
// message, base64url-encoded; D-114). Plain text with optional attachments, and the threading
// headers (In-Reply-To, References) that keep a reply in the supplier's thread. `parseRaw` reads
// back what `buildRaw` writes, for the mock mailbox and tests; it isn't a general MIME parser.

export type MimeAttachment = { filename: string; contentType: string; data: Uint8Array };

export type MimeMessage = {
  to: string[];
  cc?: string[];
  subject: string;
  text: string;
  inReplyTo?: string;
  references?: string;
  attachments?: MimeAttachment[];
};

/** RFC 2047 for a header with anything beyond printable ASCII; plain otherwise. */
export function encodeHeader(value: string): string {
  const clean = value.replace(/[\r\n]+/g, " ");
  return /^[\x20-\x7e]*$/.test(clean) ? clean : `=?UTF-8?B?${Buffer.from(clean, "utf8").toString("base64")}?=`;
}

const wrap76 = (b64: string) => b64.replace(/.{1,76}/g, "$&\r\n").trimEnd();
const quoteName = (name: string) => name.replace(/["\\\r\n]/g, "_");

export function buildRaw(m: MimeMessage, boundary = `sawwi_${randomBytes(12).toString("hex")}`): string {
  const headers = [`To: ${m.to.join(", ")}`, ...(m.cc?.length ? [`Cc: ${m.cc.join(", ")}`] : []), `Subject: ${encodeHeader(m.subject)}`, "MIME-Version: 1.0"];
  if (m.inReplyTo) headers.push(`In-Reply-To: ${m.inReplyTo}`);
  if (m.references || m.inReplyTo) headers.push(`References: ${m.references || m.inReplyTo}`);
  const text = ["Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", wrap76(Buffer.from(m.text, "utf8").toString("base64"))].join("\r\n");
  if (!m.attachments?.length) return [...headers, text].join("\r\n");
  const parts = [
    text,
    ...m.attachments.map((a) =>
      [`Content-Type: ${a.contentType}; name="${quoteName(a.filename)}"`, `Content-Disposition: attachment; filename="${quoteName(a.filename)}"`, "Content-Transfer-Encoding: base64", "", wrap76(Buffer.from(a.data).toString("base64"))].join("\r\n"),
    ),
  ];
  return [...headers, `Content-Type: multipart/mixed; boundary="${boundary}"`, "", ...parts.map((p) => `--${boundary}\r\n${p}`), `--${boundary}--`, ""].join("\r\n");
}

/** Base64url, as Gmail's `raw` field wants it. */
export const toBase64Url = (raw: string) => Buffer.from(raw, "utf8").toString("base64url");

function headerMap(block: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of block.replace(/\r\n[ \t]+/g, " ").split(/\r?\n/)) {
    const i = line.indexOf(":");
    if (i > 0) out.set(line.slice(0, i).trim().toLowerCase(), line.slice(i + 1).trim());
  }
  return out;
}

function decodeHeader(v: string): string {
  return v.replace(/=\?UTF-8\?B\?([^?]+)\?=/gi, (_, b64: string) => Buffer.from(b64, "base64").toString("utf8"));
}

/** Reads a message `buildRaw` wrote. */
export function parseRaw(raw: string): { to: string[]; subject: string; inReplyTo: string; text: string; attachments: MimeAttachment[] } {
  const split = raw.indexOf("\r\n\r\n");
  const h = headerMap(raw.slice(0, split));
  const to = (h.get("to") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const subject = decodeHeader(h.get("subject") ?? "");
  const inReplyTo = h.get("in-reply-to") ?? "";
  const type = h.get("content-type") ?? "";
  const boundary = /boundary="([^"]+)"/.exec(type)?.[1];
  const decode = (headersAndBody: string) => {
    const i = headersAndBody.indexOf("\r\n\r\n");
    const ph = headerMap(headersAndBody.slice(0, i));
    const data = Buffer.from(headersAndBody.slice(i + 4).replace(/\s+/g, ""), "base64");
    return { ph, data };
  };
  if (!boundary) {
    // A single text part: its own headers come first among the message's.
    const body = raw.slice(split + 4);
    return { to, subject, inReplyTo, text: Buffer.from(body.replace(/\s+/g, ""), "base64").toString("utf8"), attachments: [] };
  }
  let text = "";
  const attachments: MimeAttachment[] = [];
  for (const part of raw.split(`--${boundary}`).slice(1)) {
    if (part.startsWith("--")) break;
    const { ph, data } = decode(part.replace(/^\r\n/, ""));
    const ct = ph.get("content-type") ?? "";
    const name = /filename="([^"]+)"/.exec(ph.get("content-disposition") ?? "")?.[1];
    if (name) attachments.push({ filename: name, contentType: ct.split(";")[0], data: new Uint8Array(data) });
    else if (ct.startsWith("text/plain")) text = data.toString("utf8");
  }
  return { to, subject, inReplyTo, text, attachments };
}
