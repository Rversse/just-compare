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

export function normalizePriceSearchName(name, brand) {
  let value = String(name || "").trim();
  value = value.split("/")[0].replace(/\\s*\\((?:Huawei|Judy|Changxiang|China|Global|India|Europe|USA)[^)]*\\)/gi, " ");
  value = value
    .replace(/\b\d{2,4}\s*(?:gb|tb)\b/gi, " ")
    .replace(/\b(?:dual\s*sim|td-lte|lte|cn|global|india|europe|usa|5g\s*nr)\b/gi, " ")
    .replace(/\b[A-Z]{2,5}-[A-Z0-9-]{2,}\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const brandName = humanizeBrand(brand);
  if (value.toLowerCase().startsWith(brandName.toLowerCase() + " ")) value = value.slice(brandName.length).trim();
  return value;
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
    const storageValues = storageOptions.map(Number).filter(value => Number.isFinite(value) && value > 0);
    if (!storageValues.length) continue;
    const preferredStorage = [256,128,512,64,1024].find(value => storageValues.includes(value)) ||
      Math.min(...storageValues);
    const brand = humanizeBrand(brandRaw);
    const key = brandKey + ":" + cleanName.toLowerCase() + ":" + year;
    if (candidates.has(key)) continue;

    candidates.set(key, {
      phoneId: String(slug),
      brand,
      model: cleanName,
      query: (brand + " " + cleanName).replace(/\s+/g, " ").trim(),
      variant: {
        ramGb,
        storageGb: preferredStorage,
        label: ramGb + " GB RAM / " + preferredStorage + " GB"
      },
      releaseYear: year,
      verified: positions.has("verified") ? value(row, "verified") === true : null,
      source: "techapi"
    });
  }

  return [...candidates.values()]
    .sort((a,b) =>
      Number(b.verified === true) - Number(a.verified === true) ||
      LOCAL_BRAND_PRIORITY.indexOf(a.brand.toLowerCase()) - LOCAL_BRAND_PRIORITY.indexOf(b.brand.toLowerCase()) ||
      b.releaseYear - a.releaseYear ||
      a.model.localeCompare(b.model, "en")
    )
    .slice(0, maxItems);
}

export const MAX_AUTOMATIC_WATCHLIST_ITEMS = DEFAULT_MAX_ITEMS;
