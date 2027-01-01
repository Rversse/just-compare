/* KomparasiHP — renderer generik berbasis skema phones.json.
   Untuk migrasi API, ganti loadPhoneData() agar mengambil endpoint backend.
   Jangan pernah menaruh API key/vendor secret di file JavaScript browser. */
const DATA_URL = "./phones.json";
const state = { data: null, selected: [], query: "", differencesOnly: false };

const $ = (selector) => document.querySelector(selector);
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
  "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
}[char]));

async function loadPhoneData() {
  const response = await fetch(DATA_URL, { cache: "no-store" });
  if (!response.ok) throw new Error(`Gagal memuat ${DATA_URL}: HTTP ${response.status}`);
  const data = await response.json();
  if (!Array.isArray(data.phones) || !Array.isArray(data.categories)) {
    throw new Error("Format phones.json tidak valid.");
  }
  return data;
}

function getValue(phone, categoryId, itemId) {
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
  const known = values.map(displayValue).filter(value => value !== "-");
  return new Set(known).size > 1;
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
  const query = state.query.trim().toLocaleLowerCase("id");
  const matches = state.data.phones.filter(phone =>
    `${phone.name} ${phone.brand}`.toLocaleLowerCase("id").includes(query)
  );
  $("#phoneOptions").innerHTML = matches.length ? matches.map(phone => {
    const checked = state.selected.includes(phone.id);
    const disabled = !checked && state.selected.length >= 3;
    return `<button class="phone-option" type="button" data-add="${escapeHtml(phone.id)}" aria-pressed="${checked}" ${disabled ? "disabled" : ""}>
      <span class="option-check">${checked ? "✓" : ""}</span><span>${escapeHtml(phone.name)}</span>
      <span class="option-brand">${escapeHtml(phone.brand)}</span>
    </button>`;
  }).join("") : `<p class="source-note">Tidak ada perangkat yang cocok dengan pencarian.</p>`;
  $("#selectionCount").textContent = `${state.selected.length} / 3 HP dipilih`;
}
function renderSelectedChips() {
  $("#selectedPhones").innerHTML = selectedPhones().map(phone =>
    `<span class="selected-chip">${escapeHtml(phone.name)}<button type="button" data-remove="${escapeHtml(phone.id)}" aria-label="Hapus ${escapeHtml(phone.name)}">×</button></span>`
  ).join("");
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
  const columns = phones.map(phone => `<th scope="col"><div class="phone-head"><span>${escapeHtml(phone.name)}<small class="source-note ${phone.source?.status === "unverified" ? "unverified" : ""}">${phone.source?.status === "unverified" ? "Data belum diverifikasi" : "Sumber dicatat"}</small></span><button type="button" data-remove="${escapeHtml(phone.id)}" aria-label="Hapus ${escapeHtml(phone.name)}">×</button></div></th>`).join("");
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
  $("#phoneSearch").addEventListener("input", event => {
    state.query = event.target.value;
    renderOptions();
  });
  $("#clearSearch").addEventListener("click", () => {
    $("#phoneSearch").value = "";
    state.query = "";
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
    restoreFromUrl();
    render();
  } catch (error) {
    console.error(error);
    $("#compareRoot").innerHTML = `<div class="empty-state"><strong>Data tidak dapat dimuat</strong><p>${escapeHtml(error.message)} Pastikan dijalankan melalui server lokal, bukan file://.</p></div>`;
  }
}
document.addEventListener("DOMContentLoaded", init);
