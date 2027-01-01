import { writeFile } from "node:fs/promises";

const ENDPOINT = "https://api.frankfurter.dev/v2/rate/usd/idr";
const OUTPUT_PATH = "data/exchange-rates.json";

async function refreshExchangeRate() {
  const response = await fetch(ENDPOINT, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(20000)
  });
  if (!response.ok) throw new Error("Frankfurter HTTP " + response.status);

  const data = await response.json();
  if (data.base !== "USD" || data.quote !== "IDR" ||
      !Number.isFinite(data.rate) || data.rate <= 0 ||
      !/^\\d{4}-\\d{2}-\\d{2}$/.test(String(data.date || ""))) {
    throw new Error("Respons USD/IDR dari Frankfurter tidak valid.");
  }

  const snapshot = {
    schemaVersion: 1,
    provider: "frankfurter",
    status: "active",
    base: "USD",
    quote: "IDR",
    rate: data.rate,
    date: data.date,
    fetchedAt: new Date().toISOString(),
    sourceUrl: ENDPOINT,
    note: "Kurs referensi, bukan kurs transaksi bank/kartu. Estimasi MSRP tidak termasuk pajak, bea masuk, ongkir, atau selisih kurs pembayaran."
  };
  await writeFile(OUTPUT_PATH, JSON.stringify(snapshot, null, 2) + "\\n", "utf8");
  console.log("Updated USD/IDR reference rate: 1 USD = " + data.rate + " IDR (" + data.date + ").");
  return snapshot;
}

try {
  await refreshExchangeRate();
} catch (error) {
  console.error("Gagal memperbarui kurs referensi:", error.message);
  process.exitCode = 1;
}
