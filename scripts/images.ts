// Make the image files the site serves from the collection's Asset records, after
// scripts/load-collection.ts.
//
// - public/media/<hash>-<width>.{avif,webp,png|jpg}: resized variants, so a 240px portrait
//   isn't a 2 MB download (standards.md: Accessibility, low bandwidth).
// - public/img/<path>: each original at its path on the live site, so old links keep
//   working (Interoperability: stable URLs).
// - public/img/logo.png: a PNG of the logo, which the Media page offers but the live site
//   never had.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import sharp from "sharp";
import type { Asset, CollectionData } from "../src/lib/types.ts";
import { IMAGE_WIDTHS } from "../src/lib/image-widths.ts";

const data: CollectionData = JSON.parse(readFileSync(".collection/data.json", "utf8"));
const MEDIA = "public/media";
mkdirSync(MEDIA, { recursive: true });

let made = 0;
for (const r of data.records) {
  if (r.type !== "Asset") continue;
  const a = r.data as Asset;
  const hash = a.file.$file.slice(7);
  const src = readFileSync(join(".collection/files", hash));

  const original = join("public", a.path);
  mkdirSync(dirname(original), { recursive: true });
  writeFileSync(original, src);

  if (a.mediaType === "image/svg+xml") {
    if (a.path === "/img/logo.svg")
      await sharp(src, { density: 300 })
        .resize({ width: 1200 })
        .png()
        .toFile("public/img/logo.png");
    continue;
  }
  const max = a.width ?? 960;
  const widths = IMAGE_WIDTHS.filter((w) => w <= max);
  const fallback = a.mediaType === "image/jpeg" ? "jpg" : "png";
  for (const w of widths.length ? widths : [max]) {
    const base = join(MEDIA, `${hash.slice(0, 12)}-${w}`);
    if (
      existsSync(`${base}.avif`) &&
      existsSync(`${base}.webp`) &&
      existsSync(`${base}.${fallback}`)
    )
      continue;
    const img = sharp(src).resize({ width: w, withoutEnlargement: true });
    await img.clone().avif({ quality: 55 }).toFile(`${base}.avif`);
    await img.clone().webp({ quality: 78 }).toFile(`${base}.webp`);
    await (
      fallback === "jpg"
        ? img.clone().jpeg({ quality: 80, mozjpeg: true })
        : img.clone().png({ compressionLevel: 9, palette: true })
    ).toFile(`${base}.${fallback}`);
    made++;
  }
}
console.log(`images: ${made} new size variants`);
