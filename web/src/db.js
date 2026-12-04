'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');

const dataDir = path.join(__dirname, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });

const db = new DatabaseSync(path.join(dataDir, 'portal.sqlite'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'gebruiker',
  dienst TEXT,
  rang TEXT,
  roepnummer TEXT,
  fivem_license TEXT UNIQUE,
  link_code TEXT,
  link_code_expires INTEGER,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS news (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  dienst TEXT,
  author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS trainings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  dienst TEXT,
  instructor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  starts_at INTEGER NOT NULL,
  duration_min INTEGER NOT NULL DEFAULT 60,
  location TEXT NOT NULL DEFAULT '',
  capacity INTEGER NOT NULL DEFAULT 10,
  certificate TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS training_signups (
  training_id INTEGER NOT NULL REFERENCES trainings(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'aangemeld',
  created_at INTEGER NOT NULL,
  PRIMARY KEY (training_id, user_id)
);
CREATE TABLE IF NOT EXISTS vacancies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  dienst TEXT,
  description TEXT NOT NULL DEFAULT '',
  requirements TEXT NOT NULL DEFAULT '',
  open INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vacancy_id INTEGER NOT NULL REFERENCES vacancies(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ic_name TEXT NOT NULL,
  ooc_age INTEGER,
  discord TEXT,
  experience TEXT NOT NULL DEFAULT '',
  motivation TEXT NOT NULL,
  availability TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'ingediend',
  reviewer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reviewer_notes TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS handbooks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Algemeen',
  dienst TEXT,
  body TEXT NOT NULL DEFAULT '',
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS incidents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nr TEXT NOT NULL UNIQUE,
  prio INTEGER NOT NULL DEFAULT 2,
  classification TEXT NOT NULL DEFAULT 'OV-OVR',
  street TEXT NOT NULL DEFAULT '',
  housenr TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  postal TEXT NOT NULL DEFAULT '',
  x REAL, y REAL, z REAL,
  caller_name TEXT NOT NULL DEFAULT '',
  caller_phone TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  source TEXT NOT NULL DEFAULT 'gms',
  dispatcher_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  closed_at INTEGER,
  close_reason TEXT
);
CREATE TABLE IF NOT EXISTS incident_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  incident_id INTEGER NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  ts INTEGER NOT NULL,
  author TEXT NOT NULL,
  text TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'kladblok'
);
CREATE TABLE IF NOT EXISTS incident_units (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  incident_id INTEGER NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  unit_id TEXT NOT NULL,
  callsign TEXT NOT NULL,
  dienst TEXT,
  assigned_at INTEGER NOT NULL,
  released_at INTEGER
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_incidents_status ON incidents(status);
CREATE INDEX IF NOT EXISTS idx_iu_incident ON incident_units(incident_id);
CREATE INDEX IF NOT EXISTS idx_iu_unit ON incident_units(unit_id);
`);

db.exec(`
CREATE TABLE IF NOT EXISTS shifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  dienst TEXT NOT NULL,
  functie TEXT NOT NULL,
  opmerking TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'aangevraagd',
  roepnummer TEXT,
  requested_at INTEGER NOT NULL,
  issued_at INTEGER,
  issued_by TEXT,
  ended_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_shifts_status ON shifts(status);
`);

// ---------- migraties voor bestaande databases ----------
const config = require('./config');
function addColumn(table, col, def) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
  if (cols.includes(col)) return false;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
  return true;
}
addColumn('users', 'specialisaties', "TEXT NOT NULL DEFAULT '[]'");
addColumn('vacancies', 'specialisatie', 'TEXT');
addColumn('trainings', 'specialisatie', 'TEXT');
if (addColumn('incidents', 'prio_code', "TEXT NOT NULL DEFAULT 'P2'")) {
  db.exec(`UPDATE incidents SET prio_code = CASE prio WHEN 1 THEN 'P1M' WHEN 3 THEN 'P3' ELSE 'P2' END`);
}
addColumn('incidents', 'ambu_code', "TEXT NOT NULL DEFAULT ''");
addColumn('vacancies', 'spec_moment', "TEXT NOT NULL DEFAULT 'aanname'");
db.exec(`
CREATE TABLE IF NOT EXISTS specialisaties (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dienst TEXT NOT NULL,
  naam TEXT NOT NULL,
  omschrijving TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  UNIQUE(dienst, naam)
);
CREATE TABLE IF NOT EXISTS meldingen_gelezen (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sleutel TEXT NOT NULL,
  ts INTEGER NOT NULL,
  PRIMARY KEY (user_id, sleutel)
);
`);
// Specialisaties staan in de database zodat leidinggevenden ze kunnen beheren; eerste keer vullen vanuit config
if (db.prepare('SELECT COUNT(*) c FROM specialisaties').get().c === 0) {
  const ins = db.prepare('INSERT OR IGNORE INTO specialisaties(dienst, naam, created_at) VALUES(?,?,?)');
  for (const [d, v] of Object.entries(config.diensten)) for (const n of v.specialisaties) ins.run(d, n, Date.now());
}
function laadSpecialisaties() {
  for (const d of Object.keys(config.diensten)) config.diensten[d].specialisaties = [];
  for (const r of db.prepare('SELECT dienst, naam FROM specialisaties ORDER BY naam COLLATE NOCASE').all())
    if (config.diensten[r.dienst]) config.diensten[r.dienst].specialisaties.push(r.naam);
}
laadSpecialisaties();
db.exec("UPDATE handbooks SET body = replace(body, 'bijv. Noodhulp, Hondengeleider', 'bijv. Incidentafhandeling, Hondengeleider')");
addColumn('incidents', 'grip', 'INTEGER NOT NULL DEFAULT 0');
// Oude rol "centralist" bestaat niet meer: het GMS hangt nu aan de dienst Meldkamer
db.exec(`UPDATE users SET role = 'medewerker' WHERE role = 'centralist'`);
// Rangen die niet (meer) bij de dienst horen terugzetten naar de laagste rang
for (const u of db.prepare('SELECT id, dienst, rang FROM users WHERE dienst IS NOT NULL').all()) {
  const d = config.diensten[u.dienst];
  if (!d) { db.prepare('UPDATE users SET dienst = NULL, rang = NULL WHERE id = ?').run(u.id); continue; }
  if (!d.rangen.includes(u.rang)) db.prepare('UPDATE users SET rang = ? WHERE id = ?').run(d.rangen[0], u.id);
}

function getSetting(key, fallback = null) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  if (!row) return fallback;
  try { return JSON.parse(row.value); } catch { return fallback; }
}
function setSetting(key, value) {
  db.prepare('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, JSON.stringify(value));
}

// Voorbeeldinhoud bij een lege database
function seed() {
  const hasContent = db.prepare('SELECT COUNT(*) c FROM handbooks').get().c > 0;
  if (hasContent) return;
  const now = Date.now();
  const hb = db.prepare('INSERT INTO handbooks(title, category, dienst, body, updated_at) VALUES(?,?,?,?,?)');
  hb.run('Statussen en portofoongebruik', 'Procedures', null,
`# Statussen

Gebruik in-game **/status <code>** of de sneltoetsen (instelbaar via *Instellingen > Toetsen > FiveM*).

| Code | Betekenis |
|------|-----------|
| BS | Beschikbaar op straat |
| AR | Aanrijdend naar melding |
| TP | Ter plaatse (gaat automatisch binnen 40 meter van de melding) |
| VV | Vervoer (patiënt / arrestant) |
| AH | Aankomst bestemming |
| OP | Op post / kazerne |
| NB | Niet beschikbaar |

## Portofoon
- Meld je altijd met **roepnummer** en **status**.
- Spreek kort en zakelijk: *"Meldkamer, 17-101, status ter plaatse."*
- Bij nood: gebruik **/noodknop**. De meldkamer krijgt direct een P1-melding met jouw locatie.`, now);
  hb.run('Prioriteiten (P1 / P2 / P3)', 'Procedures', null,
`# Prioriteiten

- **P1** — Spoed, levensbedreigend. Met optische en geluidssignalen.
- **P2** — Spoedig, binnen een half uur ter plaatse. Zonder signalen tenzij anders besloten.
- **P3** — Geen spoed, op afspraak of wanneer er capaciteit is.

De meldkamer bepaalt de prioriteit. Twijfel je ter plaatse? Vraag opschaling aan via de portofoon.`, now);
  hb.run('Aanhouding en transport', 'Optreden', 'politie',
`# Aanhouding

1. Benoem de reden van aanhouding en het strafbare feit.
2. Fouilleer op veiligheid.
3. Meld via de portofoon: *"1 aangehouden, vervoer naar bureau."* en zet status **VV**.
4. Bij aankomst op het bureau: status **AH**.

> Geweld alleen wanneer het noodzakelijk, proportioneel en subsidiair is.`, now);
  hb.run('ABCDE-methodiek', 'Medisch', 'ambulance',
`# ABCDE

- **A**irway — vrije ademweg
- **B**reathing — ademhaling
- **C**irculation — circulatie
- **D**isability — neurologie
- **E**xposure — overig letsel, temperatuur

Werk altijd in deze volgorde en herhaal bij verslechtering.`, now);
  hb.run('Inzet tankautospuit', 'Repressief', 'brandweer',
`# Tankautospuit (TS)

- Standaard bezetting: 1 bevelvoerder, 1 chauffeur/pompbediende, 2 ploegen van 2.
- Bij **Brand woning** rukken standaard **2 TS** uit.
- Meld bij aankomst een *eerste beeld* aan de meldkamer: wat zie je, wat doe je, wat heb je nodig.`, now);

  const v = db.prepare('INSERT INTO vacancies(title, dienst, description, requirements, open, created_at) VALUES(?,?,?,?,1,?)');
  v.run('Aspirant agent', 'politie', 'Start je opleiding bij de politie. Je volgt de basistrainingen en rijdt mee met een ervaren collega.', '- Minimaal 16 jaar OOC\n- Werkende microfoon\n- Kennis van de serverregels', now);
  v.run('Ambulanceverpleegkundige', 'ambulance', 'Verleen acute zorg in de regio. Je werkt samen met een ambulancechauffeur.', '- Minimaal 16 jaar OOC\n- Rustig onder druk', now);
  v.run('Brandwacht', 'brandweer', 'Word onderdeel van de vrijwillige brandweer.', '- Teamspeler\n- Bereid trainingen te volgen', now);
  v.run('Centralist meldkamer', 'meldkamer', 'Als centralist neem je 112-meldingen aan en koppel je eenheden in het GMS.', '- Goed overzicht en snel kunnen typen\n- Ervaring bij een hulpdienst is een pré', now);

  const t = db.prepare('INSERT INTO trainings(title, description, dienst, starts_at, duration_min, location, capacity, certificate, created_at) VALUES(?,?,?,?,?,?,?,?,?)');
  const day = 24 * 3600 * 1000;
  t.run('Basistraining portofoon en statussen', 'Verplicht voor alle nieuwe medewerkers.', null, now + 2 * day, 60, 'Mission Row PD — briefingruimte', 20, 'Portofoon basis', now);
  t.run('Rijvaardigheid met optische en geluidssignalen', 'Training op de afgesloten baan bij het vliegveld.', 'politie', now + 4 * day, 90, 'LSIA — oostelijke baan', 8, 'OGS-rijbewijs', now);
  t.run('Reanimatie en AED', 'Praktijktraining met scenario’s.', 'ambulance', now + 3 * day, 60, 'Pillbox Medical', 12, 'BLS', now);

  db.prepare('INSERT INTO news(title, body, dienst, created_at) VALUES(?,?,?,?)')
    .run('Welkom op het nieuwe intranet', 'Via het intranet volg je trainingen, solliciteer je op functies en vind je alle handboeken. Koppel je FiveM-account via **Mijn profiel** zodat je in dienst kunt gaan.', null, now);
}
seed();

// Vacatures en handboeken voor de nieuwe diensten (eenmalig, ook bij bestaande databases)
function seedV2() {
  if (getSetting('seed.v2')) return;
  const now = Date.now();
  const v = db.prepare('INSERT INTO vacancies(title, dienst, description, requirements, specialisatie, open, created_at) VALUES(?,?,?,?,?,1,?)');
  const heeft = d => db.prepare('SELECT 1 FROM vacancies WHERE dienst = ?').get(d);
  if (!heeft('handhaving')) v.run('Aspirant BOA', 'handhaving', 'Als BOA houd je toezicht in de openbare ruimte: overlast, parkeren, afval en APV.', '- Minimaal 16 jaar OOC\n- Communicatief sterk', null, now);
  if (!heeft('rws')) v.run('Aspirant weginspecteur', 'rws', 'Als weginspecteur zorg je voor veiligheid en doorstroming op de snelwegen: afzetten, bergen en incidentmanagement.', '- Rijbewijs B in-game\n- Stressbestendig', null, now);
  if (!heeft('kmar')) v.run('Marechaussee 4e klasse', 'kmar', 'Start bij de Koninklijke Marechaussee: grensbewaking, beveiliging en militaire politietaken.', '- Minimaal 16 jaar OOC\n- Discipline en teamgeest', null, now);
  v.run('Hondengeleider', 'politie', 'Interne vacature: word hondengeleider en ondersteun collega’s bij zoekacties en aanhoudingen.', '- Minimaal rang Agent\n- Training Hondengeleider behalen', 'Hondengeleider', now);
  v.run('Officier van dienst brandweer', 'brandweer', 'Interne vacature: geef leiding aan grotere incidenten als OvD-B.', '- Minimaal rang Brandmeester\n- Ervaring als bevelvoerder', 'Officier van dienst (OvD-B)', now);

  const hb = db.prepare('INSERT INTO handbooks(title, category, dienst, body, updated_at) VALUES(?,?,?,?,?)');
  hb.run('Inmelden en roepnummers', 'Procedures', null,
`# Inmelden bij aanvang dienst

Roepnummers liggen niet vast: de **meldkamer** geeft ze aan het begin van elke dienst uit.

1. Open **CityGIS** via het intranet.
2. Kies je **functie** voor deze dienst (bijv. Incidentafhandeling, Hondengeleider) en vraag een roepnummer aan.
3. De meldkamer geeft je een roepnummer, bijv. **17-112**.
4. Log in-game in met **/inloggen 17-112**.
5. Aan het einde van je dienst: **Dienst beëindigen** in CityGIS.`, now);
  hb.run('Prioriteiten en urgenties', 'Procedures', null,
`# Prioriteiten

| Code | Discipline | Betekenis |
|---|---|---|
| P1 met | Politie, brandweer, handhaving, RWS, KMar | Spoed **met** optische en geluidssignalen |
| P1 zonder | idem | Spoed **zonder** signalen (bijv. heterdaad inbraak) |
| P2 | idem | Spoedig, binnen 30 minuten |
| P3 | idem | Geen spoed |
| A0 | Ambulance | Reanimatie / direct levensbedreigend |
| A1 | Ambulance | Levensbedreigend, binnen 15 minuten ter plaatse |
| A2 | Ambulance | Niet levensbedreigend, binnen 30 minuten |
| B | Ambulance | Besteld / planbaar vervoer |

# GRIP
- **GRIP 1** — CoPI ter plaatse, bronbestrijding
- **GRIP 2** — ROT, effectgebied
- **GRIP 3** — GBT, bevolking één gemeente bedreigd
- **GRIP 4** — RBT, meerdere gemeenten
- **GRIP 5 / Rijk** — interregionaal of landelijk`, now);
  hb.run('Werkwijze BOA', 'Optreden', 'handhaving', '# Werkwijze BOA\n\n- Spreek aan, waarschuw, verbaliseer.\n- Bij geweld of gevaar: vraag direct ondersteuning van de politie via de meldkamer.\n- Leg elke staandehouding vast in je notitieboek.', now);
  hb.run('Incidentmanagement snelweg', 'Optreden', 'rws', '# Incidentmanagement\n\n1. Zet af met de pijlwagen (minimaal 150 m voor het incident).\n2. Zorg voor een veilige werkplek voor hulpdiensten.\n3. Regel berging en meld de verwachte vrijgavetijd aan de meldkamer.', now);
  hb.run('Beveiligingsopdrachten', 'Optreden', 'kmar', '# Beveiliging\n\n- Werk volgens het beveiligingsplan van het object.\n- Meld verdachte objecten direct: **niet aanraken**, afzetten, EODD laten oproepen.', now);
  setSetting('seed.v2', true);
}
seedV2();

// ---------- handboeken uit bestanden (src/handboeken/*.md) ----------
// Nieuwe bestanden worden eenmalig toegevoegd. Bestaande handboeken worden alleen bijgewerkt zolang
// niemand ze via het intranet heeft bewerkt (updated_by is leeg). Verwijderde handboeken komen niet terug.
function seedHandboeken() {
  const map = path.join(__dirname, 'handboeken');
  if (!fs.existsSync(map)) return;
  const geseed = new Set(getSetting('handboeken.geseed', []));
  for (const bestand of fs.readdirSync(map).filter(f => f.endsWith('.md')).sort()) {
    const tekst = fs.readFileSync(path.join(map, bestand), 'utf8').replace(/\r/g, '');
    const m = tekst.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
    if (!m) continue;
    const meta = Object.fromEntries(m[1].split('\n').filter(r => r.includes(':')).map(r => [r.slice(0, r.indexOf(':')).trim(), r.slice(r.indexOf(':') + 1).trim()]));
    const dienst = meta.dienst && meta.dienst !== 'algemeen' ? meta.dienst : null;
    // De titel staat al boven het handboek; een gelijke kop bovenaan de tekst laten we weg
    const body = m[2].trim().replace(/^#\s+(.+)\n+/, (r, kop) => kop.trim() === meta.titel ? '' : r);
    const sleutel = bestand.replace(/\.md$/, '');
    // Oudere voorbeeldhandboeken die door dit bestand worden vervangen
    for (const oud of (meta.vervangt || '').split('|').map(x => x.trim()).filter(Boolean))
      if (oud !== meta.titel) db.prepare('DELETE FROM handbooks WHERE title = ? AND updated_by IS NULL').run(oud);
    const bestaand = db.prepare('SELECT * FROM handbooks WHERE title = ? AND dienst IS ?').get(meta.titel, dienst);
    if (bestaand) {
      if (bestaand.updated_by == null && (bestaand.body !== body || bestaand.category !== meta.categorie))
        db.prepare('UPDATE handbooks SET body = ?, category = ?, updated_at = ? WHERE id = ?').run(body, meta.categorie || 'Algemeen', Date.now(), bestaand.id);
    } else if (!geseed.has(sleutel)) {
      db.prepare('INSERT INTO handbooks(title, category, dienst, body, updated_at) VALUES(?,?,?,?,?)')
        .run(meta.titel, meta.categorie || 'Algemeen', dienst, body, Date.now());
    }
    geseed.add(sleutel);
  }
  setSetting('handboeken.geseed', [...geseed]);
}
seedHandboeken();

module.exports = { db, getSetting, setSetting, laadSpecialisaties };
