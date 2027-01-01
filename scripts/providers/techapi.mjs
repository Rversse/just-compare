import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";

const PROVIDERS_PATH = "data/providers.json";
const OUTPUT_PATH = "data/catalog-index.json";
const FAMILIAR_BRANDS = new Set([
  "apple", "asus", "google", "honor", "huawei", "infinix", "iqoo",
  "itel", "motorola", "nokia", "nothing", "oneplus", "oppo",
  "poco", "realme", "redmi", "samsung", "sony", "tecno", "vivo", "xiaomi"
]);
const MIN_YEAR = 2018;
const OUTPUT_FIELDS = [
  "slug", "name", "brand", "year", "base_model_slug", "ram_gb",
  "storage_options_gb", "soc", "battery_mah", "display.size_inch", "msrp_usd",
  "verified", "release_date", "source_urls"
];

async function getJson(url, headers = {}) {
  const response = await fetch(url, {
    headers: { "User-Agent": "KomparasiHP-data-refresh/1.0", ...headers },
    signal: AbortSignal.timeout(30000)
  });
  if (!response.ok) throw new Error("HTTP " + response.status + " ketika mengambil " + url);
  return response.json();
}

function value(row, positions, key) {
  return positions.has(key) ? (row[positions.get(key)] ?? null) : null;
}

function isReadableModelName(name) {
  const text = String(name || "").trim();
  return Boolean(text) && !/^[A-Z0-9_-]{2,10}$/.test(text);
}

export function normalizeSearchIndex(index) {
  if (!Array.isArray(index?.fields) || !Array.isArray(index?.rows)) {
    throw new Error("TechAPI search index tidak memiliki fields[] dan rows[].");
  }
  const positions = new Map(index.fields.map((field, position) => [field, position]));
  for (const required of ["slug", "name", "brand", "year"]) {
    if (!positions.has(required)) throw new Error("TechAPI index tidak memiliki field wajib: " + required);
  }

  const rows = [];
  const seenVariantSlugs = new Set();
  for (const row of index.rows) {
    const slug = value(row, positions, "slug");
    const name = value(row, positions, "name");
    const brand = String(value(row, positions, "brand") || "").toLowerCase();
    const year = Number(value(row, positions, "year"));
    if (!slug || !name || !FAMILIAR_BRANDS.has(brand)) continue;
    if (!Number.isInteger(year) || year < MIN_YEAR || year > new Date().getFullYear() || !isReadableModelName(name)) continue;
    if (seenVariantSlugs.has(String(slug))) continue;
    seenVariantSlugs.add(String(slug));

    rows.push(OUTPUT_FIELDS.map(field => value(row, positions, field)));
  }

  if (rows.length === 0) throw new Error("Tidak ada record smartphone yang lolos filter; snapshot lama dipertahankan.");
  const availableFields = OUTPUT_FIELDS.filter(field => positions.has(field));
  return { fields: availableFields, rows: rows.map(row => row.filter((_, index) => availableFields.includes(OUTPUT_FIELDS[index]))) };
}

export async function refreshTechApiCatalog({ force = false } = {}) {
  const providers = JSON.parse(await readFile(PROVIDERS_PATH, "utf8"));
  const techapi = providers.providers?.techapi;
  if (!techapi?.apiBase || !techapi?.endpoints?.smartphoneIndex) throw new Error("Konfigurasi TechAPI tidak lengkap.");

  const latest = await getJson(techapi.endpoints.releaseMetadata, { Accept: "application/vnd.github+json" });
  const latestRelease = latest.tag_name || latest.name || null;
  if (!latestRelease) throw new Error("Rilis terbaru TechAPI tidak memiliki tag.");

  const existing = JSON.parse(await readFile(OUTPUT_PATH, "utf8").catch(() => '{"release":null,"fields":[],"rows":[]}'));
  if (!force && existing.release === latestRelease && Array.isArray(existing.rows) && existing.rows.length > 0) {
    console.log("TechAPI masih pada " + latestRelease + "; tidak ada pembaruan katalog.");
    return { changed: false, count: existing.rows.length, release: latestRelease };
  }

  const upstream = await getJson(techapi.endpoints.smartphoneIndex);
  const normalized = normalizeSearchIndex(upstream);
  const output = {
    schemaVersion: 1,
    provider: "techapi",
    release: latestRelease,
    generatedAt: new Date().toISOString(),
    sourceUrl: techapi.endpoints.smartphoneIndex,
    license: techapi.license,
    attribution: techapi.attribution,
    filters: { familiarBrands: [...FAMILIAR_BRANDS], minimumReleaseYear: MIN_YEAR },
    fields: normalized.fields,
    rows: normalized.rows
  };

  await mkdir(dirname(OUTPUT_PATH), { recursive: true });
  await writeFile(OUTPUT_PATH, JSON.stringify(output, null, 2) + "\n");
  providers.providers.techapi.release = latestRelease;
  providers.providers.techapi.lastCheckedAt = new Date().toISOString();
  await writeFile(PROVIDERS_PATH, JSON.stringify(providers, null, 2) + "\n");
  console.log("TechAPI catalog diperbarui: " + normalized.rows.length + " varian populer, release " + latestRelease + ".");
  return { changed: true, count: normalized.rows.length, release: latestRelease };
}
