import assert from "node:assert/strict";
import { normalizeSearchIndex } from "./providers/techapi.mjs";
import { normalizePriceObservation, resolveField } from "./lib/normalizer.mjs";

const index = {
  fields: ["slug","name","brand","year","base_model_slug","ram_gb","storage_options_gb","soc","battery_mah","display.size_inch","msrp_usd"],
  rows: [
    ["samsung-galaxy-s25","Samsung Galaxy S25","samsung",2025,"samsung-galaxy-s25",12,[256,512],"snapdragon-8-elite",4000,6.2,799],
    ["samsung-galaxy-s25-8gb","Samsung Galaxy S25","samsung",2025,"samsung-galaxy-s25",8,[128],"snapdragon-8-elite",4000,6.2,699],
    ["old-samsung","Samsung Older","samsung",2017,"old-samsung",4,[64],"old-soc",3000,5.5,199],
    ["unknown-brand","Unfamiliar Phone","unknownbrand",2025,"unknown-brand",8,[128],"chip",5000,6.5,299],
    ["raw-code","ABC123","samsung",2025,"raw-code",8,[128],"chip",5000,6.5,299]
  ]
};
const normalized = normalizeSearchIndex(index);
assert.equal(normalized.rows.length, 2, "brand/year/model-name filter should preserve eligible model variants");
assert.equal(normalized.fields[0], "slug");
assert.equal(normalized.rows[0].length, normalized.fields.length);
assert.equal(normalized.rows[1].length, normalized.fields.length);

const resolved = resolveField([
  { value: "AMOLED", source: { providerId:"techapi", checkedAt:"2026-10-01", verificationStatus:"unverified", priority:80 } },
  { value: "LTPO AMOLED", source: { providerId:"manufacturer", checkedAt:"2026-09-01", verificationStatus:"verified", priority:100 } }
]);
assert.equal(resolved.value, "LTPO AMOLED", "verified source should take precedence");
assert.equal(resolved.hasConflict, true, "conflicting candidates must remain visible");
assert.equal(resolved.alternatives.length, 1);

const price = normalizePriceObservation({
  phoneId: "samsung-galaxy-s25",
  currency: "IDR",
  minPrice: 12000000,
  maxPrice: 13999000,
  offerCount: 3,
  observedAt: "2027-01-01T00:00:00.000Z",
  provider: "dprice",
  verificationStatus: "unverified"
});
assert.equal(price.currency, "IDR");
assert.equal(price.minPrice, 12000000);
assert.throws(() => normalizePriceObservation({
  phoneId:"sample",currency:"USD",minPrice:100,observedAt:"2027-01-01",provider:"test"
}), /IDR/);

console.log("Data engine tests passed: TechAPI filter, source precedence, conflict retention, and IDR validation.");
