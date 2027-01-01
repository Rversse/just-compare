/* KomparasiHP — renderer generik berbasis skema phones.json.
   Untuk migrasi API, ganti loadPhoneData() agar mengambil endpoint backend.
   Jangan pernah menaruh API key/vendor secret di file JavaScript browser. */
const DATA_URL = "./phones.json";
let TECH_API_BASE = "https://gettechapi.github.io/TechAPI/v1";
const MAX_RESULTS = 12;
const MIN_QUERY_LENGTH = 2;
const MIN_CATALOG_YEAR = 2018;
const FAMILIAR_BRANDS = new Set([
  "apple", "asus", "google", "honor", "huawei", "infinix", "iqoo",
  "itel", "motorola", "nokia", "nothing", "oneplus", "oppo",
  "poco", "realme", "redmi", "samsung", "sony", "tecno", "vivo", "xiaomi"
]);
const state = {
  data: null, selected: [], query: "", searchOpen: false, differencesOnly: false,
  detailPending: new Set(), catalogError: "",
  providerRegistry: null,
  priceData: { status: "not-configured", observations: [] },
  exchangeRate: { status: "not-configured", base: "USD", quote: "IDR", rate: null, date: null },
  benchmarkData: { status: "not-configured", observations: [] }
};

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
  "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
}[char]));

async function loadPhoneData() {
  const response = await fetch(DATA_URL, { cache: "no-cache" });
  if (!response.ok) throw new Error(`Gagal memuat ${DATA_URL}: HTTP ${response.status}`);
  const data = await response.json();
  if (!Array.isArray(data.phones) || !Array.isArray(data.categories)) {
    throw new Error("Format phones.json tidak valid.");
  }
  return data;
}

async function loadProviderRegistry() {
  try {
    const response = await fetch("./data/providers.json", { cache: "no-cache" });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const registry = await response.json();
    state.providerRegistry = registry;
    const configuredBase = registry.providers?.techapi?.apiBase;
    if (typeof configuredBase === "string" && configuredBase.startsWith("https://")) {
      TECH_API_BASE = configuredBase.replace(/\/$/, "");
    }
  } catch (error) {
    console.warn("Provider registry tidak dapat dimuat; memakai konfigurasi TechAPI bawaan.", error);
  }
}

async function loadPriceSnapshot() {
  try {
    const response = await fetch("./data/prices.json", { cache: "no-cache" });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const data = await response.json();
    if (data.currency !== "IDR" || !Array.isArray(data.observations)) {
      throw new Error("Format snapshot harga tidak valid.");
    }
    state.priceData = data;
  } catch (error) {
    console.info("Snapshot harga Indonesia belum tersedia.", error);
    state.priceData = { status: "not-configured", observations: [] };
  }
}

async function loadExchangeRateSnapshot() {
  try {
    const response = await fetch("./data/exchange-rates.json", { cache: "no-cache" });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const data = await response.json();
    if (data.base !== "USD" || data.quote !== "IDR" || !Number.isFinite(data.rate) || data.rate <= 0) {
      throw new Error("Format kurs USD/IDR tidak valid.");
    }
    state.exchangeRate = { ...data, status: "snapshot" };
  } catch (error) {
    console.info("Snapshot kurs USD/IDR belum tersedia.", error);
  }
}

function refreshLiveExchangeRate() {
  fetch("https://api.frankfurter.dev/v2/rate/usd/idr", {
    cache: "no-store",
    signal: AbortSignal.timeout(8000)
  }).then(response => {
    if (!response.ok) throw new Error("Frankfurter HTTP " + response.status);
    return response.json();
  }).then(data => {
    if (data.base !== "USD" || data.quote !== "IDR" || !Number.isFinite(data.rate) || data.rate <= 0) {
      throw new Error("Respons kurs Frankfurter tidak valid.");
    }
    state.exchangeRate = {
      status: "live", provider: "frankfurter", base: data.base, quote: data.quote,
      rate: data.rate, date: data.date, fetchedAt: new Date().toISOString()
    };
    render();
    if (typeof window.refreshExtendedFeatures === "function") window.refreshExtendedFeatures();
  }).catch(error => {
    console.info("Kurs live tidak tersedia; memakai snapshot terakhir jika ada.", error);
  });
}

async function loadBenchmarkSnapshot() {
  try {
    const response = await fetch("./data/benchmarks.json", { cache: "no-cache" });
    if (!response.ok) throw new Error("HTTP " + response.status);
    const data = await response.json();
    if (!Array.isArray(data.observations)) throw new Error("Format benchmark tidak valid.");
    state.benchmarkData = data;
  } catch (error) {
    console.info("Snapshot benchmark mentah belum tersedia.", error);
    state.benchmarkData = { status: "not-configured", observations: [] };
  }
}

function prettifyBrand(slug) {
  const names = { apple:"Apple", samsung:"Samsung", xiaomi:"Xiaomi", poco:"POCO",
    redmi:"Redmi", oppo:"OPPO", vivo:"vivo", realme:"realme", oneplus:"OnePlus",
    google:"Google", motorola:"Motorola", nothing:"Nothing", tecno:"TECNO",
    infinix:"Infinix", huawei:"Huawei", honor:"HONOR", asus:"ASUS", sony:"Sony" };
  const key = String(slug || "").toLowerCase();
  return names[key] || key.split(/[-_]/).map(part => part.charAt(0).toUpperCase()+part.slice(1)).join(" ");
}

function normalizeCatalogModelName(name, brandSlug) {
  let value = String(name || "").trim();
  value = value.split("/")[0].replace(/\s*\((?:Huawei|Judy|Changxiang|China|Global|India|Europe|USA)[^)]*\)/gi, " ");
  value = value
    .replace(/\b\d{2,4}\s*(?:gb|tb)\b/gi, " ")
    .replace(/\b(?:dual\s*sim|td-lte|lte|cn|global|india|europe|usa)\b/gi, " ")
    .replace(/\b[A-Z]{2,5}-[A-Z0-9-]{2,}\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const brand = prettifyBrand(brandSlug);
  if (value.toLowerCase().startsWith(brand.toLowerCase() + " ")) value = value.slice(brand.length).trim();
  return value.replace(/[^a-z0-9]+/gi, " ").trim().toLowerCase();
}

function displayCatalogModelName(name, brandSlug) {
  const clean = normalizeCatalogModelName(name, brandSlug);
  if (!clean) return String(name || "").trim();
  const title = clean.split(" ").map((word, index) => {
    const special = { rog:"ROG", "5g":"5G", "4g":"4G", fe:"FE", se:"SE", xr:"XR", xs:"XS", gt:"GT", neo:"Neo", pro:"Pro", plus:"Plus", max:"Max", ultra:"Ultra", lite:"Lite", edge:"Edge", fold:"Fold", flip:"Flip", air:"Air", note:"Note", play:"Play", mini:"Mini" };
    if (/^[as]\d{1,3}$/.test(word)) return word.toUpperCase();
    return special[word] || (index === 0 ? word.charAt(0).toUpperCase() + word.slice(1) : word);
  }).join(" ");
  return prettifyBrand(brandSlug) + " " + title;
}

