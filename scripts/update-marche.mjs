// update-marche.mjs — régénère marche.json depuis les sources publiques.
// Lancé chaque nuit par le workflow GitHub Actions (.github/workflows/update-marche.yml).
// Sources (gratuites, sans clé) :
//   - BCE taux dépôt : API SDMX BCE (data-api.ecb.europa.eu)
//   - OAT 10 ans FR / Bund 10 ans : FRED (fredgraph.csv, séries OECD mensuelles)
//   - Inflation IPCH France : Eurostat (prc_hicp_manr, taux annuel, dernière valeur)
//   - Prochaine réunion BCE : calendrier embarqué ci-dessous (à étendre chaque année)
// Tolérant aux pannes : si une source échoue, on garde la valeur précédente de marche.json ;
// s'il n'y a aucun changement, rien n'est commité.
import fs from "fs";

const BCE_MEETINGS = [
  "2027-02-03", "2027-03-17", "2027-04-28", "2027-06-09",
  "2027-07-21", "2027-09-08", "2027-10-27", "2027-12-15",
];

let prev = null;
try { prev = JSON.parse(fs.readFileSync("marche.json", "utf8")); } catch (e) {}
const out = prev ? JSON.parse(JSON.stringify(prev)) : { majISO: null, rates: {}, inflSpot: null };

const UA = { headers: { "User-Agent": "pea-co-pilot-updater (+github-actions)" } };
async function getText(url) {
  const r = await fetch(url, UA);
  if (!r.ok) throw new Error("HTTP " + r.status + " " + url);
  return r.text();
}
async function getJSON(url) {
  const r = await fetch(url, UA);
  if (!r.ok) throw new Error("HTTP " + r.status + " " + url);
  return r.json();
}

// ---- 1) BCE : taux de la facilité de dépôt (corridor : refi = dépôt + 0,15) ----
try {
  const csv = await getText("https://data-api.ecb.europa.eu/service/data/FM/B.U2.EUR.4F.KR.MFR_FR.LEV?lastNObservations=1&format=csvdata");
  const val = Number(csv.trim().split("\n").pop().split(",").pop());
  if (val > 0 && val < 10) {
    out.rates.bce = Math.round(val * 100) / 100;
    out.rates.bceRefi = Math.round((val + 0.15) * 100) / 100;
    console.log("BCE dépôt :", out.rates.bce);
  }
} catch (e) { console.log("BCE: ECHEC " + e.message); }

// ---- 2) OAT 10 ans FR et Bund 10 ans (FRED, mensuel OECD) ----
async function fred(symbole) {
  const csv = await getText("https://fred.stlouisfed.org/graph/fredgraph.csv?id=" + symbole);
  const lignes = csv.trim().split("\n").slice(1).filter((l) => !l.endsWith(",."));
  const v = Number(lignes[lignes.length - 1].split(",")[1]);
  if (!(v > 0 && v < 15)) throw new Error("valeur invalide " + v);
  return Math.round(v * 100) / 100;
}
try { out.rates.oat10 = await fred("IRLTLT01FRM156N"); console.log("OAT 10 ans :", out.rates.oat10); } catch (e) { console.log("OAT: ECHEC " + e.message); }
try { out.rates.bund10 = await fred("IRLTLT01DEM156N"); console.log("Bund 10 ans :", out.rates.bund10); } catch (e) { console.log("Bund: ECHEC " + e.message); }
if (typeof out.rates.oat10 === "number" && typeof out.rates.bund10 === "number") {
  out.rates.spreadOatBund = Math.round((out.rates.oat10 - out.rates.bund10) * 100);
}

// ---- 3) Inflation IPCH France (Eurostat, taux annuel, dernier mois publié) ----
try {
  const j = await getJSON("https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/prc_hicp_manr?format=JSON&lang=EN&geo=FR&coicop=CP00&sinceTimePeriod=2026-06");
  const index = j.dimension.time.category.index;   // code période → position
  let lastVal = null;
  for (const [code, pos] of Object.entries(index)) {
    const v = j.value[pos];
    if (v != null) lastVal = { code, v };
  }
  if (lastVal) {
    out.inflSpot = Math.round(lastVal.v * 10) / 10;
    console.log("IPCH FR", lastVal.code, ":", out.inflSpot, "%");
  }
} catch (e) { console.log("Eurostat: ECHEC " + e.message); }

// ---- 4) Dates ----
const today = new Date().toISOString().slice(0, 10);
const next = BCE_MEETINGS.find((d) => d >= today);
if (next) out.rates.prochaineBCE = next.split("-").reverse().join("/");

// ---- 5) Commit seulement si les valeurs changent ----
const cle = (o) => JSON.stringify([o.rates?.bce, o.rates?.oat10, o.rates?.bund10, o.rates?.spreadOatBund, o.inflSpot, o.rates?.prochaineBCE]);
if (prev && cle(prev) === cle(out)) {
  console.log("AUCUN CHANGEMENT — pas de commit.");
  process.exit(0);
}
out.majISO = today;
out.rates.maj = today.split("-").reverse().join("/");
fs.writeFileSync("marche.json", JSON.stringify(out, null, 2) + "\n");
console.log("marche.json mis à jour :", JSON.stringify(out));
