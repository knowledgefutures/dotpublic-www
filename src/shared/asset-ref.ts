// How a record attaches a file in Underlay: an asset reference (Underlay protocol v3 §2.3).
//
//   { "$asset": "ul:asset:<sha256>", "mediaType": "image/png", "fileName": "logo.png" }
//
// `mediaType` is what the bytes are, and Underlay serves the collection's copy as that type;
// `fileName` is what a download is saved as. Records written before 2026-11-23 attach with
// `{ "$file": "sha256:<hex>" }`, which is read the same way.

export type AssetRef = { $asset: string; mediaType?: string; fileName?: string };
/** The form records used before 2026-11-23. */
export type LegacyFileRef = { $file: string };

const ASSET_ID = /^ul:asset:([0-9a-f]{64})$/;
const FILE_REF = /^sha256:([0-9a-f]{64})$/;

/** The SHA-256 (bare hex) a reference attaches, from either form, or null. */
export function assetHash(ref: unknown): string | null {
  if (!ref || typeof ref !== "object") return null;
  const o = ref as Record<string, unknown>;
  const m =
    typeof o.$asset === "string"
      ? ASSET_ID.exec(o.$asset)
      : typeof o.$file === "string"
        ? FILE_REF.exec(o.$file)
        : null;
  return m ? m[1]! : null;
}

/** A reference to the file with this hash: its type, and a name to save it under. */
export function assetRef(hash: string, mediaType?: string, fileName?: string): AssetRef {
  return {
    $asset: `ul:asset:${hash}`,
    ...(mediaType ? { mediaType } : {}),
    ...(fileName ? { fileName } : {}),
  };
}

/** The file name a path ends in (/img/people/a.png → a.png). */
export const fileNameOf = (path: string | undefined) => path?.split("/").pop() || undefined;