async function loadRemoteCatalog() {
  let index = null;
  let catalogSource = "snapshot-lokal";
  let snapshotMeta = null;

  try {
    const localResponse = await fetch("./data/catalog-index.json", { cache: "no-cache" });
    if (localResponse.ok) {
      const localIndex = await localResponse.json();
      if (Array.isArray(localIndex.fields) && Array.isArray(localIndex.rows) && localIndex.rows.length) {
        index = localIndex;
        snapshotMeta = localIndex;
      }
    }
  } catch (error) {
    console.info("Snapshot katalog lokal belum tersedia; memakai TechAPI langsung.", error);
  }

  if (!index) {
    const response = await fetch(`${TECH_API_BASE}/smartphones/search.json`, { cache: "default" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    index = await response.json();
    catalogSource = "TechAPI langsung";
  }
  if (!Array.isArray(index.fields) || !Array.isArray(index.rows)) {
    throw new Error("Format indeks TechAPI tidak dikenali.");
  }

  const positions = new Map(index.fields.map((field, position) => [field, position]));
  const field = (row, key) => positions.has(key) ? (row[positions.get(key)] ?? null) : null;
  const grouped = new Map();
  const currentYear = new Date().getFullYear();

  for (const row of index.rows) {
    const slug = field(row, "slug");
    const name = field(row, "name");
    const brandSlug = String(field(row, "brand") || "").toLowerCase();
    const releaseYear = Number(field(row, "year"));
    if (!slug || !name || !FAMILIAR_BRANDS.has(brandSlug)) continue;
    if (!Number.isInteger(releaseYear) || releaseYear < MIN_CATALOG_YEAR || releaseYear > currentYear) continue;
    if (/^[A-Z0-9_-]{2,10}$/.test(String(name).trim())) continue;

    const normalizedName = normalizeCatalogModelName(name, brandSlug);
    if (normalizedName.length < 3) continue;
    const modelGroupKey = brandSlug + ":" + normalizedName + ":" + releaseYear;
    const baseModelSlug = String(field(row, "base_model_slug") || slug);
    const variant = {
      slug: String(slug), name: String(name),
      ramGb: field(row, "ram_gb"),
      storageOptions: Array.isArray(field(row, "storage_options_gb")) ? field(row, "storage_options_gb") : [],
      releaseYear,
      variant: field(row, "variant") || null,
      verified: field(row, "verified") === true,
      baseModelSlug,
      soc: field(row, "soc"),
      batteryMah: field(row, "battery_mah"),
      displaySize: field(row, "display.size_inch"),
      msrpUsd: field(row, "msrp_usd")
    };
    if (!grouped.has(modelGroupKey)) grouped.set(modelGroupKey, { brandSlug, name, normalizedName, releaseYear, variants: [] });
    grouped.get(modelGroupKey).variants.push(variant);
  }

  const variantGroups = {};
  const remote = [];
  for (const [modelGroupKey, group] of grouped) {
    const variants = [...new Map(group.variants.map(item => [item.slug, item])).values()];
    variants.sort((a,b) =>
      Number(b.verified) - Number(a.verified) ||
      Number(b.slug === b.baseModelSlug) - Number(a.slug === a.baseModelSlug) ||
      Number(Boolean(b.ramGb)) - Number(Boolean(a.ramGb)) ||
      a.slug.localeCompare(b.slug)
    );
    variantGroups[modelGroupKey] = variants;

    const representative = variants.find(item => item.slug === item.baseModelSlug) || variants[0];
    const ramOptions = [...new Set(variants.map(item => Number(item.ramGb)).filter(value => Number.isFinite(value) && value > 0))].sort((a,b)=>a-b);
    const storageOptions = [...new Set(variants.flatMap(item => item.storageOptions.map(Number)).filter(value => Number.isFinite(value) && value > 0))].sort((a,b)=>a-b);
    const variantLabel = [
      ramOptions.length ? ramOptions.join("/") + " GB RAM" : "",
      storageOptions.length ? storageOptions.join("/") + " GB" : ""
    ].filter(Boolean).join(" · ");
    remote.push({
      id: representative.slug, slug: representative.slug,
      name: displayCatalogModelName(group.name, group.brandSlug),
      sourceName: group.name,
      brand: prettifyBrand(group.brandSlug), brandSlug: group.brandSlug,
      releaseYear: group.releaseYear,
      ramGb: ramOptions.length ? Math.max(...ramOptions) : null,
      ramOptions, storageOptions, modelGroupKey,
      baseModelSlug: representative.baseModelSlug,
      socSlug: representative.soc || "",
      batteryMah: typeof representative.batteryMah === "number" ? representative.batteryMah : null,
      displaySize: typeof representative.displaySize === "number" ? representative.displaySize : null,
      msrpUsd: typeof representative.msrpUsd === "number" ? representative.msrpUsd : null,
      priceIdr: null, provider: "techapi", variantLabel, specs: {},
      verified: variants.some(item => item.verified),
      source: { name:"TechAPI", urls:[], checkedAt:"-", status:variants.some(item => item.verified) ? "verified" : "unverified" }
    });
  }

  window.__phoneVariantGroups = variantGroups;
  const existing = new Set(dataIds());
  state.data.phones.push(...remote.filter(phone => !existing.has(phone.id)));
  const releaseLabel = snapshotMeta?.release ? ` · dataset ${snapshotMeta.release}` : "";
  $("#catalogStatus").textContent = `Katalog siap: ${remote.length.toLocaleString("id-ID")} model unik dari merek populer (rilis ${MIN_CATALOG_YEAR}–${currentYear}) · ${catalogSource}${releaseLabel}. Varian digabungkan; data belum terverifikasi diberi penanda.`;
  return true;
}
function dataIds() {
  return new Set((state.data?.phones || []).map(phone => phone.id));
}

function remoteValue(display, numeric) {
  const result = { display: display ?? "-" };
  if (typeof numeric === "number" && Number.isFinite(numeric)) result.numeric = numeric;
  return result;
}

function remoteCameraValue(camera, key) {
  if (!camera) return "-";
  if (key === "mp") return typeof camera.mp === "number" ? `${camera.mp} MP` : "-";
  if (key === "aperture") return typeof camera.aperture === "number" ? `f/${camera.aperture}` : "-";
  if (key === "focal") {
    const focal = camera.focal_length_mm ?? camera.focal_length;
    return typeof focal === "number" ? `${focal} mm` : "-";
  }
  if (key === "sensor") return camera.sensor || "-";
  if (key === "ois") return typeof camera.ois === "boolean" ? (camera.ois ? "Ya" : "Tidak") : "-";
  if (key === "af") {
    const af = camera.autofocus ?? camera.af;
    return typeof af === "boolean" ? (af ? "Ya" : "Tidak") : "-";
  }
  return "-";
}

function mapRemoteSpecs(detail, phone) {
  const specs = {};
  const fieldSources = {};
  const recordSource = {
    providerId: "techapi",
    name: "TechAPI",
    sourceUrls: Array.isArray(detail.source_urls) ? detail.source_urls : [],
    checkedAt: (detail.updated_at || detail.created_at || "").slice(0,10) || "-",
    verificationStatus: detail.verified === true ? "verified" : "unverified"
  };
  const set = (category, id, display, numeric) => {
    specs[category] ||= {};
    specs[category][id] = remoteValue(display, numeric);
    if (display !== "-" && display !== null && display !== undefined && display !== "") {
      fieldSources[`${category}.${id}`] = { ...recordSource };
    }
  };
  const cameras = Array.isArray(detail.cameras) ? detail.cameras : [];
  const camera = type => cameras.find(item => item.type === type);
  const main = camera("main"), tele = camera("telephoto"), ultra = camera("ultrawide"), selfie = camera("selfie");
  const extra = cameras.filter(item => !["main","telephoto","ultrawide","selfie"].includes(item.type));
  const d = detail.dimensions || {};
  const display = detail.display || {};
  const body = detail.body || {};
  const conn = detail.connectivity || {};
  const soc = detail.soc && typeof detail.soc === "object" ? detail.soc : {};
  const ram = detail.ram_gb;
  const storage = detail.storage_options_gb;
  const memory = [typeof ram === "number" ? `${ram} GB RAM` : "",
    Array.isArray(storage) && storage.length ? `${storage.join(" / ")} GB` : ""].filter(Boolean).join(" · ");

  set("umum","release",detail.release_date || "-");
  set("umum","price","-");
  set("umum","official","-");
  set("body","dimensions",[d.height_mm,d.width_mm,d.depth_mm].every(n => typeof n === "number") ? `${d.height_mm} × ${d.width_mm} × ${d.depth_mm} mm` : "-");
  set("body","weight",typeof detail.weight_g === "number" ? `${detail.weight_g} g` : "-",detail.weight_g);
  const materials = body.materials ?? body.material ?? detail.materials;
  set("body","materials",Array.isArray(materials) ? materials.join(", ") : (typeof materials === "string" ? materials : "-"));
  set("body","sim",typeof conn.sim === "string" ? conn.sim : "-");
  set("body","ip",detail.ip_rating || "-");
  set("display","panel",display.type || display.panel || "-");
  set("display","size",typeof display.size_inch === "number" ? `${display.size_inch} inci` : "-",display.size_inch);
  set("display","resolution",display.resolution || "-");
  set("display","ppi",typeof display.ppi === "number" ? `${display.ppi} ppi` : "-",display.ppi);
  set("display","refresh",typeof display.refresh_hz === "number" ? `${display.refresh_hz} Hz` : "-",display.refresh_hz);
  set("display","brightness",typeof display.brightness_nits === "number" ? `${display.brightness_nits} nits` : "-",display.brightness_nits);
  set("display","pwm","-"); set("display","protection",display.protection || "-");
  set("platform","os",[detail.os,detail.os_version].filter(Boolean).join(" ") || "-");
  set("platform","os_updates","-"); set("platform","security_updates","-");
  set("platform","chipset",soc.name || (typeof detail.soc === "string" ? detail.soc : "-"));
  set("platform","cpu","-"); set("platform","gpu",soc.gpu_name || detail.gpu_name || "-");
  set("memory","ram_storage",memory || phone.variantLabel || "-");
  set("memory","ufs","-"); set("memory","microsd",typeof conn.microsd === "boolean" ? (conn.microsd ? "Ya" : "Tidak") : "-");

  for (const [id,type,key] of [
    ["main_camera","main","mp"],["main_aperture","main","aperture"],["main_focal","main","focal"],
    ["main_sensor","main","sensor"],["main_ois","main","ois"],["main_af","main","af"],
    ["telephoto","telephoto","mp"],["tele_aperture","telephoto","aperture"],["tele_focal","telephoto","focal"],
    ["tele_sensor","telephoto","sensor"],["tele_ois","telephoto","ois"],["tele_af","telephoto","af"],
    ["ultrawide","ultrawide","mp"],["ultra_aperture","ultrawide","aperture"],["ultra_focal","ultrawide","focal"],
    ["ultra_sensor","ultrawide","sensor"],["ultra_ois","ultrawide","ois"],["ultra_af","ultrawide","af"],
    ["selfie","selfie","mp"],["selfie_aperture","selfie","aperture"],["selfie_sensor","selfie","sensor"],["selfie_ois","selfie","ois"]
  ]) set(type === "selfie" ? "front_camera" : "rear_camera",id,remoteCameraValue(camera(type),key));
  set("rear_camera","other_camera",extra.length ? extra.map(item => remoteCameraValue(item,"mp")).join(", ") : "-");
  set("rear_camera","video_rear","-"); set("front_camera","video_front","-");
  set("audio","speakers","-"); set("audio","jack","-"); set("audio","codecs","-");
  const network = String(conn.network || conn.network_type || "");
  set("connectivity","network5g",/5g/i.test(network) ? "Ya" : "-");
  set("connectivity","wifi",conn.wifi || "-"); set("connectivity","bluetooth",conn.bluetooth || "-");
  set("connectivity","nfc",typeof conn.nfc === "boolean" ? (conn.nfc ? "Ya" : "Tidak") : (conn.nfc || "-"));
  set("connectivity","gps",typeof conn.gps === "string" ? conn.gps : "-");
  set("connectivity","usb",conn.usb || "-"); set("connectivity","ir",conn.ir || "-");
  set("sensors","sensors_list","-");
  set("battery","capacity",typeof detail.battery_mah === "number" ? `${detail.battery_mah} mAh` : "-",detail.battery_mah);
  set("battery","wired",typeof detail.charging_wired_w === "number" ? `${detail.charging_wired_w} W` : "-",detail.charging_wired_w);
  set("battery","wireless",typeof detail.charging_wireless_w === "number" ? `${detail.charging_wireless_w} W` : "-",detail.charging_wireless_w);
  set("battery","reverse","-");
  set("benchmark","antutu","-"); set("benchmark","geekbench_single","-");
  set("benchmark","geekbench_multi","-"); set("benchmark","3dmark","-"); set("benchmark","battery_score","-");

  phone.specs = specs;
  phone.fieldSources = fieldSources;
  phone.remoteDetail = detail;
  phone.score = detail.score || null;
  phone.priceUsd = typeof detail.msrp_usd === "number" ? detail.msrp_usd : null;
  phone.source = {
    name:"TechAPI", urls:Array.isArray(detail.source_urls) ? detail.source_urls : [],
    checkedAt:(detail.updated_at || detail.created_at || "").slice(0,10) || "-",
    status:detail.verified === true ? "verified" : "unverified"
  };
  phone.name = detail.name || phone.name;
  phone.brand = detail.brand?.name || phone.brand;
}

function ensureSelectedDetails() {
  if (!state.data) return;
  for (const phone of selectedPhones()) {
    if (phone.provider !== "techapi" || phone.detailLoaded || state.detailPending.has(phone.id)) continue;
    state.detailPending.add(phone.id);
    fetch(`${TECH_API_BASE}/smartphones/${encodeURIComponent(phone.id)}/index.json`)
      .then(response => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then(detail => { mapRemoteSpecs(detail, phone); phone.detailLoaded = true; })
      .catch(error => {
        console.error("Detail HP gagal dimuat:", phone.id, error);
        phone.detailLoaded = true;
        phone.source = { name:"TechAPI", urls:[], checkedAt:"-", status:"unverified" };
      })
      .finally(() => {
        state.detailPending.delete(phone.id);
        render();
      });
  }
}

function getPriceObservation(phoneId) {
  return state.priceData?.observations?.find(item => item.phoneId === phoneId) || null;
}

const BENCHMARK_FIELD_MAP = {
  antutu: ["antutu"],
  geekbench_single: ["geekbench6-single", "geekbench6_single", "geekbench-single"],
  geekbench_multi: ["geekbench6-multi", "geekbench6_multi", "geekbench-multi"],
  "3dmark": ["3dmark", "3dmark-wild-life", "3dmark-wildlife"]
};

function getBenchmarkObservation(phoneId, itemId) {
  const allowed = BENCHMARK_FIELD_MAP[itemId] || [];
  if (!allowed.length) return null;
  return (state.benchmarkData?.observations || [])
    .filter(item => item.phoneId === phoneId && allowed.includes(String(item.benchmark).toLowerCase()))
    .filter(item => Number.isFinite(item.score) && item.suiteVersion && item.platform && item.unit)
    .sort((a,b) => Date.parse(b.observedAt || "") - Date.parse(a.observedAt || ""))[0] || null;
}

function formatIDR(value) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency", currency: "IDR", maximumFractionDigits: 0
  }).format(value);
}

