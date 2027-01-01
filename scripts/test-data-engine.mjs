import assert from "node:assert/strict";
import { normalizeSearchIndex } from "./providers/techapi.mjs";
import { normalizePriceObservation, resolveField } from "./lib/normalizer.mjs";
import { appendPriceHistory, offerMatchesVariant } from "./providers/dprice.mjs";
import { buildAutomaticPriceWatchlist, normalizePriceSearchName } from "./providers/price-watchlist.mjs";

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

const automaticWatchlist = buildAutomaticPriceWatchlist({
  fields: ["slug","name","brand","year","base_model_slug","ram_gb","storage_options_gb","verified"],
  rows: [
    ["samsung-galaxy-s25","Samsung Galaxy S25","samsung",2025,"samsung-galaxy-s25",12,[256,512],true],
    ["samsung-galaxy-s25-regional","Samsung Galaxy S25 5G SM-S931B 256GB","samsung",2025,"samsung-galaxy-s25-regional",12,[256],true],
    ["samsung-galaxy-s25-8gb","Samsung Galaxy S25","samsung",2025,"samsung-galaxy-s25",8,[128],true],
    ["apple-iphone-17","iPhone 17","apple",2025,"apple-iphone-17",8,[256,512],true],
    ["oppo-reno-14","OPPO Reno 14 5G CPH2737 256GB","oppo",2025,"oppo-reno-14",12,[256,512],true],
    ["unverified-phone","Unverified Phone","samsung",2026,"unverified-phone",8,[128],false],
    ["old-model","Old model","samsung",2017,"old-model",4,[64],true],
    ["no-variant","No variant metadata","google",2025,"no-variant",null,[],true]
  ]
});
console.log("WATCHLIST_DEBUG", JSON.stringify(automaticWatchlist.map(item => ({ phoneId:item.phoneId, brand:item.brand, model:item.model }))));
assert.equal(automaticWatchlist.length, 3, "watchlist should contain unique verified base models across brands");
assert.deepEqual(automaticWatchlist.map(item => item.phoneId), ["samsung-galaxy-s25","apple-iphone-17","oppo-reno-14"], "watchlist should round-robin across brands");
assert.equal(automaticWatchlist[0].variant.ramGb,12, "must use the canonical base model RAM, not a duplicate regional variant");
assert.equal(automaticWatchlist[0].variant.storageGb,256, "must choose a concrete storage option");
assert.equal(automaticWatchlist[0].model, "Galaxy S25", "regional model codes and 5G variant suffixes must not duplicate the base model");


assert.equal(normalizePriceSearchName(
  "Huawei Enjoy 90 Dual SIM TD-LTE CN 128GB JUY-AL80 / Changxiang 90 (Huawei Judy B)",
  "Huawei"
), "Enjoy 90", "regional codes, aliases, and capacities must not pollute product search");
assert.equal(normalizePriceSearchName("ASUS ROG Phone 10 Pro Edition", "ASUS"), "ROG Phone 10 Pro Edition");
assert.equal(normalizePriceSearchName("Samsung Galaxy A57 5G 128GB", "Samsung"), "Galaxy A57 5G");
assert.equal(normalizePriceSearchName("Redmi Note 13 (5G)", "Redmi"), "Note 13 (5G)");
assert.equal(
  normalizePriceSearchName("iPhone 17 5G A3520 Dual SIM TD-LTE Global 256GB (Apple iPhone 18,3)", "Apple"),
  "iPhone 17 5G",
  "Apple internal identifiers, regional labels, and capacity must be removed"
);
assert.equal(
  normalizePriceSearchName("OPPO Reno 14 5G CPH2737 256GB", "OPPO"),
  "Reno 14 5G",
  "manufacturer SKU must be removed while retaining 5G"
);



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
const usdReference = normalizePriceObservation({
  phoneId: "samsung-galaxy-s25",
  currency: "USD",
  minPrice: 799,
  maxPrice: 799,
  observedAt: "2027-01-01T00:00:00.000Z",
  provider: "techapi",
  priceType: "msrp"
});
assert.equal(usdReference.currency, "USD");
assert.equal(usdReference.priceType, "msrp");
assert.throws(() => normalizePriceObservation({
  phoneId:"sample",currency:"US",minPrice:100,observedAt:"2027-01-01",provider:"test"
}), /ISO 4217/);
assert.throws(() => normalizePriceObservation({
  phoneId:"sample",currency:"USD",minPrice:100,maxPrice:90,observedAt:"2027-01-01",provider:"test"
}), /maxPrice/);


let historyRecord = { history: [] };
for (let day = 1; day <= 53; day++) {
  const observedAt = new Date(Date.UTC(2026, 0, day)).toISOString();
  historyRecord.history = appendPriceHistory(
    historyRecord,
    { observedAt, minPrice: 1000000 + day, maxPrice: 1100000 + day, offerCount: 2 }
  );
}
assert.equal(historyRecord.history.length, 52, "price history must be bounded to 52 daily points");
const sameDay = appendPriceHistory(
  { history: [{ date:"2026-12-31", observedAt:"2026-12-31T00:00:00.000Z", minPrice:12000000, maxPrice:13000000, offerCount:2 }] },
  { observedAt:"2026-12-31T09:00:00.000Z", minPrice:11900000, maxPrice:12900000, offerCount:3 }
);
assert.equal(sameDay.length, 1, "same-day manual refresh replaces, not duplicates, the point");
assert.equal(sameDay[0].minPrice, 11900000);

assert.equal(
  offerMatchesVariant(
    { listing_condition:"new", ram_gb:12, storage_gb:256 },
    { name:"Samsung Galaxy S25" },
    { ramGb:12, storageGb:256 }
  ),
  true,
  "exact structured RAM/storage variant should be accepted"
);
assert.equal(
  offerMatchesVariant(
    { listing_condition:"new", ram_gb:8, storage_gb:256 },
    { name:"Samsung Galaxy S25" },
    { ramGb:12, storageGb:256 }
  ),
  false,
  "wrong RAM variant must be rejected"
);
assert.equal(
  offerMatchesVariant(
    { ram_gb:8, storage_gb:256, variant_label:"12GB / 256GB" },
    { name:"Samsung Galaxy S25 12GB 256GB" },
    { ramGb:12, storageGb:256 }
  ),
  false,
  "conflicting structured variant metadata overrides a matching product title"
);
assert.equal(
  offerMatchesVariant(
    { listing_condition:"new", ram_gb:"12 GB", storage_gb:"256 GB" },
    { name:"Samsung Galaxy S25" },
    { ramGb:12, storageGb:256 }
  ),
  true,
  "string-valued structured memory attributes should be parsed correctly"
);
assert.equal(
  offerMatchesVariant(
    { listing_condition:"new", is_multi_variant:true },
    { name:"Samsung Galaxy S25 12GB 256GB" },
    { ramGb:12, storageGb:256 }
  ),
  false,
  "multi-variant listings without explicit option-level data must be rejected"
);
assert.equal(
  offerMatchesVariant(
    { variant_label:"12GB / 256GB" },
    { name:"Samsung Galaxy S25" },
    { ramGb:12, storageGb:256 }
  ),
  true,
  "explicit matching variant label can be accepted"
);

console.log("Data engine tests passed: TechAPI filters, source precedence, multi-currency price normalization, automatic variant watchlists, bounded price history, and exact RAM/storage offer matching.");
