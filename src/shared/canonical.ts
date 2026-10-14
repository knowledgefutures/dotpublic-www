// Canonical JSON (RFC 8785, JCS) and record hashes, as Underlay computes them (protocol
// §2 and §4), so the Worker can hash records itself instead of asking the server.

export function jcs(v: unknown): string {
  if (v === null || typeof v === "boolean") return JSON.stringify(v);
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new Error("JCS: non-finite number");
    return Object.is(v, -0) ? "0" : String(v);
  }
  if (typeof v === "string") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(jcs).join(",")}]`;
  if (typeof v === "object") {
    // Members as strings, sorted by UTF-16 code units (not insertion or integer-key order).
    const keys = Object.keys(v as object).filter(
      (k) => (v as Record<string, unknown>)[k] !== undefined,
    );
    keys.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${keys.map((k) => `${JSON.stringify(k)}:${jcs((v as Record<string, unknown>)[k])}`).join(",")}}`;
  }
  throw new Error(`JCS: can't serialize ${typeof v}`);
}

export async function sha256Hex(input: string | ArrayBuffer | Uint8Array): Promise<string> {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A record's hash: hash('{"id":' + JCS(id) + ',"type":' + JCS(type) + ',"data":' + JCS(data) + '}'). */
export const recordHash = (type: string, id: string, data: unknown) =>
  sha256Hex(`{"id":${jcs(id)},"type":${jcs(type)},"data":${jcs(data)}}`);