function getGlobalReferencePrice(phoneId) {
  const phone = state.data?.phones?.find(item => item.id === phoneId);
  const amountUsd = phone?.msrpUsd ?? phone?.priceUsd;
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) return null;
  const rate = state.exchangeRate?.rate;
  return {
    amount: amountUsd, currency: "USD",
    idrAmount: Number.isFinite(rate) && rate > 0 ? Math.round(amountUsd * rate) : null,
    rate, rateDate: state.exchangeRate?.date || null,
    provider: "TechAPI", sourceUrl: "https://github.com/GetTechAPI/TechAPI",
    checkedAt: phone?.source?.checkedAt || "-"
  };
}

function formatGlobalReferencePrice(reference) {
  if (!reference) return "-";
  const usd = new Intl.NumberFormat("en-US", {
    style: "currency", currency: "USD", maximumFractionDigits: 0
  }).format(reference.amount);
  if (!Number.isFinite(reference.idrAmount)) return usd + " · MSRP global";
  const idr = formatIDR(reference.idrAmount);
  const date = reference.rateDate ? " · kurs " + reference.rateDate : "";
  return usd + " (≈ " + idr + date + ")";
}

function getValue(phone, categoryId, itemId) {
  if (categoryId === "umum" && itemId === "global_msrp") {
    const reference = getGlobalReferencePrice(phone.id);
    if (reference) {
      return {
        display: formatGlobalReferencePrice(reference),
        numeric: reference.amount, source: "TechAPI MSRP",
        checkedAt: reference.checkedAt, sourceUrl: reference.sourceUrl,
        comparisonGroup: "MSRP:USD"
      };
    }
  }
  if (categoryId === "umum" && itemId === "price") {
    const observation = getPriceObservation(phone.id);
    if (observation && Number.isFinite(observation.minPrice)) {
      return {
        display: `Mulai ${formatIDR(observation.minPrice)}`,
        numeric: observation.minPrice,
        source: "dprice",
        checkedAt: observation.observedAt || "-",
        comparisonGroup: "IDR:new"
      };
    }
  }
  if (categoryId === "benchmark") {
    const observation = getBenchmarkObservation(phone.id, itemId);
    if (observation) {
      return {
        display: `${Number(observation.score).toLocaleString("id-ID")} ${observation.unit || ""} · ${observation.suiteVersion}`,
        numeric: observation.score,
        source: observation.provider || "benchmark",
        checkedAt: observation.observedAt || "-",
        sourceUrl: observation.sourceUrl || "",
        comparisonGroup: [observation.benchmark, observation.suiteVersion, observation.platform, observation.unit].join(":")
      };
    }
  }
  if (phone.provider === "techapi" && !phone.detailLoaded) return { display: "Memuat…" };
  return phone.specs?.[categoryId]?.[itemId] ?? { display: "-" };
}
function displayValue(value) {
  if (value === null || value === undefined || value === "") return "-";
  if (typeof value === "object") return value.display ?? "-";
  return value;
}
function selectedPhones() {
  return state.selected.map(id => state.data.phones.find(phone => phone.id === id)).filter(Boolean);
}
function getMetric(value) {
  if (!value || typeof value !== "object" || typeof value.numeric !== "number" || !Number.isFinite(value.numeric)) return null;
  return value.numeric;
}
function isDifferent(values) {
  const displayed = values.map(displayValue);
  const known = displayed.filter(value => value !== "-" && value !== "Memuat…");
  return known.length > 0 && (new Set(known).size > 1 || displayed.includes("-"));
}
function findBestIndexes(values, better) {
  if (!better || !["higher", "lower"].includes(better)) return [];
  const metrics = values.map(getMetric);
  const available = metrics.map((number, index) => ({number, index})).filter(item => item.number !== null);
  if (available.length < 2) return [];
  const groups = [...new Set(available.map(item => values[item.index]?.comparisonGroup).filter(Boolean))];
  if (groups.length > 1) return [];
  const bestValue = better === "higher"
    ? Math.max(...available.map(item => item.number))
    : Math.min(...available.map(item => item.number));
  return available.filter(item => item.number === bestValue).map(item => item.index);
}
function renderOptions() {
  const rawQuery = state.query.trim();
  const dropdown = $("#phoneOptions");
  const shouldShow = state.searchOpen && rawQuery.length >= MIN_QUERY_LENGTH;
  dropdown.hidden = !shouldShow;
  $("#phoneSearch").setAttribute("aria-expanded", String(shouldShow));

  if (!shouldShow) {
    dropdown.innerHTML = "";
    $("#selectionCount").textContent = `${state.selected.length} / 3 HP dipilih`;
    return;
  }

  const query = rawQuery.toLocaleLowerCase("id");
  const allMatches = state.data.phones.filter(phone =>
    `${phone.name} ${phone.brand} ${phone.variantLabel || ""}`.toLocaleLowerCase("id").includes(query)
  );
  allMatches.sort((a, b) => {
    const rank = phone => {
      const name = phone.name.toLocaleLowerCase("id");
      const brand = phone.brand.toLocaleLowerCase("id");
      if (name === query) return 0;
      if (name.startsWith(query)) return 1;
      if (brand.startsWith(query)) return 2;
      return 3;
    };
    return rank(a) - rank(b) || (b.releaseYear || 0) - (a.releaseYear || 0) || a.name.localeCompare(b.name, "id");
  });

  const matches = allMatches.slice(0, MAX_RESULTS);
  dropdown.innerHTML = matches.length ? matches.map(phone => {
    const checked = state.selected.includes(phone.id);
    const disabled = !checked && state.selected.length >= 3;
    return `<button class="phone-option" type="button" data-add="${escapeHtml(phone.id)}" aria-pressed="${checked}" ${disabled ? "disabled" : ""}>
      <span class="option-check">${checked ? "✓" : ""}</span><span class="option-copy"><strong>${escapeHtml(phone.name)}</strong>
      <small>${escapeHtml(phone.brand)}${phone.variantLabel ? ` · ${escapeHtml(phone.variantLabel)}` : ""}</small></span>
    </button>`;
  }).join("") : `<p class="source-note">Tidak ada HP populer yang cocok. Coba nama model atau merek lain.</p>`;
  if (allMatches.length > MAX_RESULTS) {
    dropdown.innerHTML += `<p class="source-note">Menampilkan ${MAX_RESULTS} dari ${allMatches.length.toLocaleString("id-ID")} hasil. Persempit pencarian.</p>`;
  }
  $("#selectionCount").textContent = `${state.selected.length} / 3 HP dipilih`;
}
function renderSelectedChips() {
  $("#selectedPhones").innerHTML = selectedPhones().map(phone =>
    `<span class="selected-chip">${escapeHtml(phone.name)}<button type="button" data-remove="${escapeHtml(phone.id)}" aria-label="Hapus ${escapeHtml(phone.name)}">×</button></span>`
  ).join("");
}
function renderSource(source) {
  if (!source) return `<small class="source-note">Sumber tidak tersedia</small>`;
  const status = source.status === "verified" ? "Terverifikasi" : "Belum diverifikasi";
  const links = [...(source.urls || []), source.url].filter(Boolean).slice(0, 2)
    .map((url, index) => {
      try {
        const safe = new URL(url);
        if (!["https:","http:"].includes(safe.protocol)) return "";
        return `<a href="${escapeHtml(safe.href)}" target="_blank" rel="noopener noreferrer">Sumber ${index+1}</a>`;
      } catch { return ""; }
    }).filter(Boolean).join(" · ");
  const date = source.checkedAt && source.checkedAt !== "-" ? `Data diperbarui: ${escapeHtml(source.checkedAt)}` : "Tanggal pemeriksaan: -";
  return `<small class="source-note ${source.status === "verified" ? "verified" : "unverified"}">${status} · ${date}${links ? `<br>${links}` : ""}</small>`;
}

