// Reading a saved email (.eml) for the file import (stage U2): who sent it, the subject and its
// readable text. Pure, so it can be tested; attachments are left out.

function unfoldHeaders(head: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of head.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/)) {
    const i = line.indexOf(":");
    if (i > 0) out.set(line.slice(0, i).trim().toLowerCase(), line.slice(i + 1).trim());
  }
  return out;
}

function decodeBody(body: string, encoding: string | undefined, charset: string): string {
  const enc = (encoding ?? "").toLowerCase();
  let bytes: Buffer;
  if (enc === "base64") bytes = Buffer.from(body.replace(/\s+/g, ""), "base64");
  else if (enc === "quoted-printable") {
    const s = body.replace(/=\r?\n/g, "");
    bytes = Buffer.from(s.replace(/=([0-9A-F]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16))), "latin1");
  } else return body;
  try {
    return new TextDecoder(/^(utf-?8|iso-8859-1|windows-1252|us-ascii)$/i.test(charset) ? charset : "utf-8").decode(bytes);
  } catch {
    return bytes.toString("utf8");
  }
}

const stripHtml = (html: string) =>
  html
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, "\n")
    .replace(/<\/t[dh]>/gi, "\t")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&pound;/g, "£")
    .replace(/&euro;/g, "€")
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCharCode(Number(d)))
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n");

/** The sender, subject and readable text of a saved email. Attachments are left out. */
export function emailText(raw: string): string {
  const parts: { type: string; text: string }[] = [];
  const walk = (entity: string, depth: number) => {
    const split = entity.search(/\r?\n\r?\n/);
    const head = unfoldHeaders(split < 0 ? entity : entity.slice(0, split));
    const body = split < 0 ? "" : entity.slice(split).replace(/^\r?\n\r?\n/, "");
    const ctype = head.get("content-type") ?? "text/plain";
    const boundary = ctype.match(/boundary="?([^";]+)"?/i)?.[1];
    if (/^multipart\//i.test(ctype) && boundary && depth < 5) {
      for (const p of body.split(`--${boundary}`).slice(1)) if (!p.startsWith("--")) walk(p.replace(/^\r?\n/, ""), depth + 1);
      return;
    }
    if (/attachment/i.test(head.get("content-disposition") ?? "")) return;
    const charset = ctype.match(/charset="?([^";]+)"?/i)?.[1] ?? "utf-8";
    if (/^text\/(plain|html)/i.test(ctype)) parts.push({ type: /html/i.test(ctype) ? "html" : "plain", text: decodeBody(body, head.get("content-transfer-encoding"), charset) });
  };
  walk(raw, 0);
  const head = unfoldHeaders(raw.slice(0, Math.max(0, raw.search(/\r?\n\r?\n/))));
  const plain = parts.find((p) => p.type === "plain")?.text;
  const html = parts.find((p) => p.type === "html")?.text;
  const text = plain ?? (html ? stripHtml(html) : "");
  return [`From: ${head.get("from") ?? ""}`, `Subject: ${head.get("subject") ?? ""}`, `Date: ${head.get("date") ?? ""}`, "", text.trim()].join("\n");
}
