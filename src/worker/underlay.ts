// The Worker's Underlay client: what sync reads and what publish writes (protocol v2,
// §11.3 and §11.4). The key is only ever sent in the Authorization header.

import type { Env } from "./env.ts";

export type RawRecord = { id: string; type: string; data: Record<string, unknown> };
export type VersionSummary = {
  semver: string;
  hash: string;
  createdAt: string;
  message: string | null;
};
export type Diff = {
  added: RawRecord[];
  updated: RawRecord[];
  removed: { id: string; type: string }[];
};
export type CommitResult = {
  semver: string;
  hash: string;
  changes: { added: number; removed: number; updated: number };
};

export class UnderlayError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: unknown,
  ) {
    super(message);
  }
}

const enc = encodeURIComponent;

export function underlay(env: Env) {
  const base = `${env.UNDERLAY_URL.replace(/\/$/, "")}/api/collections/${env.UNDERLAY_COLLECTION}`;
  const auth = { authorization: `Bearer ${env.UNDERLAY_API_KEY}` };

  async function call(method: string, path: string, body?: BodyInit, type = "application/json") {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(base + path, {
        method,
        headers: { ...auth, ...(body ? { "content-type": type } : {}) },
        body: body ?? null,
      });
      if ((res.status === 429 || res.status >= 500) && attempt < 4) {
        await new Promise((r) =>
          setTimeout(r, Number(res.headers.get("retry-after") ?? 0) * 1000 || 400 * 2 ** attempt),
        );
        continue;
      }
      return res;
    }
  }
  async function json<T>(method: string, path: string, body?: BodyInit, type?: string): Promise<T> {
    const res = await call(method, path, body, type);
    const text = await res.text();
    const parsed = text ? JSON.parse(text) : {};
    if (!res.ok)
      throw new UnderlayError(
        `${method} ${path}: ${res.status} ${parsed.error ?? ""}`.trim(),
        res.status,
        parsed,
      );
    return parsed as T;
  }
  const get = <T>(path: string) => json<T>("GET", path);

  return {
    info: () =>
      get<{
        head: { semver: string; hash: string } | null;
        visibility: string;
        ark: string | null;
      }>(""),

    /** Every version, oldest first. */
    async versions(): Promise<VersionSummary[]> {
      const all: VersionSummary[] = [];
      for (let offset = 0; ; offset += 100) {
        const page = await get<VersionSummary[]>(`/versions?limit=100&offset=${offset}`);
        all.push(...page);
        if (page.length < 100) break;
      }
      return all.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
    },

    schemas: async (v: string) =>
      (await get<{ schemas: Record<string, Record<string, unknown>> }>(`/versions/${enc(v)}`))
        .schemas,

    async records(v: string): Promise<RawRecord[]> {
      const res = await call("GET", `/versions/${enc(v)}/records.ndjson`);
      if (!res.ok) throw new UnderlayError(`records ${v}: ${res.status}`, res.status, null);
      return (await res.text())
        .split("\n")
        .filter(Boolean)
        .map((l) => {
          const { id, type, data } = JSON.parse(l) as RawRecord;
          return { id, type, data };
        });
    },

    /** What changed in version v against the one before it (every record, for the first). */
    async diff(v: string): Promise<Diff> {
      const out: Diff = { added: [], updated: [], removed: [] };
      for (let cursor = ""; ;) {
        const page = await get<Diff & { pagination: { hasMore: boolean; nextCursor: string } }>(
          `/versions/${enc(v)}/diff?limit=500${cursor ? `&cursor=${enc(cursor)}` : ""}`,
        );
        out.added.push(...page.added);
        out.updated.push(...page.updated);
        out.removed.push(...page.removed);
        if (!page.pagination?.hasMore) return out;
        cursor = page.pagination.nextCursor;
      }
    },

    async file(hash: string): Promise<ArrayBuffer> {
      // May redirect to the assets host; fetch drops the Authorization header on that hop.
      const res = await call("GET", `/files/${hash}`);
      if (!res.ok) throw new UnderlayError(`file ${hash}: ${res.status}`, res.status, null);
      return res.arrayBuffer();
    },

    /**
     * One delta push: open a session against `base`, upload, commit. Files the commit asks
     * for come from `file(hash)`, uploaded with their media type: Underlay keeps the type a
     * file first arrives with, and serves it as that.
     */
    async push(p: {
      base: string;
      message: string;
      actor: string;
      schemas?: Record<string, unknown> | undefined;
      records: RawRecord[];
      deletes: { type: string; id: string }[];
      file: (hash: string) => Promise<{ bytes: ArrayBuffer; type?: string } | null>;
    }): Promise<CommitResult> {
      const open = await json<{
        session_id: string;
        limits: { batch_bytes: number; batch_lines: number };
      }>(
        "POST",
        "/push",
        JSON.stringify({
          base: p.base,
          message: p.message,
          app_id: "dotpublic-www",
          actor_id: p.actor,
          ...(p.schemas ? { schemas: p.schemas } : {}),
        }),
      );
      const sid = open.session_id;
      const upload = async (path: string, rows: string[]) => {
        let batch: string[] = [];
        let bytes = 0;
        const flush = async () => {
          if (batch.length)
            await json("POST", path, batch.join("\n") + "\n", "application/x-ndjson");
          batch = [];
          bytes = 0;
        };
        for (const row of rows) {
          const n = new TextEncoder().encode(row).length + 1;
          if (batch.length >= open.limits.batch_lines || bytes + n > open.limits.batch_bytes)
            await flush();
          batch.push(row);
          bytes += n;
        }
        await flush();
      };
      try {
        if (p.records.length)
          await upload(
            `/push/${sid}/records`,
            p.records.map((r) => JSON.stringify(r)),
          );
        if (p.deletes.length)
          await upload(
            `/push/${sid}/deletes`,
            p.deletes.map((d) => JSON.stringify(d)),
          );
        for (let attempt = 0; attempt < 3; attempt++) {
          const res = await call("POST", `/push/${sid}/commit?async=true`);
          let body = (await res.json()) as Record<string, any>;
          let status = res.status;
          while (status === 202 || body.status === "committing") {
            await new Promise((r) => setTimeout(r, 1000));
            const s = await get<Record<string, any>>(`/push/${sid}`);
            if (s.status === "committed") [status, body] = [201, s.result];
            else if (s.status === "failed" || s.status === "open")
              [status, body] = [422, s.error ?? {}];
            else body = s;
          }
          if (status === 201) return body as CommitResult;
          const needed: string[] = body.filesNeeded ?? [];
          if (status !== 422 || !needed.length)
            throw new UnderlayError(`commit: ${status} ${body.error ?? ""}`, status, body);
          for (const hash of needed) {
            const file = await p.file(hash);
            if (!file)
              throw new UnderlayError(`file ${hash} is needed and not held here`, 422, body);
            await json(
              "PUT",
              `/files/${hash}`,
              file.bytes,
              file.type || "application/octet-stream",
            );
          }
        }
        throw new UnderlayError("commit: files still missing after three uploads", 422, null);
      } catch (e) {
        await call("DELETE", `/push/${sid}`).catch(() => undefined);
        throw e;
      }
    },
  };
}