function renderTable() {
  const phones = selectedPhones();
  $("#compareHint").textContent = phones.length
    ? `${phones.length} perangkat dibandingkan · Geser tabel ke samping untuk melihat semua kolom.`
    : "Pilih perangkat untuk memulai perbandingan.";
  if (!phones.length) {
    $("#compareRoot").innerHTML = `<div class="empty-state"><div class="empty-icon">▤</div><strong>Belum ada perangkat dipilih</strong><p>Pilih satu atau lebih HP di bagian atas.</p></div>`;
    return;
  }
  const columns = phones.map(phone => `<th scope="col"><div class="phone-head"><span>${escapeHtml(phone.name)}${renderSource(phone.source)}</span><button type="button" data-remove="${escapeHtml(phone.id)}" aria-label="Hapus ${escapeHtml(phone.name)}">×</button></div></th>`).join("");
  let body = "";
  for (const category of state.data.categories) {
    const rows = category.items.map(item => {
      const values = phones.map(phone => getValue(phone, category.id, item.id));
      if (state.differencesOnly && !isDifferent(values)) return "";
      const best = findBestIndexes(values, item.better);
      const cells = values.map((value, index) => {
        const phone = phones[index];
        const source = value?.source === "dprice"
          ? { name: "DPrice", checkedAt: value.checkedAt || "-", sourceUrl: "https://dprice.id/" }
          : value?.source
            ? { name: value.source, checkedAt: value.checkedAt || "-", sourceUrl: value.sourceUrl || "" }
            : phone.fieldSources?.[`${category.id}.${item.id}`];
        const candidateUrl = source?.sourceUrl || source?.url || source?.sourceUrls?.[0] || source?.urls?.[0] || "";
        let sourceLink = "";
        try {
          const parsed = new URL(candidateUrl);
          if (["https:", "http:"].includes(parsed.protocol)) {
            sourceLink = ` · <a href="${escapeHtml(parsed.href)}" target="_blank" rel="noopener noreferrer">sumber</a>`;
          }
        } catch { /* no public source URL */ }
        const note = source
          ? `<small class="cell-source-note">${escapeHtml(source.name || source.providerId || "Sumber")}${source.checkedAt && source.checkedAt !== "-" ? ` · ${escapeHtml(String(source.checkedAt).slice(0,10))}` : ""}${sourceLink}</small>`
          : "";
        return `<td class="${best.includes(index) ? "best-cell" : ""}"><span class="cell-value">${escapeHtml(displayValue(value))}</span>${note}</td>`;
      }).join("");
      return `<tr><th scope="row" class="label-col">${escapeHtml(item.label)}</th>${cells}</tr>`;
    }).join("");
    if (rows) body += `<tr class="category-row"><th class="label-col" scope="colgroup">${escapeHtml(category.name)}</th><th colspan="${phones.length}"></th></tr>${rows}`;
  }
  if (!body) body = `<tr><td class="label-col">Hasil</td><td colspan="${phones.length}">Tidak ada baris berbeda berdasarkan data yang tersedia.</td></tr>`;
  const table = `<table class="compare-table"><thead><tr><th class="label-col" scope="col">Spesifikasi</th>${columns}</tr></thead><tbody>${body}</tbody></table>`;
  $("#compareRoot").innerHTML = table;
}
function updateUrl() {
  const url = new URL(window.location.href);
  if (state.selected.length) url.searchParams.set("hp", state.selected.join(","));
  else url.searchParams.delete("hp");
  window.history.replaceState({}, "", url);
}
function render() {
  renderOptions();
  renderSelectedChips();
  renderTable();
  updateUrl();
  ensureSelectedDetails();
}
function addPhone(id) {
  if (state.selected.includes(id) || state.selected.length >= 3) return;
  state.selected.push(id);
  render();
}
function removePhone(id) {
  state.selected = state.selected.filter(selectedId => selectedId !== id);
  render();
}
function restoreFromUrl() {
  const requested = new URLSearchParams(window.location.search).get("hp");
  if (!requested) return;
  const validIds = requested.split(",").filter(id => state.data.phones.some(phone => phone.id === id));
  state.selected = [...new Set(validIds)].slice(0, 3);
}

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  window.setTimeout(() => toast.classList.remove("show"), 2200);
}
async function shareUrl() {
  const url = window.location.href;
  try {
    await navigator.clipboard.writeText(url);
    showToast("Tautan perbandingan disalin.");
  } catch {
    window.prompt("Salin tautan ini:", url);
  }
}
function initTheme() {
  const saved = localStorage.getItem("komparasihp-theme");
  const preferred = window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark";
  document.documentElement.dataset.theme = saved || preferred;
  $("#themeButton").textContent = document.documentElement.dataset.theme === "dark" ? "☼" : "☾";
}
function toggleTheme() {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  localStorage.setItem("komparasihp-theme", next);
  $("#themeButton").textContent = next === "dark" ? "☼" : "☾";
}
function bindEvents() {
  $("#phoneSearch").addEventListener("focus", () => {
    state.searchOpen = true;
    renderOptions();
  });
  $("#phoneSearch").addEventListener("input", event => {
    state.query = event.target.value;
    state.searchOpen = true;
    renderOptions();
  });
  $("#phoneSearch").addEventListener("keydown", event => {
    if (event.key === "Escape") {
      state.searchOpen = false;
      renderOptions();
      $("#phoneSearch").blur();
    }
  });
  $("#clearSearch").addEventListener("click", () => {
    $("#phoneSearch").value = "";
    state.query = "";
    state.searchOpen = false;
    renderOptions();
    $("#phoneSearch").focus();
  });
  $("#phoneOptions").addEventListener("click", event => {
    const button = event.target.closest("[data-add]");
    if (button) {
      const id = button.dataset.add;
      state.selected.includes(id) ? removePhone(id) : addPhone(id);
    }
  });
  document.addEventListener("click", event => {
    const button = event.target.closest("[data-remove]");
    if (button) removePhone(button.dataset.remove);

    if (!event.target.closest(".search-area") && state.searchOpen) {
      state.searchOpen = false;
      renderOptions();
    }
  });
  $("#differencesOnly").addEventListener("change", event => {
    state.differencesOnly = event.target.checked;
    renderTable();
  });
  $("#shareButton").addEventListener("click", shareUrl);
  $("#themeButton").addEventListener("click", toggleTheme);
}
async function init() {
  initTheme();
  bindEvents();
  try {
    state.data = await loadPhoneData();
    await Promise.all([loadProviderRegistry(), loadPriceSnapshot(), loadExchangeRateSnapshot(), loadBenchmarkSnapshot()]);
    $("#catalogStatus").textContent = "Data contoh lokal siap. Memuat katalog…";
    // Mount navigasi dan tampilan dari data lokal terlebih dahulu.
    // Tab tidak lagi menunggu respons katalog eksternal.
    renderOptions();
    renderSelectedChips();
    renderTable();
    window.__komparasiApp = {
      state, render, addPhone, removePhone, selectedPhones, mapRemoteSpecs,
      getPriceObservation, getGlobalReferencePrice, getBenchmarkObservation,
      formatIDR, formatGlobalReferencePrice
    };
    if (typeof window.initExtendedFeatures === "function") window.initExtendedFeatures();
    refreshLiveExchangeRate();

    try {
      await loadRemoteCatalog();
      $("#phoneSearch").placeholder = "Cari semua merek atau model HP…";
      if (typeof window.refreshExtendedFeatures === "function") window.refreshExtendedFeatures();
    } catch (error) {
      console.error("Katalog TechAPI tidak dapat dimuat:", error);
      state.catalogError = error.message;
      $("#catalogStatus").textContent = "Katalog eksternal tidak tersedia. Data lokal tetap dapat digunakan.";
      if (typeof window.refreshExtendedFeatures === "function") window.refreshExtendedFeatures();
    }

    restoreFromUrl();
    render();
  } catch (error) {
    console.error(error);
    $("#catalogStatus").textContent = "Data lokal tidak dapat dimuat.";
    $("#compareRoot").innerHTML = `<div class="empty-state"><strong>Data tidak dapat dimuat</strong><p>${escapeHtml(error.message)} Pastikan dijalankan melalui server lokal, bukan file://.</p></div>`;
  }
}
document.addEventListener("DOMContentLoaded", init);


/* -------------------------------------------------------------------------
   Fitur statis lanjutan: jelajah, detail, varian, favorit, riwayat,
   rekomendasi berbasis skor sumber, salin tabel, dan ekspor PDF.
   ------------------------------------------------------------------------- */
