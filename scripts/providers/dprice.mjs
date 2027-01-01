import { readFile, writeFile } from "node:fs/promises";
import { normalizePriceObservation } from "../lib/normalizer.mjs";

const WATCHLIST_PATH = "data/price-watchlist.json";
const OUTPUT_PATH = "data/prices.json";
const BASE_URL = "https://dprice.id/api/v1";
const MAX_ITEMS = 80;
const MIN_MATCH_SCORE = 0.7;
const EXCLUDED_WORDS = new Set([
  "case","cases","cover","casing","charger","charging","adapter","cable",
  "tempered","glass","screen","protector","replacement","spare","parts",
  "dummy","skin","sticker","bundle","box","manual","service","repair"
]);

function extractItems(payload) {
  if (Array.isArray(payload)) return payload;
  for (const key of ["data","products","items","results","offers"]) {
    if (Array.isArray(payload?.[key])) return payload[key];
  }
  return [];
}

function cleanTokens(value) {
  return String(value || "").toLowerCase()
    .replace(/\b\d+\s*(gb|tb)\b/g, " ")
    .replace(/\b(5g|4g|lte|dual sim|smartphone)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim().split(/\s+/).filter(token => token.length > 1);
}

function matchScore(query, candidateName) {
  const expected = [...new Set(cleanTokens(query))];
  const candidate = new Set(cleanTokens(candidateName));
  if (!expected.length || !candidate.size) return 0;
  const excluded = [...candidate].some(token => EXCLUDED_WORDS.has(token));
  if (excluded) return 0;
  const matched = expected.filter(token => candidate.has(token)).length;
  return matched / expected.length;
}

function findNumericAttribute(value, keyPattern, depth = 0) {
  if (!value || typeof value !== "object" || depth > 5) return null;
  for (const [key, child] of Object.entries(value)) {
    if (keyPattern.test(key)) {
      if (typeof child === "number" && Number.isFinite(child)) return child;
      if (typeof child === "string") {
        const match = child.match(/\d+(?:[.,]\d+)?/);
        if (match) return Number(match[0].replace(",", "."));
      }
    }
    if (child && typeof child === "object") {
      const nested = findNumericAttribute(child, keyPattern, depth + 1);
      if (nested !== null) return nested;
    }
  }
  return null;
}

function collectVariantLabels(value, output = [], depth = 0) {
  if (!value || typeof value !== "object" || depth > 5) return output;
  for (const [key, child] of Object.entries(value)) {
    if (/variant|option|label|title|name|sku|product_name/i.test(key) && typeof child === "string") {
      output.push(child);
    }
    if (child && typeof child === "object") collectVariantLabels(child, output, depth + 1);
  }
  return output;
}

export function offerMatchesVariant(offer, product, variant) {
  if (offer?.is_multi_variant === true) return false;
  const ramTarget = Number(variant?.ramGb);
  const storageTarget = Number(variant?.storageGb);
  if (!Number.isFinite(ramTarget) || !Number.isFinite(storageTarget)) return false;

  const ramPattern = /^(ram|ram_gb|ramGb|ram_size|ram_size_gb|memory_gb|memory_size|installed_ram)$/i;
  const storagePattern = /^(storage|storage_gb|storageGb|storage_size|storage_size_gb|rom|rom_gb|romGb|capacity_gb|storage_capacity|internal_storage_gb)$/i;
  const ram = findNumericAttribute(offer, ramPattern) ?? findNumericAttribute(product, ramPattern);
  const storage = findNumericAttribute(offer, storagePattern) ?? findNumericAttribute(product, storagePattern);
  if (ram !== null && ram !== ramTarget) return false;
  if (storage !== null && storage !== storageTarget) return false;
  if (ram === ramTarget && storage === storageTarget) return true;

  // Fallback only when an explicit variant label/name contains both capacities.
  const labels = [
    ...collectVariantLabels(offer),
    ...collectVariantLabels(product)
  ];
  const ramText = new RegExp(`(?:\\b${ramTarget}\s*gb\\b|\\b${ramTarget}\s*[/+|]\s*${storageTarget}\\b)`, "i");
  const storageText = new RegExp(`\\b${storageTarget}\s*gb\\b`, "i");
  return labels.some(label => ramText.test(label) && storageText.test(label));
}

function unwrapProduct(payload) {
  const items = extractItems(payload);
  if (items.length === 1) return items[0];
  return null;
}

async function pause(ms) {
  await new Promise(resolve => setTimeout(resolve, ms));
}

async function apiGet(path, apiKey) {
  const response = await fetch(BASE_URL + path, {
    headers: {
      "X-API-Key": apiKey,
      "Accept": "application/json",
      "User-Agent": "KomparasiHP-price-refresh/1.0"
    },
    signal: AbortSignal.timeout(30000)
  });
  if (!response.ok) {
    const remaining = response.headers.get("X-Quota-Remaining");
    const detail = (await response.text().catch(() => "")).slice(0, 240).replace(/\s+/g, " ");
    throw new Error("DPrice HTTP " + response.status +
      (remaining ? " (quota remaining " + remaining + ")" : "") +
      (detail ? ": " + detail : ""));
  }
  return response.json();
}

function safeOutPath(value, listingId) {
  const expected = "/out/" + String(listingId);
  return value === expected ? "https://dprice.id" + expected : "";
}

export function appendPriceHistory(previous, observation) {
  const history = Array.isArray(previous?.history) ? [...previous.history] : [];
  const point = {
    date: String(observation.observedAt || "").slice(0, 10),
    observedAt: observation.observedAt,
    minPrice: observation.minPrice,
    maxPrice: observation.maxPrice,
    offerCount: observation.offerCount
  };
  if (!point.date || !Number.isFinite(point.minPrice) || point.minPrice <= 0) {
    throw new Error("Titik riwayat harga tidak valid.");
  }
  const existing = history.findIndex(item => item.date === point.date);
  if (existing >= 0) history[existing] = point;
  else history.push(point);
  history.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  return history.slice(-52);
}

export async function refreshDPrice() {
  const apiKey = process.env.DPRICE_API_KEY;
  const watchlist = JSON.parse(await readFile(WATCHLIST_PATH, "utf8"));
  const previous = JSON.parse(await readFile(OUTPUT_PATH, "utf8").catch(() => '{"observations":[]}'));

  if (!apiKey) {
    console.log("DPRICE_API_KEY belum dikonfigurasi; refresh harga dilewati tanpa mengubah snapshot.");
    return { skipped: true, reason: "missing-secret" };
  }
  if (!Array.isArray(watchlist.items) || watchlist.items.length === 0) {
    console.log("Price watchlist kosong; tidak ada request DPrice yang dijalankan.");
    return { skipped: true, reason: "empty-watchlist" };
  }
  if (watchlist.items.length > MAX_ITEMS) {
    throw new Error("Watchlist melebihi batas aman " + MAX_ITEMS + " model per siklus.");
  }

  const oldByPhone = new Map((previous.observations || []).map(item => [item.phoneId,item]));
  const nextByPhone = new Map(oldByPhone);
  const errors = [];
  let requests = 0;

  for (const item of watchlist.items) {
    if (!item.phoneId || !item.query || !item.model || !item.brand ||
        !Number.isFinite(item.variant?.ramGb) || !Number.isFinite(item.variant?.storageGb)) {
      errors.push({ phoneId: item.phoneId || null, reason: "watchlist-entry-or-memory-variant-incomplete" });
      continue;
    }

    try {
      if (requests) await pause(2100);
      const searchQueries = [...new Set([
        item.query,
        item.model
      ].map(value => String(value || "").trim()).filter(Boolean))];
      let ranked = [];
      let searchError = null;
      for (const query of searchQueries) {
        try {
          if (requests) await pause(2100);
          const search = await apiGet(
            "/products?query=" + encodeURIComponent(query) + "&product_type=smartphone",
            apiKey
          );
          requests++;
          const products = extractItems(search);
          const matches = products.map(product => ({
            product,
            score: matchScore(item.model, product.name || product.title || product.product_name)
          })).filter(result => result.score >= MIN_MATCH_SCORE)
            .sort((a,b)=>b.score-a.score);
          if (matches.length) {
            ranked = matches;
            break;
          }
        } catch (error) {
          searchError = error;
          if (!String(error.message).includes("HTTP 422")) throw error;
        }
      }
      if (!ranked.length && searchError) throw searchError;

      if (!ranked.length) {
        errors.push({ phoneId: item.phoneId, reason: "no-confident-product-match" });
        continue;
      }

      if (ranked.length > 1 && ranked[0].score - ranked[1].score < 0.08) {
        errors.push({ phoneId: item.phoneId, reason: "ambiguous-product-match" });
        continue;
      }
      const selected = ranked[0].product;
      const productId = selected.id ?? selected.product_id;
      if (productId === undefined || productId === null) {
        errors.push({ phoneId: item.phoneId, reason: "product-id-missing" });
        continue;
      }

      await pause(2100);
      const offerPayload = await apiGet(
        "/products/" + encodeURIComponent(String(productId)) + "/offers?condition=new",
        apiKey
      );
      requests++;
      const offers = extractItems(offerPayload).filter(offer => {
        const condition = String(offer.listing_condition || "new").toLowerCase();
        return condition === "new" &&
          Number.isFinite(offer.price) && offer.price > 0 &&
          offer.is_price_suspect !== true &&
          offerMatchesVariant(offer, selected, item.variant) &&
          offer.is_multi_variant !== true;
      }).map(offer => {
        const listingId = offer.listing_id ?? offer.id;
        const outUrl = safeOutPath(offer.out_path, listingId);
        return {
          listingId: listingId ?? null,
          platform: offer.normalized_platform || offer.platform || "-",
          storeName: offer.store_name || "-",
          price: Math.round(offer.price),
          currency: "IDR",
          condition: "new",
          isPriceSuspect: false,
          outUrl
        };
      }).filter(offer => offer.listingId !== null);

      if (!offers.length) {
        errors.push({ phoneId: item.phoneId, reason: "no-valid-new-offers" });
        continue;
      }

      offers.sort((a,b)=>a.price-b.price);
      const observedAt = new Date().toISOString();
      const observation = normalizePriceObservation({
        phoneId: item.phoneId,
        currency: "IDR",
        minPrice: offers[0].price,
        maxPrice: offers[offers.length-1].price,
        offerCount: offers.length,
        observedAt,
        provider: "dprice",
        verificationStatus: "unverified",
        offers: offers.slice(0,10)
      });
      observation.query = item.query;
      observation.productName = selected.name || selected.title || item.model;
      observation.variant = { ramGb: item.variant.ramGb, storageGb: item.variant.storageGb, label: item.variant.label || `${item.variant.ramGb}/${item.variant.storageGb} GB` };
      observation.productId = String(productId);
      observation.sourceUrl = "https://dprice.id";
      observation.note = "Penawaran baru; harga dan stok dapat berubah di marketplace.";

      // Satu titik per hari agar refresh manual tidak menggandakan observasi.
      observation.history = appendPriceHistory(oldByPhone.get(item.phoneId), observation);
      nextByPhone.set(item.phoneId, observation);
    } catch (error) {
      errors.push({ phoneId: item.phoneId, reason: error.message });
    }
  }

  const output = {
    schemaVersion: 1,
    provider: "dprice",
    currency: "IDR",
    status: "updated",
    generatedAt: new Date().toISOString(),
    requestCount: requests,
    quotaNote: "Paket gratis DPrice mencantumkan 1.000 request/hari dan 30 request/menit. Watchlist dibatasi agar pemakaian tetap rendah.",
    observations: [...nextByPhone.values()].sort((a,b)=>a.phoneId.localeCompare(b.phoneId)),
    errors
  };
  await writeFile(OUTPUT_PATH, JSON.stringify(output,null,2) + "\n");
  const errorSummary = errors.reduce((summary, item) => {
    summary[item.reason] = (summary[item.reason] || 0) + 1;
    return summary;
  }, {});
  console.log("DPrice selesai: " + output.observations.length + " snapshot harga, " + requests + " request, " + errors.length + " catatan.");
  if (errors.length) console.log("Rincian kegagalan DPrice: " + JSON.stringify(errorSummary));
  return { skipped:false, observations:output.observations.length, requests, errors:errors.length };
}
