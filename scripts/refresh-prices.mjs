import { refreshDPrice } from "./providers/dprice.mjs";

try {
  const result = await refreshDPrice();
  console.log(JSON.stringify(result));
} catch (error) {
  console.error("Gagal memperbarui snapshot harga:", error.message);
  process.exitCode = 1;
}
