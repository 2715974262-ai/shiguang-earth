// Catalog tuple: English name, longitude, latitude, population, Chinese name, ID, region, subdivision, aliases.
const cityById = new Map(mapCities.map(city => [city[5], city]));
const citySearchNames = new Map();
const citiesByRegion = new Map();
const regionByName = new Map();
const mapLanguages = ['zh', 'en'];
const regionLabels = Object.fromEntries(mapLanguages.map(lang => [
  lang, new Intl.DisplayNames([lang === 'zh' ? 'zh-Hans' : 'en'], { type: 'region' })
]));

function placeKey(value) {
  return String(value ?? '').normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

function cityKey(value) {
  return placeKey(value).replace(/(\p{Script=Han})市$/u, '$1');
}

function regionLabel(code, language = 'zh') {
  return /^[A-Z]{2}$/.test(code) ? regionLabels[language].of(code) : cityRegions[code]?.[0] || code;
}

for (const [code, aliases] of Object.entries(cityRegions)) {
  const keys = [code, ...aliases, regionLabel(code, 'zh'), regionLabel(code, 'en')];
  for (const name of keys.filter(Boolean)) regionByName.set(placeKey(name), code);
}
for (const [code, aliases] of Object.entries({
  CN: ['中國', '中华人民共和国'], JP: ['日本国', '日本國'], GB: ['英国', '英國', 'UK', 'Great Britain'],
  US: ['美國', 'United States of America', 'USA'], KR: ['韩国', '韓國', 'South Korea'],
  RU: ['俄羅斯'], VN: ['越南'], CA: ['加拿大'], FR: ['法國'], DE: ['德國']
})) {
  for (const name of aliases) regionByName.set(placeKey(name), code);
}

for (const city of mapCities) {
  citySearchNames.set(city[5], new Set([city[0], city[4], ...city[8]].filter(Boolean).map(cityKey)));
  if (!citiesByRegion.has(city[6])) citiesByRegion.set(city[6], []);
  citiesByRegion.get(city[6]).push(city);
}

function searchMapCities(country, cityName) {
  const region = regionByName.get(placeKey(country));
  const needle = cityKey(cityName);
  const exact = [];
  const suggestions = [];
  if (!region || !needle) return { exact, suggestions };
  for (const city of citiesByRegion.get(region) || []) {
    const names = citySearchNames.get(city[5]);
    if (names.has(needle)) exact.push(city);
    else if (suggestions.length < 6 && [...names].some(name => name.startsWith(needle))) suggestions.push(city);
  }
  return { exact, suggestions };
}

function findRecordedMapCity(record) {
  const saved = cityById.get(record.mapCityId);
  if (saved) return saved;
  const titleParts = String(record.name ?? '').split(/[,，]/u).map(part => part.trim());
  const cityName = record.city || titleParts[0];
  const region = record.country || titleParts[1];
  const { exact } = searchMapCities(region, cityName);
  const lng = Number(record.lng);
  const lat = Number(record.lat);
  let bestDistance = 0.2;
  let match;
  for (const city of exact) {
    const deltaLng = ((city[1] - lng + 540) % 360) - 180;
    const distance = Math.hypot(deltaLng * Math.cos(lat * Math.PI / 180), city[2] - lat);
    if (distance < bestDistance) {
      bestDistance = distance;
      match = city;
    }
  }
  return match;
}