(() => {
  "use strict";
  const FAV_KEY = "komparasihp:favorites:v1";
  const HISTORY_KEY = "komparasihp:history:v1";
  const PAGE_SIZE = 24;
  let app = null;
  let activeView = "compare";
  let selectedDetail = null;
  let selectedDetailPhone = null;
  let explorePage = 1;
  let recommendationLoaded = false;
  let recommendationLoading = false;
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const safeText = value => String(value ?? "").replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
  const toast = message => { const el=$("#toast"); if(!el)return; el.textContent=message; el.classList.add("show"); window.setTimeout(()=>el.classList.remove("show"),2200); };
  const readList = key => { try { const x=JSON.parse(localStorage.getItem(key)||"[]"); return Array.isArray(x)?x.filter(v=>typeof v==="string"):[]; } catch { return []; } };
  const writeList = (key,value) => { try { localStorage.setItem(key,JSON.stringify(value)); } catch(e) { console.warn("Penyimpanan browser tidak tersedia.",e); } };
  const getPhone = id => app?.state?.data?.phones?.find(p=>p.id===id||p.slug===id)||null;
  const favorites = () => readList(FAV_KEY);
  const historyItems = () => readList(HISTORY_KEY);
  const isFavorite = id => favorites().includes(id);
  function resolvePhone(id) {
    const existing=getPhone(id); if(existing)return existing;
    for(const [baseSlug,variants] of Object.entries(window.__phoneVariantGroups||{})) {
      const v=variants.find(item=>item.slug===id); if(!v)continue;
      const base=getPhone(baseSlug); if(!base)return null;
      const clone={...base,id:v.slug,slug:v.slug,name:v.name||base.name,
        variantLabel:[typeof v.ramGb==="number"?v.ramGb+" GB RAM":"",
          Array.isArray(v.storageOptions)&&v.storageOptions.length?v.storageOptions.map(n=>n+" GB").join("/"):""].filter(Boolean).join(" · "),
        ramGb:v.ramGb??base.ramGb??null,storageOptions:v.storageOptions||base.storageOptions||[],
        baseModelSlug:baseSlug,specs:{},detailLoaded:false,
        source:{name:"TechAPI",urls:[],checkedAt:"-",status:"unverified"}};
      app.state.data.phones.push(clone); return clone;
    }
    return null;
  }
  function toggleFavorite(id) {
    const list=favorites(), next=list.includes(id)?list.filter(x=>x!==id):[id,...list];
    writeList(FAV_KEY,next); renderLibrary(); renderExplore();
    if(selectedDetailPhone?.id===id)renderDetailActions();
    toast(next.includes(id)?"HP disimpan ke favorit.":"HP dihapus dari favorit.");
  }
  function addHistory(id) { writeList(HISTORY_KEY,[id,...historyItems().filter(x=>x!==id)].slice(0,25)); }
  function page(id) { const el=document.createElement("section"); el.id=id; el.className="feature-view"; el.hidden=true; return el; }
  function buildFeatureViews() {
    const main=$("main.page"), compare=document.createElement("div");
    compare.id="compareView"; compare.className="compare-view";
    while(main.firstChild)compare.append(main.firstChild);
    main.append(compare);
    let nav=$(".main-nav");
    if(!nav) {
      nav=document.createElement("nav");
      nav.className="main-nav";
      nav.setAttribute("aria-label","Navigasi utama");
      nav.innerHTML='<div class="main-nav-inner"><a class="nav-tab" href="?view=compare" data-feature-view="compare">Komparasi</a><a class="nav-tab" href="?view=explore" data-feature-view="explore">Jelajahi HP</a><a class="nav-tab" href="?view=recommendations" data-feature-view="recommendations">Rekomendasi</a><a class="nav-tab" href="?view=library" data-feature-view="library">Favorit & riwayat</a></div>';
      $(".topbar").insertAdjacentElement("afterend",nav);
    }
    const explore=page("exploreView");
    explore.innerHTML='<div class="feature-heading"><div><p class="eyebrow">KATALOG SMARTPHONE</p><h1>Jelajahi HP</h1><p class="feature-muted">Saring model berdasarkan merek, tahun rilis, RAM, dan chipset.</p></div><span id="exploreCount" class="count-pill">Memuat katalog…</span></div><section class="panel filter-panel"><div class="filter-grid"><label>Nama model<input id="exploreQuery" type="search" placeholder="Cari nama HP…"></label><label>Merek<select id="filterBrand"><option value="">Semua merek</option></select></label><label>Tahun rilis<select id="filterYear"><option value="">Semua tahun</option></select></label><label>RAM minimal<select id="filterRam"><option value="">Semua RAM</option><option value="4">4 GB</option><option value="6">6 GB</option><option value="8">8 GB</option><option value="12">12 GB</option><option value="16">16 GB</option></select></label><label>Chipset mengandung<input id="filterChipset" type="search" placeholder="Contoh: Snapdragon"></label><label>Harga minimum (Rp)<input id="filterPriceMin" type="number" min="0" step="10000" placeholder="Tidak dibatasi" disabled></label><label>Harga maksimum (Rp)<input id="filterPriceMax" type="number" min="0" step="10000" placeholder="Tidak dibatasi" disabled></label></div><p id="priceFilterStatus" class="field-note">Filter harga aktif setelah snapshot DPrice tersedia. Harga global USD tidak dikonversi menjadi Rupiah.</p><button id="resetFilters" class="secondary-button" type="button">Reset filter</button></section><div id="exploreResults" class="device-grid" aria-live="polite"></div><div class="load-more-wrap"><button id="loadMoreExplore" class="secondary-button" type="button">Muat lebih banyak</button></div>';
    const recommendations=page("recommendationsView");
    recommendations.innerHTML='<div class="feature-heading"><div><p class="eyebrow">PILIH BERDASARKAN KEBUTUHAN</p><h1>Rekomendasi HP</h1><p class="feature-muted">Urutan berdasarkan skor kategori yang diterbitkan penyedia data.</p></div></div><section class="panel recommendation-panel"><label class="recommend-select">Kebutuhan<select id="recommendCategory"><option value="overall">Keseimbangan keseluruhan</option><option value="performance">Gaming & performa</option><option value="camera">Fotografi</option><option value="battery">Baterai</option><option value="display">Layar</option></select></label><p class="field-note">Skor 0–100 TechAPI merupakan skor turunan spesifikasi, bukan hasil pengujian independen KomparasiHP. Skor performa bukan FPS game. Skor kosong tidak diestimasi.</p><label class="recommend-select budget-filter">Batas harga maksimum (Rp)<input id="recommendBudget" type="number" min="0" step="10000" placeholder="Tidak dibatasi" disabled></label><p id="recommendPriceStatus" class="field-note">Filter anggaran akan aktif jika data harga Indonesia tersedia.</p></section><p id="recommendationStatus" class="field-note" role="status">Pilih kategori untuk memuat kandidat.</p><div id="recommendationResults" class="device-grid"></div>';
    const library=page("libraryView");
    library.innerHTML='<div class="feature-heading"><div><p class="eyebrow">TERSIMPAN DI BROWSER INI</p><h1>Favorit & riwayat</h1><p class="feature-muted">Data disimpan secara lokal dan tidak tersinkron ke perangkat lain.</p></div></div><section class="library-section"><div class="section-heading"><h2>HP favorit</h2><span id="favoriteCount" class="count-pill">0 perangkat</span></div><div id="favoriteResults" class="device-grid"></div></section><section class="library-section"><div class="section-heading"><h2>Terakhir dilihat</h2><button id="clearHistory" class="text-button" type="button">Hapus riwayat</button></div><div id="historyResults" class="device-grid"></div></section>';
    const detail=page("detailView"); detail.classList.add("detail-view");
    detail.innerHTML='<div class="detail-back-row"><button id="backFromDetail" class="secondary-button" type="button">← Kembali</button><span class="detail-route-note">Detail perangkat</span></div><div id="detailContent"></div>';
    main.append(explore,recommendations,library,detail);
    const actions=document.createElement("div"); actions.className="compare-actions";
    actions.innerHTML='<button id="copyCompare" class="secondary-button" type="button">Salin tabel</button><button id="exportCompare" class="primary-button" type="button">Ekspor PDF</button>';
    $(".compare-toolbar").append(actions);
    // Delegasi pada document (capture) membuat tab tetap terjangkau meski ada lapisan visual di sekitar nav.
    document.addEventListener("click",e=>{
      const target=e.target instanceof Element ? e.target : e.target?.parentElement;
      const link=target?.closest("a[data-feature-view]");
      if(!link || !nav.contains(link)) return;
      e.preventDefault();
      e.stopPropagation();
      navigate(link.dataset.featureView);
    },true);
    main.addEventListener("click",handleActions);
    $("#exploreQuery").addEventListener("input",()=>{explorePage=1;renderExplore();});
    ["filterBrand","filterYear","filterRam"].forEach(id=>$("#"+id).addEventListener("change",()=>{explorePage=1;renderExplore();}));
    $("#filterChipset").addEventListener("input",()=>{explorePage=1;renderExplore();});
    ["filterPriceMin","filterPriceMax"].forEach(id=>$("#"+id).addEventListener("input",()=>{explorePage=1;renderExplore();}));
    $("#recommendBudget").addEventListener("input",renderRecommendations);
    $("#resetFilters").addEventListener("click",resetFilters);
    $("#loadMoreExplore").addEventListener("click",()=>{explorePage++;renderExplore();});
    $("#recommendCategory").addEventListener("change",renderRecommendations);
    $("#clearHistory").addEventListener("click",()=>{writeList(HISTORY_KEY,[]);renderLibrary();toast("Riwayat dihapus.");});
    $("#backFromDetail").addEventListener("click",()=>navigate("explore"));
    $("#copyCompare").addEventListener("click",copyComparison);
    $("#exportCompare").addEventListener("click",()=>window.print());
    window.addEventListener("popstate",syncRoute);
    populateFilters();
  }
  function navigate(view,slug="") {
    activeView=view; const url=new URL(location.href);
    if(view==="compare")url.searchParams.delete("view");else url.searchParams.set("view",view);
    if(view==="detail"&&slug)url.searchParams.set("detail",slug);else url.searchParams.delete("detail");
    history.pushState({},"",url);renderRoute();
    if(view==="explore")renderExplore();if(view==="library")renderLibrary();
    if(view==="recommendations")renderRecommendations();if(view==="detail"&&slug)openDetail(slug,false);
  }
  function syncRoute() {
    const params=new URLSearchParams(location.search),slug=params.get("detail");
    activeView=slug?"detail":(params.get("view")||"compare");renderRoute();
    if(activeView==="explore")renderExplore();if(activeView==="library")renderLibrary();
    if(activeView==="recommendations")renderRecommendations();if(activeView==="detail"&&slug)openDetail(slug,false);
  }
  function renderRoute() {
    const pages={compare:$("#compareView"),explore:$("#exploreView"),recommendations:$("#recommendationsView"),library:$("#libraryView"),detail:$("#detailView")};
    if(!pages[activeView])activeView="compare";
    Object.entries(pages).forEach(([key,el])=>el.hidden=key!==activeView);
    $$("[data-feature-view]").forEach(button=>{const active=button.dataset.featureView===activeView||(activeView==="detail"&&button.dataset.featureView==="explore");button.classList.toggle("active",active);button.setAttribute("aria-current",active?"page":"false");});
    const titles={compare:"Komparasi HP",explore:"Jelajahi HP",recommendations:"Rekomendasi HP",library:"Favorit & Riwayat"};
    document.title=(activeView==="detail"&&selectedDetailPhone?selectedDetailPhone.name:titles[activeView]||"Komparasi HP")+" — KomparasiHP";
    window.scrollTo({top:0,behavior:"auto"});
  }
  function populateFilters() {
    const phones=app.state.data.phones.filter(p=>p.provider==="techapi");
    const brands=[...new Set(phones.map(p=>p.brand).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"id"));
    const years=[...new Set(phones.map(p=>p.releaseYear).filter(Number.isInteger))].sort((a,b)=>b-a);
    $("#filterBrand").innerHTML='<option value="">Semua merek</option>'+brands.map(b=>'<option value="'+safeText(b.toLowerCase())+'">'+safeText(b)+"</option>").join("");
    $("#filterYear").innerHTML='<option value="">Semua tahun</option>'+years.map(y=>'<option value="'+y+'">'+y+"</option>").join("");
    const priceCount = (app.state.priceData?.observations || []).length;
    const priceEnabled = priceCount > 0;
    ["filterPriceMin","filterPriceMax","recommendBudget"].forEach(id=>$("#"+id).disabled=!priceEnabled);
    $("#priceFilterStatus").textContent = priceEnabled
      ? priceCount.toLocaleString("id-ID") + " model/varian memiliki observasi harga IDR. Harga diamati, bukan jaminan harga checkout."
      : "Harga Indonesia belum tersedia. Tambahkan DPRICE_API_KEY dan isi watchlist model terverifikasi untuk mengaktifkan filter.";
    $("#recommendPriceStatus").textContent = priceEnabled
      ? "Batas anggaran menyaring rekomendasi yang memiliki observasi harga IDR."
      : "Filter anggaran belum aktif karena belum ada observasi harga IDR.";
  }
  function resetFilters() {
    ["exploreQuery","filterChipset"].forEach(id=>$("#"+id).value="");
    ["filterBrand","filterYear","filterRam"].forEach(id=>$("#"+id).value="");
    ["filterPriceMin","filterPriceMax"].forEach(id=>$("#"+id).value="");
    explorePage=1;renderExplore();
  }
  function card(phone) {
    const fav=isFavorite(phone.id);
    const summary=[typeof phone.ramGb==="number"?phone.ramGb+" GB RAM":"",typeof phone.batteryMah==="number"?phone.batteryMah.toLocaleString("id-ID")+" mAh":"",typeof phone.displaySize==="number"?String(phone.displaySize).replace(".",",")+" inci":""].filter(Boolean).join(" · ");
    const price=app.getPriceObservation(phone.id);
    const globalPrice=app.getGlobalReferencePrice(phone.id);
    const priceHtml=price
      ? '<p class="device-price">Harga Indonesia mulai '+safeText(app.formatIDR(price.minPrice))+' <small>· diamati '+safeText(String(price.observedAt||"").slice(0,10)||"-")+'</small></p>'
      : globalPrice
        ? '<p class="device-price unavailable">MSRP global '+safeText(app.formatGlobalReferencePrice(globalPrice))+' <small>· referensi, bukan harga toko Indonesia</small></p>'
        : '<p class="device-price unavailable">Harga belum tersedia</p>';
    const verificationHtml='<small class="catalog-verification '+(phone.verified?"is-verified":"is-unverified")+'">'+(phone.verified?"Sumber terverifikasi":"Belum diverifikasi oleh sumber")+'</small>';
    return '<article class="device-card"><div class="device-card-top"><span class="device-brand">'+safeText(phone.brand||"Merek tidak diketahui")+'</span><button class="favorite-toggle '+(fav?"is-favorite":"")+'" type="button" data-feature-favorite="'+safeText(phone.id)+'">'+(fav?"★":"☆")+'</button></div><h3>'+safeText(phone.name)+'</h3><p class="device-subtitle">'+safeText([phone.brand,phone.releaseYear||"",phone.variantLabel||""].filter(Boolean).join(" · "))+'</p>'+verificationHtml+'<p class="device-spec-preview">'+safeText(summary||"Spesifikasi ringkas belum tersedia")+'</p>'+priceHtml+'<div class="device-card-actions"><button class="secondary-button" type="button" data-open-detail="'+safeText(phone.id)+'">Lihat detail</button><button class="primary-button" type="button" data-feature-compare="'+safeText(phone.id)+'">Bandingkan</button></div></article>';
  }
  function renderExplore() {
    if(!app?.state?.data)return;
    const query=$("#exploreQuery").value.trim().toLowerCase(),brand=$("#filterBrand").value,year=Number($("#filterYear").value)||null,ram=Number($("#filterRam").value)||null,chip=$("#filterChipset").value.trim().toLowerCase();
    const priceMin=Number($("#filterPriceMin").value)||null,priceMax=Number($("#filterPriceMax").value)||null;
    const matches=app.state.data.phones.filter(p=>{
      if(p.provider!=="techapi")return false;
      if(query&&!(p.name+" "+p.brand).toLowerCase().includes(query))return false;
      if(brand&&String(p.brand).toLowerCase()!==brand)return false;
      if(year&&p.releaseYear!==year)return false;
      if(ram&&(typeof p.ramGb!=="number"||p.ramGb<ram))return false;
      if(chip&&!String(p.socSlug||"").toLowerCase().includes(chip))return false;
      const price=app.getPriceObservation(p.id);
      if(priceMin&&(!price||price.minPrice<priceMin))return false;
      if(priceMax&&(!price||price.minPrice>priceMax))return false;
      return true;
    }).sort((a,b)=>(b.releaseYear||0)-(a.releaseYear||0)||a.name.localeCompare(b.name,"id"));
    const visible=matches.slice(0,explorePage*PAGE_SIZE);
    $("#exploreCount").textContent=matches.length.toLocaleString("id-ID")+" model";
    $("#exploreResults").innerHTML=visible.length?visible.map(card).join(""):'<div class="empty-state grid-empty"><strong>Tidak ada model yang cocok</strong><p>Ubah atau kurangi filter pencarian.</p></div>';
    $("#loadMoreExplore").hidden=visible.length>=matches.length;
  }
  function renderLibrary() {
    const resolve=ids=>ids.map(id=>resolvePhone(id)||getPhone(id)).filter(Boolean);
    const fav=resolve(favorites()),recent=resolve(historyItems());
    $("#favoriteCount").textContent=fav.length+" perangkat";
    $("#favoriteResults").innerHTML=fav.length?fav.map(card).join(""):'<div class="empty-state grid-empty"><strong>Belum ada HP favorit</strong><p>Simpan HP dengan ikon bintang pada kartu atau detail.</p></div>';
    $("#historyResults").innerHTML=recent.length?recent.map(card).join(""):'<div class="empty-state grid-empty"><strong>Belum ada riwayat</strong><p>Perangkat yang dibuka akan muncul di sini.</p></div>';
  }
  async function fetchDetail(slug) {
    const key="komparasihp:detail:"+slug;
    try{const cached=sessionStorage.getItem(key);if(cached)return JSON.parse(cached);}catch{}
    const response=await fetch("https://gettechapi.github.io/TechAPI/v1/smartphones/"+encodeURIComponent(slug)+"/index.json",{cache:"default"});
    if(!response.ok)throw new Error("Detail perangkat tidak tersedia (HTTP "+response.status+").");
    const detail=await response.json();try{sessionStorage.setItem(key,JSON.stringify(detail));}catch{}
    return detail;
  }
  function detailSource(detail) {
    const urls=(Array.isArray(detail.source_urls)?detail.source_urls:[]).map(url=>{try{const u=new URL(url);return ["https:","http:"].includes(u.protocol)?u.href:"";}catch{return "";}}).filter(Boolean);
    return '<div class="detail-source"><span class="status-chip '+(detail.verified===true?"status-verified":"status-unverified")+'">'+(detail.verified===true?"Terverifikasi":"Belum diverifikasi")+'</span><span>Diperbarui: '+safeText((detail.updated_at||"").slice(0,10)||"-")+"</span>"+urls.slice(0,3).map((url,i)=>'<a href="'+safeText(url)+'" target="_blank" rel="noopener noreferrer">Sumber '+(i+1)+"</a>").join("")+"</div>";
  }
  function detailScores(detail) {
    const score=detail.score||{},items=[["Keseluruhan","overall"],["Performa","performance"],["Kamera","camera"],["Baterai","battery"],["Layar","display"]].filter(([,key])=>typeof score[key]==="number");
    return items.length?'<div class="score-grid">'+items.map(([label,key])=>'<div class="score-card"><span>'+label+'</span><strong>'+score[key].toFixed(1)+'</strong><small>/ 100 · skor kategori TechAPI</small></div>').join("")+"</div>":"";
  }
  function priceDetailMarkup(phoneId) {
    const price=app.getPriceObservation(phoneId);
    if(!price) {
      const global=app.getGlobalReferencePrice(phoneId);
      const globalNote=global
        ? '<p class="field-note">MSRP global: '+safeText(app.formatGlobalReferencePrice(global))+'. Nilai ini adalah harga rilis referensi, bukan penawaran toko atau harga checkout Indonesia.</p>'
        : '<p class="field-note">Belum ada observasi harga marketplace Indonesia atau MSRP global dari sumber.</p>';
      return '<section class="price-detail panel"><div><strong>Harga marketplace Indonesia belum tersedia</strong>'+globalNote+'</div></section>';
    }
    const offers=(price.offers||[]).slice(0,8).map(offer=>{
      let url="";
      try{const parsed=new URL(offer.outUrl||"");if(parsed.hostname==="dprice.id"&&parsed.pathname.startsWith("/out/"))url=parsed.href;}catch{}
      return '<div class="price-offer"><div><strong>'+safeText(offer.storeName||"-")+'</strong><small>'+safeText(offer.platform||"-")+'</small></div><b>'+safeText(app.formatIDR(offer.price))+'</b>'+(url?'<a href="'+safeText(url)+'" target="_blank" rel="noopener noreferrer">Lihat penawaran</a>':'')+'</div>';
    }).join("");
    const history=(Array.isArray(price.history)?price.history:[]).filter(point=>Number.isFinite(point.minPrice)&&point.minPrice>0).slice(-52);
    let chart="";
    if(history.length>=2){
      const values=history.map(point=>point.minPrice);
      const min=Math.min(...values),max=Math.max(...values),range=max-min||1;
      const coords=history.map((point,index)=>{
        const x=12+(index/(history.length-1))*376;
        const y=104-((point.minPrice-min)/range)*76;
        return {x:Number(x.toFixed(1)),y:Number(y.toFixed(1))};
      });
      const points=coords.map(point=>point.x+","+point.y).join(" ");
      const dots=coords.map(point=>'<circle cx="'+point.x+'" cy="'+point.y+'" r="3" />').join("");
      chart='<div class="price-history"><div class="price-history-heading"><strong>Riwayat snapshot KomparasiHP</strong><small>'+history.length+' titik · maksimal 52 minggu</small></div><svg viewBox="0 0 400 120" role="img" aria-label="Grafik riwayat harga terendah dari snapshot mingguan KomparasiHP"><line x1="12" y1="104" x2="388" y2="104" /><polyline points="'+points+'" />'+dots+'</svg><div class="price-history-range"><span>Terendah '+safeText(app.formatIDR(min))+'</span><span>Tertinggi '+safeText(app.formatIDR(max))+'</span></div></div>';
    }else{
      chart='<p class="field-note price-history-empty">Riwayat harga akan terbentuk setelah beberapa siklus pembaruan mingguan. Saat ini baru ada '+history.length+' titik.</p>';
    }
    const global=app.getGlobalReferencePrice(phoneId);
    const globalNote=global
      ? '<p class="field-note">Pembanding global: MSRP '+safeText(app.formatGlobalReferencePrice(global))+'. Ini bukan harga toko dan tidak termasuk pajak maupun ongkir impor.</p>'
      : "";
    return '<section class="price-detail panel"><div class="price-detail-heading"><div><p class="eyebrow">HARGA INDONESIA · DPPRICE</p><h2>Mulai '+safeText(app.formatIDR(price.minPrice))+'</h2><p class="field-note">Rentang '+safeText(app.formatIDR(price.minPrice))+' – '+safeText(app.formatIDR(price.maxPrice))+' · '+Number(price.offerCount||0)+' penawaran</p>'+globalNote+'</div><span class="price-observed">Diamati '+safeText(String(price.observedAt||"").slice(0,10)||"-")+'</span></div>'+chart+'<div class="price-offers-list">'+offers+'</div><p class="field-note">Harga listing dapat berubah dan belum termasuk ongkir/voucher. Riwayat di atas berasal dari snapshot mingguan KomparasiHP, bukan seluruh histori listing DPrice. Periksa harga akhir di marketplace. DPrice dapat memperoleh komisi dari sebagian tautan keluar.</p></section>';
  }
  function benchmarkDetailMarkup(phoneId) {
    const observations=(app.state.benchmarkData?.observations||[]).filter(item=>item.phoneId===phoneId&&Number.isFinite(item.score)&&item.suiteVersion&&item.platform&&item.sourceUrl);
    if(!observations.length)return '<section class="benchmark-detail panel"><h2>Benchmark mentah</h2><p class="field-note">Belum ada hasil benchmark mentah yang terhubung ke perangkat ini. Skor kategori TechAPI di atas bukan skor AnTuTu, Geekbench, atau 3DMark.</p></section>';
    return '<section class="benchmark-detail panel"><h2>Benchmark mentah</h2><div class="benchmark-observations">'+observations.map(item=>'<article><strong>'+safeText(item.benchmark)+' · '+safeText(item.suiteVersion)+'</strong><b>'+Number(item.score).toLocaleString("id-ID")+' '+safeText(item.unit||"")+'</b><small>'+safeText(item.platform)+' · '+safeText(String(item.observedAt||"").slice(0,10)||"-")+'</small><a href="'+safeText(item.sourceUrl)+'" target="_blank" rel="noopener noreferrer">Sumber hasil</a></article>').join("")+'</div></section>';
  }
  function fieldSourceMarkup(source) {
    if(!source)return "";
    const urls=(source.sourceUrls||[]).map(value=>{try{const url=new URL(value);return ["https:","http:"].includes(url.protocol)?url.href:"";}catch{return "";}}).filter(Boolean);
    return '<small class="detail-field-source">'+safeText(source.providerId||"Sumber")+' · '+safeText(source.verificationStatus||"unverified")+' · '+safeText(source.checkedAt||"-")+(urls.length?' · <a href="'+safeText(urls[0])+'" target="_blank" rel="noopener noreferrer">rujukan</a>':"")+'</small>';
  }
  function renderDetailActions() {
    if(!selectedDetailPhone)return;const fav=isFavorite(selectedDetailPhone.id);
    $("#detailActions").innerHTML='<button class="secondary-button" type="button" data-feature-favorite="'+safeText(selectedDetailPhone.id)+'">'+(fav?"★ Hapus favorit":"☆ Simpan favorit")+'</button><button class="primary-button" type="button" data-feature-compare="'+safeText(selectedDetailPhone.id)+'">Bandingkan HP ini</button><button id="copyDetailSpecs" class="secondary-button" type="button">Salin spesifikasi</button>';
    $("#copyDetailSpecs").addEventListener("click",copyDetail);
  }
  function renderDetail(detail,phone,slug) {
    selectedDetail=detail;selectedDetailPhone=phone;
    let image="";try{const u=new URL(detail.image_url||"");if(["http:","https:"].includes(u.protocol))image=u.href;}catch{}
    const imageHtml=image?'<div class="detail-image-wrap"><img src="'+safeText(image)+'" alt="'+safeText(detail.name)+'" loading="lazy"><small>'+safeText(detail.image_attribution||"Foto dari Wikimedia Commons")+(detail.image_license?" · "+safeText(detail.image_license):"")+"</small></div>":'<div class="detail-image-placeholder">Foto perangkat belum tersedia</div>';
    const base=phone.modelGroupKey||detail.base_model_slug||phone.baseModelSlug||phone.id,variants=(window.__phoneVariantGroups||{})[base]||[],unique=[...new Map(variants.map(v=>[v.slug,v])).values()];
    const variantHtml=unique.length>1?'<label class="variant-select">Varian RAM / storage<select id="featureVariant">'+unique.map(v=>{const info=[typeof v.ramGb==="number"?v.ramGb+" GB RAM":"",Array.isArray(v.storageOptions)&&v.storageOptions.length?v.storageOptions.map(n=>n+" GB").join("/"):""].filter(Boolean).join(" · ");return '<option value="'+safeText(v.slug)+'" '+(v.slug===slug?"selected":"")+'>'+safeText([v.name,info].filter(Boolean).join(" — "))+"</option>";}).join("")+"</select></label>":'<p class="field-note">Pilihan varian terpisah belum tersedia dari sumber untuk model ini.</p>';
    const mapped={...phone,specs:{}};app.mapRemoteSpecs(detail,mapped);
    const sections=app.state.data.categories.map(c=>'<section class="detail-spec-section"><h3>'+safeText(c.name)+'</h3><div class="detail-table-wrap"><table class="detail-spec-table"><tbody>'+c.items.map(i=>{
      const isPrice=c.id==="umum"&&i.id==="price";
      const isGlobalMsrp=c.id==="umum"&&i.id==="global_msrp";
      const price=isPrice?app.getPriceObservation(phone.id):null;
      const globalMsrp=isGlobalMsrp?app.getGlobalReferencePrice(phone.id):null;
      const display=price?"Mulai "+app.formatIDR(price.minPrice)
        :globalMsrp?app.formatGlobalReferencePrice(globalMsrp)
        :(mapped.specs?.[c.id]?.[i.id]?.display??"-");
      const source=price?{providerId:"dprice",verificationStatus:"unverified",checkedAt:price.observedAt,sourceUrls:["https://dprice.id"]}
        :globalMsrp?{providerId:"techapi",name:"TechAPI MSRP",verificationStatus:"unverified",checkedAt:globalMsrp.checkedAt,sourceUrls:[globalMsrp.sourceUrl]}
        :mapped.fieldSources?.[c.id+"."+i.id];
      return '<tr><th>'+safeText(i.label)+'</th><td>'+safeText(display)+fieldSourceMarkup(source)+'</td></tr>';
    }).join("")+"</tbody></table></div></section>").join("");
    if (typeof detail.msrp_usd === "number") phone.msrpUsd = detail.msrp_usd;
    const globalReference=app.getGlobalReferencePrice(phone.id);
    const usd=globalReference
      ? "MSRP global: "+app.formatGlobalReferencePrice(globalReference)+" · referensi, bukan harga pasar Indonesia"
      : "MSRP global belum tersedia dari sumber";
    $("#detailContent").innerHTML='<div class="detail-hero panel">'+imageHtml+'<div class="detail-hero-copy"><p class="eyebrow">'+safeText(detail.brand?.name||phone.brand)+'</p><h1>'+safeText(detail.name||phone.name)+'</h1><p class="detail-summary">'+safeText([detail.os,detail.os_version].filter(Boolean).join(" ")||"Spesifikasi perangkat")+'</p><p class="detail-price-note">'+safeText(usd)+'</p>'+detailSource(detail)+variantHtml+'<div id="detailActions" class="detail-actions"></div></div></div>'+priceDetailMarkup(phone.id)+detailScores(detail)+benchmarkDetailMarkup(phone.id)+'<div class="detail-spec-grid">'+sections+'</div><p class="field-note detail-disclaimer">Tanda “-” berarti sumber tidak menyediakan informasi tersebut. Harga Indonesia dan status distribusi resmi tidak disimpulkan dari data global.</p>';
    renderDetailActions();const select=$("#featureVariant");if(select)select.addEventListener("change",e=>openDetail(e.target.value,true));
  }
  function renderLocalDetail(phone) {
    selectedDetail=null;selectedDetailPhone=phone;
    const sections=app.state.data.categories.map(c=>'<section class="detail-spec-section"><h3>'+safeText(c.name)+'</h3><div class="detail-table-wrap"><table class="detail-spec-table"><tbody>'+c.items.map(i=>'<tr><th>'+safeText(i.label)+'</th><td>'+safeText(phone.specs?.[c.id]?.[i.id]?.display??"-")+"</td></tr>").join("")+"</tbody></table></div></section>").join("");
    $("#detailContent").innerHTML='<div class="detail-hero panel"><div class="detail-image-placeholder">Foto perangkat belum tersedia</div><div class="detail-hero-copy"><p class="eyebrow">'+safeText(phone.brand)+'</p><h1>'+safeText(phone.name)+'</h1><p class="field-note">Data contoh lokal — belum diverifikasi.</p><div id="detailActions" class="detail-actions"></div></div></div><div class="detail-spec-grid">'+sections+"</div>";
    renderDetailActions();
  }
  async function openDetail(slug,updateUrl=true) {
    const phone=resolvePhone(slug)||getPhone(slug);
    if(!phone){$("#detailContent").innerHTML='<div class="empty-state"><strong>Perangkat tidak ditemukan</strong></div>';return;}
    activeView="detail";renderRoute();$("#detailContent").innerHTML='<div class="empty-state"><strong>Memuat '+safeText(phone.name)+'…</strong><p>Mengambil spesifikasi dan sumber.</p></div>';
    selectedDetailPhone=phone;writeList(HISTORY_KEY,[slug,...historyItems().filter(x=>x!==slug)].slice(0,25));renderLibrary();
    if(updateUrl){const u=new URL(location.href);u.searchParams.set("view","detail");u.searchParams.set("detail",slug);history.pushState({},"",u);}
    try{if(phone.provider==="techapi")renderDetail(await fetchDetail(slug),phone,slug);else renderLocalDetail(phone);}
    catch(error){console.error(error);$("#detailContent").innerHTML='<div class="empty-state"><strong>Detail tidak dapat dimuat</strong><p>'+safeText(error.message)+'</p><button class="secondary-button" type="button" data-open-detail="'+safeText(slug)+'">Coba lagi</button></div>';}
  }
  function addToCompare(id) {
    const phone=resolvePhone(id)||getPhone(id);
    if(!phone){toast("Model tidak ditemukan.");return;}
    if(app.state.selected.length>=3&&!app.state.selected.includes(id)){toast("Maksimal tiga HP untuk dibandingkan.");return;}
    app.addPhone(id);navigate("compare");
  }
  async function copyText(text,message) {
    try{await navigator.clipboard.writeText(text);toast(message);}
    catch{const el=document.createElement("textarea");el.value=text;el.style.position="fixed";el.style.opacity="0";document.body.append(el);el.select();const ok=document.execCommand("copy");el.remove();toast(ok?message:"Browser tidak mengizinkan penyalinan otomatis.");}
  }
  function copyComparison() {
    const table=$("#compareRoot table");if(!table){toast("Pilih HP terlebih dahulu.");return;}
    const lines=$$("tr",table).map(row=>$$("th,td",row).map(cell=>cell.innerText.replace(/\s+/g," ").trim()).join("\t"));
    copyText(lines.join("\n"),"Tabel perbandingan disalin.");
  }
  function copyDetail() {
    if(!selectedDetailPhone)return;const lines=[selectedDetailPhone.name,"Merek: "+selectedDetailPhone.brand,"Harga Indonesia: -"];
    if(selectedDetail){
      const mapped={...selectedDetailPhone,specs:{}};
      app.mapRemoteSpecs(selectedDetail,mapped);
      app.state.data.categories.forEach(c=>{
        lines.push("","["+c.name+"]");
        c.items.forEach(i=>{
          const price=(c.id==="umum"&&i.id==="price")?app.getPriceObservation(selectedDetailPhone.id):null;
          const value=price?"Mulai "+app.formatIDR(price.minPrice):(mapped.specs?.[c.id]?.[i.id]?.display||"-");
          lines.push(i.label+": "+value);
        });
      });
      const rawBenchmarks=(app.state.benchmarkData?.observations||[]).filter(item=>item.phoneId===selectedDetailPhone.id);
      if(rawBenchmarks.length){
        lines.push("","[Benchmark mentah]");
        rawBenchmarks.forEach(item=>lines.push(item.benchmark+" "+item.suiteVersion+": "+item.score+" "+item.unit+" · "+item.platform+" · "+item.observedAt));
      }
      lines.push("","Sumber: "+((selectedDetail.source_urls||[]).join(", ")||"-"));
    }
    else app.state.data.categories.forEach(c=>{lines.push("","["+c.name+"]");c.items.forEach(i=>lines.push(i.label+": "+(selectedDetailPhone.specs?.[c.id]?.[i.id]?.display||"-")));});
    copyText(lines.join("\n"),"Spesifikasi HP disalin.");
  }
  function recommendationPool() {
    const phones=app.state.data.phones.filter(p=>p.provider==="techapi");
    const recent=[...phones].sort((a,b)=>(b.releaseYear||0)-(a.releaseYear||0)).slice(0,18);
    const battery=[...phones].filter(p=>typeof p.batteryMah==="number").sort((a,b)=>b.batteryMah-a.batteryMah).slice(0,12);
    const ram=[...phones].filter(p=>typeof p.ramGb==="number").sort((a,b)=>b.ramGb-a.ramGb).slice(0,12);
    return [...new Map([...recent,...battery,...ram].map(p=>[p.id,p])).values()].slice(0,28);
  }
  async function loadRecommendationScores() {
    if(recommendationLoaded||recommendationLoading)return;recommendationLoading=true;
    $("#recommendationStatus").textContent="Memuat skor dari sebagian kandidat terbaru dan perangkat dengan RAM/baterai tinggi…";
    const candidates=recommendationPool();let cursor=0;
    const worker=async()=>{while(cursor<candidates.length){const phone=candidates[cursor++];if(phone.score)continue;try{const d=await fetchDetail(phone.id);phone.score=d.score||null;phone.remoteDetail||=d;phone.detailLoaded=true;}catch(e){console.warn("Skor tidak tersedia:",phone.id,e);}}};
    await Promise.all(Array.from({length:4},worker));recommendationLoaded=true;recommendationLoading=false;renderRecommendations();
  }
  function renderRecommendations() {
    if(!recommendationLoaded){$("#recommendationStatus").textContent=recommendationLoading?"Memuat skor rekomendasi…":"Menyiapkan kandidat rekomendasi…";loadRecommendationScores();return;}
    const labels={overall:["overall","Skor keseluruhan"],performance:["performance","Skor performa"],camera:["camera","Skor kamera"],battery:["battery","Skor baterai"],display:["display","Skor layar"]};
    const pair=labels[$("#recommendCategory").value]||labels.overall;
    const budget=Number($("#recommendBudget").value)||null;
    const ranked=recommendationPool().map(phone=>({phone,score:typeof phone.score?.[pair[0]]==="number"?phone.score[pair[0]]:null,price:app.getPriceObservation(phone.id)}))
      .filter(x=>x.score!==null&&(!budget||(x.price&&x.price.minPrice<=budget)))
      .sort((a,b)=>b.score-a.score).slice(0,12);
    if(!ranked.length){
      $("#recommendationStatus").textContent=budget
        ? "Tidak ada kandidat yang sekaligus memiliki "+pair[1].toLowerCase()+" dan observasi harga IDR di bawah "+app.formatIDR(budget)+". Harga tanpa sumber tidak dimasukkan."
        : "Belum ada "+pair[1].toLowerCase()+" yang tersedia pada kandidat terbatas ini. Skor kosong tidak diestimasi.";
      $("#recommendationResults").innerHTML="";
      return;
    }
    $("#recommendationStatus").textContent="Menampilkan "+ranked.length+" kandidat dengan "+pair[1].toLowerCase()+" terpublikasi. Ini bukan peringkat seluruh katalog.";
    $("#recommendationResults").innerHTML=ranked.map(({phone,score,price})=>'<article class="device-card recommendation-card"><div class="device-card-top"><span class="device-brand">'+safeText(phone.brand)+'</span><span class="score-badge">'+score.toFixed(1)+' / 100</span></div><h3>'+safeText(phone.name)+'</h3><p class="device-subtitle">'+(phone.releaseYear||"-")+" · "+safeText(phone.variantLabel||"Varian tidak dicantumkan")+'</p><p class="device-spec-preview">'+pair[1]+' dari TechAPI</p>'+(price?'<p class="device-price">Mulai '+safeText(app.formatIDR(price.minPrice))+'</p>':'')+'<div class="device-card-actions"><button class="secondary-button" type="button" data-open-detail="'+safeText(phone.id)+'">Lihat detail</button><button class="primary-button" type="button" data-feature-compare="'+safeText(phone.id)+'">Bandingkan</button></div></article>').join("");
  }
  function handleActions(event) {
    const fav=event.target.closest("[data-feature-favorite]");
    if(fav){toggleFavorite(fav.dataset.featureFavorite);if(selectedDetailPhone?.id===fav.dataset.featureFavorite)renderDetailActions();return;}
    const detail=event.target.closest("[data-open-detail]");
    if(detail){openDetail(detail.dataset.openDetail,true);return;}
    const compare=event.target.closest("[data-feature-compare]");
    if(compare)addToCompare(compare.dataset.featureCompare);
  }
  function refreshExtendedFeatures() {
    if(!window.__komparasiFeaturesReady) {
      initExtendedFeatures();
      return;
    }
    populateFilters();
    syncRoute();
    renderExplore();
    renderLibrary();
  }
  function initExtendedFeatures() {
    if(window.__komparasiFeaturesReady||!window.__komparasiApp)return;
    app=window.__komparasiApp;
    window.__komparasiFeaturesReady=true;
    buildFeatureViews();
    syncRoute();
    renderExplore();
    renderLibrary();
  }
  window.initExtendedFeatures=initExtendedFeatures;
  window.refreshExtendedFeatures=refreshExtendedFeatures;
})();
