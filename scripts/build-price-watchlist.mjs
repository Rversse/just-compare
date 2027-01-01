import { readFile, writeFile } from "node:fs/promises";
import { refreshTechApiCatalog } from "./providers/techapi.mjs";
import { buildAutomaticPriceWatchlist, MAX_AUTOMATIC_WATCHLIST_ITEMS } from "./providers/price-watchlist.mjs";

const CATALOG_PATH = "data/catalog-index.json";
const WATCHLIST_PATH = "data/price-watchlist.json";

try {
  await refreshTechApiCatalog();
  const catalog = JSON.parse(await readFile(CATALOG_PATH, "utf8"));
  const items = buildAutomaticPriceWatchlist(catalog, { maxItems: MAX_AUTOMATIC_WATCHLIST_ITEMS });
  if (!items.length) {
    throw new Error("Tidak ada model dasar dengan metadata RAM dan storage yang cukup untuk pencocokan harga aman.");
  }

  const watchlist = {
    schemaVersion: 2,
    generatedAt: new Date().toISOString(),
    sourceRelease: catalog.release || null,
    generation: "automatic-from-techapi-base-model-variants",
    maxItems: MAX_AUTOMATIC_WATCHLIST_ITEMS,
    items,
    note: "Dibuat otomatis dari model dasar TechAPI. Satu varian dasar dengan RAM/storage eksplisit per model. DPrice hanya menerima listing baru yang cocok persis; listing ambigu dilewati."
  };
  await writeFile(WATCHLIST_PATH, JSON.stringify(watchlist, null, 2) + "\n", "utf8");
  console.log("Automatic DPrice watchlist ready: " + items.length + " exact model variants from TechAPI " + (catalog.release || "snapshot") + ".");
} catch (error) {
  console.error("Gagal membangun watchlist harga otomatis:", error.message);
  process.exitCode = 1;
}
