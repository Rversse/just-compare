import { readFile, writeFile } from "node:fs/promises";
import { normalizePriceObservation } from "../lib/normalizer.mjs";

const WATCHLIST_PATH = "data/price-watchlist.json";
const OUTPUT_PATH = "data/prices.json";
const BASE_URL = "https://dprice.id/api/v1";
const MAX_ITEMS = 80;
const MIN_MATCH_SCORE = 0.78;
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
    throw new Error("DPrice HTTP " + response.status + (remaining ? " (quota remaining " + remaining + ")" : ""));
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
    if (!item.phoneId || !item.query || !item.model || !item.brand) {
      errors.push({ phoneId: item.phoneId || null, reason: "watchlist-entry-incomplete" });
      continue;
    }

    try {
      if (requests) await pause(2100);
      const search = await apiGet(
        "/products?query=" + encodeURIComponent(item.query) + "&product_type=smartphone",
        apiKey
      );
      requests++;
      const products = extractItems(search);
      const ranked = products.map(product => ({
        product,
        score: matchScore(item.query, product.name || product.title || product.product_name)
      })).filter(result => result.score >= MIN_MATCH_SCORE)
        .sort((a,b)=>b.score-a.score);

      if (!ranked.length) {
        errors.push({ phoneId: item.phoneId, reason: "no-confident-product-match" });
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
          offer.is_price_suspect !== true;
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
  console.log("DPrice selesai: " + output.observations.length + " snapshot harga, " + requests + " request, " + errors.length + " catatan.");
  return { skipped:false, observations:output.observations.length, requests, errors:errors.length };
}
