const DEFAULT_MAX_ITEMS = 40;
const MIN_YEAR = 2018;
const LOCAL_BRAND_PRIORITY = [
  "samsung","apple","xiaomi","redmi","poco","oppo","vivo","realme",
  "infinix","tecno","asus","honor","google","motorola","huawei",
  "nothing","oneplus","iqoo","itel","sony","nokia"
];

function humanizeBrand(value) {
  const brand = String(value || "").trim();
  const names = {
    apple:"Apple", asus:"ASUS", google:"Google", honor:"HONOR",
    huawei:"Huawei", infinix:"Infinix", iqoo:"iQOO", itel:"itel",
    motorola:"Motorola", nokia:"Nokia", nothing:"Nothing",
    oneplus:"OnePlus", oppo:"OPPO", poco:"POCO", realme:"realme",
    redmi:"Redmi", samsung:"Samsung", sony:"Sony", tecno:"TECNO",
    vivo:"vivo", xiaomi:"Xiaomi"
  };
  return names[brand.toLowerCase()] || brand;
}

function stripBrandPrefix(value, brand) {
  const brandName = humanizeBrand(brand);
  return value.toLowerCase().startsWith(brandName.toLowerCase() + " ")
    ? value.slice(brandName.length).trim()
    : value;
}

export function normalizePriceSearchName(name, brand) {
  let value = String(name || "").trim().split("/")[0].trim();
  value = value
    .replace(/\s*\((?:Apple|Huawei|Judy|Changxiang|China|Global|India|Europe|USA)[^)]*\)/gi, " ")
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:gb|tb)\b/gi, " ")
    .replace(/\b(?:dual\s*sim|td-lte|lte|cn|global|india|europe|usa|5g\s*nr)\b/gi, " ")
    .replace(/\b[A-Z]{2,5}-[A-Z0-9-]{2,}\b/g, " ")
    .replace(/\b[A-Z]{1,3}\d{3,5}[A-Z]?\b/g, " ")
    .replace(/\b[A-Z]{2,5}-\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  value = stripBrandPrefix(value, brand);
  return value;
}

function modelGroupKey(model, brand, year) {
  // Connectivity labels and regional SKUs describe variants, not a separate base model.
  const identity = model.toLowerCase()
    .replace(/\b(?:4g|5g)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return brand.toLowerCase() + ":" + identity + ":" + year;
}

function candidateQuality(candidate) {
  return [
    candidate.verified === true ? 1 : 0,
    candidate.isCanonicalSlug ? 1 : 0,
    -candidate.model.length,
    -candidate.phoneId.length
  ];
}

function compareQuality(a, b) {
  const left = candidateQuality(a);
  const right = candidateQuality(b);
  for (let index = 0; index < left.length; index++) {
    if (left[index] !== right[index]) return right[index] - left[index];
  }
  return a.model.localeCompare(b.model, "en");
}

export function buildAutomaticPriceWatchlist(index, { maxItems = DEFAULT_MAX_ITEMS } = {}) {
  if (!Array.isArray(index?.fields) || !Array.isArray(index?.rows)) {
    throw new Error("Indeks TechAPI tidak valid untuk membangun price watchlist.");
  }
  if (!Number.isInteger(maxItems) || maxItems < 1 || maxItems > DEFAULT_MAX_ITEMS) {
    throw new Error("maxItems otomatis harus antara 1 dan " + DEFAULT_MAX_ITEMS + ".");
  }

  const positions = new Map(index.fields.map((field, position) => [field, position]));
  for (const field of ["slug", "name", "brand", "year", "base_model_slug", "ram_gb", "storage_options_gb"]) {
    if (!positions.has(field)) throw new Error("Indeks TechAPI tidak memiliki field " + field + ".");
  }
  const value = (row, field) => row[positions.get(field)];
  const candidates = new Map();
  const currentYear = new Date().getFullYear();

  for (const row of index.rows) {
    const slug = value(row, "slug");
    const baseSlug = value(row, "base_model_slug") || slug;
    const name = String(value(row, "name") || "").trim();
    const brandRaw = String(value(row, "brand") || "").trim();
    const brandKey = brandRaw.toLowerCase();
    const year = Number(value(row, "year"));
    const ramGb = Number(value(row, "ram_gb"));
    const storageOptions = value(row, "storage_options_gb");
    if (!slug || String(slug) !== String(baseSlug) || !name || !brandRaw ||
        !Number.isInteger(year) || year < MIN_YEAR || year > currentYear ||
        !Number.isFinite(ramGb) || ramGb <= 0 || !Array.isArray(storageOptions)) continue;
    if (!LOCAL_BRAND_PRIORITY.includes(brandKey)) continue;
    if (positions.has("verified") && value(row, "verified") !== true) continue;

    const cleanName = normalizePriceSearchName(name, brandRaw);
    if (cleanName.length < 3 || /^[A-Z0-9_-]{2,10}$/.test(cleanName)) continue;
    const storageValues = storageOptions.map(Number).filter(number => Number.isFinite(number) && number > 0);
    if (!storageValues.length) continue;
    const preferredStorage = [256,128,512,64,1024,2048].find(number => storageValues.includes(number)) ||
      Math.min(...storageValues);
    const brand = humanizeBrand(brandRaw);
    const key = modelGroupKey(cleanName, brandRaw, year);
    const candidate = {
      phoneId: String(baseSlug),
      brand,
      brandKey,
      model: cleanName,
      query: (brand + " " + cleanName).replace(/\s+/g, " ").trim(),
      variant: {
        ramGb,
        storageGb: preferredStorage,
        label: ramGb + " GB RAM / " + preferredStorage + " GB"
      },
      releaseYear: year,
      verified: positions.has("verified") ? value(row, "verified") === true : null,
      isCanonicalSlug: String(slug) === String(baseSlug),
      source: "techapi"
    };
    const current = candidates.get(key);
    if (!current || compareQuality(candidate, current) < 0) candidates.set(key, candidate);
  }

  // Select round-robin by brand so a single brand cannot consume the entire 40-item watchlist.
  const byBrand = new Map();
  for (const candidate of candidates.values()) {
    if (!byBrand.has(candidate.brandKey)) byBrand.set(candidate.brandKey, []);
    byBrand.get(candidate.brandKey).push(candidate);
  }
  for (const items of byBrand.values()) items.sort((a,b) =>
    Number(b.verified === true) - Number(a.verified === true) ||
    b.releaseYear - a.releaseYear ||
    a.model.localeCompare(b.model, "en")
  );

  const orderedBrands = LOCAL_BRAND_PRIORITY.filter(brand => byBrand.has(brand));
  const selected = [];
  let depth = 0;
  while (selected.length < maxItems) {
    let added = false;
    for (const brand of orderedBrands) {
      const candidate = byBrand.get(brand)?.[depth];
      if (!candidate) continue;
      selected.push(candidate);
      added = true;
      if (selected.length >= maxItems) break;
    }
    if (!added) break;
    depth++;
  }

  return selected.map(({ brandKey, isCanonicalSlug, ...item }) => item);
}

export const MAX_AUTOMATIC_WATCHLIST_ITEMS = DEFAULT_MAX_ITEMS;
