/* KomparasiHP — renderer generik berbasis skema phones.json.
   Untuk migrasi API, ganti loadPhoneData() agar mengambil endpoint backend.
   Jangan pernah menaruh API key/vendor secret di file JavaScript browser. */
const DATA_URL = "./phones.json";
const TECH_API_BASE = "https://gettechapi.github.io/TechAPI/v1";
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
  detailPending: new Set(), catalogError: ""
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

function prettifyBrand(slug) {
  const names = { apple:"Apple", samsung:"Samsung", xiaomi:"Xiaomi", poco:"POCO",
    redmi:"Redmi", oppo:"OPPO", vivo:"vivo", realme:"realme", oneplus:"OnePlus",
    google:"Google", motorola:"Motorola", nothing:"Nothing", tecno:"TECNO",
    infinix:"Infinix", huawei:"Huawei", honor:"HONOR", asus:"ASUS", sony:"Sony" };
  const key = String(slug || "").toLowerCase();
  return names[key] || key.split(/[-_]/).map(part => part.charAt(0).toUpperCase()+part.slice(1)).join(" ");
}

async function loadRemoteCatalog() {
  const response = await fetch(`${TECH_API_BASE}/smartphones/search.json`, { cache: "default" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const index = await response.json();
  if (!Array.isArray(index.fields) || !Array.isArray(index.rows)) {
    throw new Error("Format indeks TechAPI tidak dikenali.");
  }
  const positions = new Map(index.fields.map((field, position) => [field, position]));
  const field = (row, key) => positions.has(key) ? (row[positions.get(key)] ?? null) : null;

  // Simpan grup varian dari indeks ringkas; detail setiap varian tetap dimuat on demand.
  const variantGroups = {};
  for (const row of index.rows) {
    const slug = field(row, "slug");
    const brandSlug = String(field(row, "brand") || "").toLowerCase();
    const releaseYear = Number(field(row, "year"));
    if (!slug || !FAMILIAR_BRANDS.has(brandSlug) ||
        !Number.isInteger(releaseYear) || releaseYear < MIN_CATALOG_YEAR) continue;
    const baseSlug = String(field(row, "base_model_slug") || slug);
    const group = variantGroups[baseSlug] ||= [];
    group.push({
      slug: String(slug), name: String(field(row, "name") || slug),
      ramGb: field(row, "ram_gb"),
      storageOptions: Array.isArray(field(row, "storage_options_gb")) ? field(row, "storage_options_gb") : [],
      releaseYear, variant: field(row, "variant") || null
    });
  }
  for (const variants of Object.values(variantGroups)) {
    variants.sort((a,b) => (a.slug === b.slug ? -1 : 0) || (a.ramGb || 0) - (b.ramGb || 0));
  }
  window.__phoneVariantGroups = variantGroups;

  const seenModels = new Set();
  const remote = index.rows.map(row => {
    const slug = field(row, "slug");
    const name = field(row, "name");
    const brandSlug = String(field(row, "brand") || "").toLowerCase();
    const releaseYear = Number(field(row, "year"));
    const baseModelSlug = field(row, "base_model_slug");
    if (!slug || !name || !FAMILIAR_BRANDS.has(brandSlug)) return null;
    if (!Number.isInteger(releaseYear) || releaseYear < MIN_CATALOG_YEAR) return null;
    if (baseModelSlug && String(baseModelSlug) !== String(slug)) return null;
    if (/^[A-Z0-9_-]{2,10}$/.test(String(name).trim())) return null;

    const modelKey = `${brandSlug}:${baseModelSlug || slug}`;
    if (seenModels.has(modelKey)) return null;
    seenModels.add(modelKey);

    const brand = prettifyBrand(brandSlug);
    const ram = field(row, "ram_gb");
    const storage = field(row, "storage_options_gb");
    const variantLabel = [ram ? `${ram} GB RAM` : "",
      Array.isArray(storage) && storage.length ? storage.map(size => `${size} GB`).join("/") : ""
    ].filter(Boolean).join(" · ");
    return {
      id: String(slug), slug: String(slug), name: String(name), brand, brandSlug,
      releaseYear, ramGb: typeof ram === "number" ? ram : null,
      storageOptions: Array.isArray(storage) ? storage : [],
      socSlug: field(row, "soc") || "",
      batteryMah: typeof field(row, "battery_mah") === "number" ? field(row, "battery_mah") : null,
      displaySize: typeof field(row, "display.size_inch") === "number" ? field(row, "display.size_inch") : null,
      msrpUsd: typeof field(row, "msrp_usd") === "number" ? field(row, "msrp_usd") : null,
      priceIdr: null,
      releaseYear, provider: "techapi", variantLabel, specs: {},
      source: { name:"TechAPI", urls:[], checkedAt:"-", status:"unverified" }
    };
  }).filter(Boolean);

  const existing = new Set(dataIds());
  state.data.phones.push(...remote.filter(phone => !existing.has(phone.id)));
  $("#catalogStatus").textContent = `Katalog siap: ${remote.length.toLocaleString("id-ID")} model dari merek populer (rilis ${MIN_CATALOG_YEAR} ke atas). Ketik minimal 2 karakter untuk mencari.`;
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
  const set = (category, id, display, numeric) => {
    specs[category] ||= {};
    specs[category][id] = remoteValue(display, numeric);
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

function getValue(phone, categoryId, itemId) {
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
      const cells = values.map((value, index) =>
        `<td class="${best.includes(index) ? "best-cell" : ""}">${escapeHtml(displayValue(value))}</td>`
      ).join("");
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
    $("#catalogStatus").textContent = "Data contoh lokal siap. Memuat katalog smartphone eksternal…";
    // Render data lokal tanpa menyentuh query URL, karena URL mungkin berisi slug
    // dari katalog jarak jauh yang belum selesai dimuat.
    renderOptions();
    renderSelectedChips();
    renderTable();

    try {
      await loadRemoteCatalog();
      $("#phoneSearch").placeholder = "Cari semua merek atau model HP…";
    } catch (error) {
      console.error("Katalog TechAPI tidak dapat dimuat:", error);
      state.catalogError = error.message;
      $("#catalogStatus").textContent = "Katalog eksternal tidak tersedia. Tiga contoh lokal tetap dapat digunakan.";
    }

    restoreFromUrl();
    render();
    window.__komparasiApp = { state, render, addPhone, removePhone, selectedPhones, mapRemoteSpecs };
    if (typeof window.initExtendedFeatures === "function") window.initExtendedFeatures();
  } catch (error) {
    console.error(error);
    $("#catalogStatus").textContent = "Data lokal tidak dapat dimuat.";
    $("#compareRoot").innerHTML = `<div class="empty-state"><strong>Data tidak dapat dimuat</strong><p>${escapeHtml(error.message)} Pastikan dijalankan melalui server lokal, bukan file://.</p></div>`;
  }
}
document.addEventListener("DOMContentLoaded", init);
