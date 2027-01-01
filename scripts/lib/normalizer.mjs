export function normalizeCandidate(candidate) {
  if (!candidate || typeof candidate !== "object") {
    throw new TypeError("Candidate sumber harus berupa object.");
  }
  const value = candidate.value;
  const source = candidate.source || {};
  if (value === undefined || value === null || value === "") return null;
  if (!source.providerId || !source.checkedAt || !source.verificationStatus) {
    throw new Error("Setiap nilai harus memiliki providerId, checkedAt, dan verificationStatus.");
  }
  return {
    value,
    source: {
      providerId: String(source.providerId),
      name: String(source.name || source.providerId),
      url: String(source.url || ""),
      checkedAt: String(source.checkedAt),
      verificationStatus: String(source.verificationStatus),
      priority: Number.isFinite(source.priority) ? source.priority : 0
    }
  };
}

function timestamp(value) {
  const parsed = Date.parse(value || "");
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Pilih satu nilai untuk ditampilkan, tetapi jangan buang kandidat lain.
 * Pengguna dapat menampilkan alternatives ketika nilai antar-sumber konflik.
 */
export function resolveField(candidates = []) {
  const normalized = candidates.map(normalizeCandidate).filter(Boolean);
  if (!normalized.length) {
    return { value: "-", selectedSource: null, alternatives: [], hasConflict: false };
  }

  normalized.sort((a, b) => {
    const verifiedA = a.source.verificationStatus === "verified" ? 1 : 0;
    const verifiedB = b.source.verificationStatus === "verified" ? 1 : 0;
    return verifiedB - verifiedA ||
      b.source.priority - a.source.priority ||
      timestamp(b.source.checkedAt) - timestamp(a.source.checkedAt);
  });

  const selected = normalized[0];
  const hasConflict = normalized.some(item =>
    JSON.stringify(item.value) !== JSON.stringify(selected.value)
  );
  return {
    value: selected.value,
    selectedSource: selected.source,
    alternatives: normalized.slice(1),
    hasConflict
  };
}

export function normalizePriceObservation(observation) {
  if (!observation || typeof observation !== "object") throw new TypeError("Observasi harga tidak valid.");
  const currency = String(observation.currency || "").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error("currency wajib kode ISO 4217 tiga huruf.");
  if (!Number.isFinite(observation.minPrice) || observation.minPrice <= 0) throw new Error("minPrice wajib angka positif.");
  if (!observation.phoneId || !observation.provider || !observation.observedAt) throw new Error("Observasi harga wajib memiliki phoneId, provider, dan observedAt.");
  const maxPrice = Number.isFinite(observation.maxPrice) ? observation.maxPrice : observation.minPrice;
  if (maxPrice < observation.minPrice) throw new Error("maxPrice tidak boleh lebih kecil dari minPrice.");
  return {
    phoneId: String(observation.phoneId),
    currency,
    minPrice: Math.round(observation.minPrice),
    maxPrice: Math.round(maxPrice),
    offerCount: Number.isInteger(observation.offerCount) ? observation.offerCount : 0,
    observedAt: String(observation.observedAt),
    provider: String(observation.provider),
    verificationStatus: String(observation.verificationStatus || "unverified"),
    priceType: String(observation.priceType || "market"),
    offers: Array.isArray(observation.offers) ? observation.offers : []
  };
}
