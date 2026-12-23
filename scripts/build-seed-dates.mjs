// Computes the two spring dates each Seeds city needs (ADR-0090) from daily minimum
// temperatures published by Environment and Climate Change Canada, and writes
// src/lib/seedCityDates.json. The app reads that file and never calls the weather API.
//
// Run by hand when a city is added or the years change: node scripts/build-seed-dates.mjs
//
// Data Source: Environment and Climate Change Canada
// https://eccc-msc.github.io/open-data/en/licence/
import { writeFile } from "node:fs/promises";

const FIRST_YEAR = 1997;
const LAST_YEAR = 2026;
const FROST_YEAR_MIN_DAYS = 110; // of the 122 days from March 1 to June 30
const FROST_PERCENTILE = 0.9;
const WARM_NIGHT_C = 10;
const DAY = 86_400_000;

// Stations of one city, in increasing priority: where two report a day, the later one wins.
const cities = [
  { id: "montreal", name: "Montréal", stations: ["7025250", "7025251"] },
  { id: "quebec-city", name: "Québec City", stations: ["7016294", "701S001"] },
  { id: "ottawa", name: "Ottawa", stations: ["6106000", "6106001"] },
  { id: "waterloo", name: "Waterloo", stations: ["6144239", "6149389", "6149387", "6149388"] },
  { id: "toronto", name: "Toronto", stations: ["6158733", "6158731"] },
  { id: "winnipeg", name: "Winnipeg", stations: ["5023222", "5023227"] },
  { id: "vancouver", name: "Vancouver", stations: ["1108447", "1108395"] },
];

async function dailyMinimums(station, from, to) {
  const query = new URLSearchParams({
    f: "json", CLIMATE_IDENTIFIER: station, datetime: `${from}-01-01/${to}-12-31`,
    properties: "LOCAL_DATE,MIN_TEMPERATURE", skipGeometry: "true", limit: "4000", sortby: "LOCAL_DATE",
  });
  const response = await fetch(`https://api.weather.gc.ca/collections/climate-daily/items?${query}`, { signal: AbortSignal.timeout(40_000) });
  if (!response.ok) throw new Error(`Station ${station}: HTTP ${response.status}`);
  const { features } = await response.json();
  return features.flatMap(({ properties }) => properties.MIN_TEMPERATURE === null ? [] : [[properties.LOCAL_DATE.slice(0, 10), properties.MIN_TEMPERATURE]]);
}

/** Day 1 to 365. February 29 counts as February 28, so every year shares one scale. */
function dayOfYear(date) {
  const day = date.slice(5) === "02-29" ? "02-28" : date.slice(5);
  return (Date.parse(`2027-${day}T00:00:00Z`) - Date.UTC(2027, 0, 1)) / DAY + 1;
}
const monthDay = (day) => new Date(Date.UTC(2027, 0, Math.round(day))).toISOString().slice(5, 10);

function percentile(values, share) {
  const sorted = [...values].sort((a, b) => a - b);
  const position = (sorted.length - 1) * share;
  const low = Math.floor(position);
  return sorted[low] + ((sorted[low + 1] ?? sorted[low]) - sorted[low]) * (position - low);
}
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

function springDates(minimums) {
  const lastFrosts = [];
  let yearsUsed = 0;
  for (let year = FIRST_YEAR; year <= LAST_YEAR; year += 1) {
    const spring = [...minimums].filter(([date]) => date >= `${year}-03-01` && date <= `${year}-06-30`);
    if (spring.length < FROST_YEAR_MIN_DAYS) continue;
    yearsUsed += 1;
    const frosts = spring.filter(([, low]) => low <= 0).map(([date]) => date).sort();
    if (frosts.length) lastFrosts.push(dayOfYear(frosts.at(-1)));
  }

  const byDay = new Map();
  for (const [date, low] of minimums) {
    const year = Number(date.slice(0, 4));
    if (year < FIRST_YEAR || year > LAST_YEAR) continue;
    const day = dayOfYear(date);
    byDay.set(day, [...(byDay.get(day) ?? []), low]);
  }
  // The average low for each day, smoothed over the 15 days around it.
  const smoothed = (day) => mean(Array.from({ length: 15 }, (_, index) => mean(byDay.get(day - 7 + index))));
  let warm = 60;
  while (!Array.from({ length: 7 }, (_, index) => smoothed(warm + index)).every((low) => low >= WARM_NIGHT_C)) {
    warm += 1;
    if (warm > 220) throw new Error("Nights never reach the warm threshold");
  }
  return { yearsUsed, lastFrost: monthDay(percentile(lastFrosts, FROST_PERCENTILE)), warmNights: monthDay(warm) };
}

async function build(city) {
  const requests = city.stations.flatMap((station) => [1996, 2006, 2016].map((from) => dailyMinimums(station, from, Math.min(from + 9, LAST_YEAR))));
  // Map keeps the last value for a day, so later stations win.
  const minimums = new Map((await Promise.all(requests)).flat());
  return { id: city.id, name: city.name, stations: city.stations, ...springDates(minimums) };
}

const results = [];
for (const city of cities) results.push(await build(city));
const output = { source: "Environment and Climate Change Canada, climate-daily", years: [FIRST_YEAR, LAST_YEAR], cities: results };
await writeFile(new URL("../src/lib/seedCityDates.json", import.meta.url), `${JSON.stringify(output, null, 2)}\n`);
console.table(results.map(({ name, yearsUsed, lastFrost, warmNights }) => ({ name, yearsUsed, lastFrost, warmNights })));
