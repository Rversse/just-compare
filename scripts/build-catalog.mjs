import { refreshTechApiCatalog } from "./providers/techapi.mjs";

const force = process.argv.includes("--force");
try {
  const result = await refreshTechApiCatalog({ force });
  console.log(JSON.stringify(result));
} catch (error) {
  console.error("Gagal memperbarui katalog:", error.message);
  process.exitCode = 1;
}
