const DEFAULT_MAX_ITEMS = 40;
const MIN_YEAR = 2018;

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

  for (const row of index.rows) {
    const slug = value(row, "slug");
    const baseSlug = value(row, "base_model_slug") || slug;
    const name = String(value(row, "name") || "").trim();
    const brandRaw = String(value(row, "brand") || "").trim();
    const year = Number(value(row, "year"));
    const ramGb = Number(value(row, "ram_gb"));
    const storageOptions = value(row, "storage_options_gb");
    if (!slug || String(slug) !== String(baseSlug) || !name || !brandRaw ||
        !Number.isInteger(year) || year < MIN_YEAR ||
        !Number.isFinite(ramGb) || ramGb <= 0 ||
        !Array.isArray(storageOptions)) continue;

    const storageGb = storageOptions
      .map(Number).filter(value => Number.isFinite(value) && value > 0)
      .sort((a,b) => a-b)[0];
    if (!storageGb) continue;

    const brand = humanizeBrand(brandRaw);
    const key = String(baseSlug);
    if (candidates.has(key)) continue;
    candidates.set(key, {
      phoneId: String(slug),
      brand,
      model: name,
      query: brand + " " + name + " " + ramGb + "GB RAM " + storageGb + "GB",
      variant: {
        ramGb,
        storageGb,
        label: ramGb + " GB RAM / " + storageGb + " GB"
      },
      releaseYear: year,
      source: "techapi"
    });
  }

  return [...candidates.values()]
    .sort((a,b) => b.releaseYear - a.releaseYear ||
      a.brand.localeCompare(b.brand, "en") ||
      a.model.localeCompare(b.model, "en"))
    .slice(0, maxItems);
}

export const MAX_AUTOMATIC_WATCHLIST_ITEMS = DEFAULT_MAX_ITEMS;
