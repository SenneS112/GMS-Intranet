'use strict';
// API voor het GMS, de live kaart en de koppeling met de FiveM-server
const express = require('express');
const crypto = require('node:crypto');
const { db, getSetting, setSetting } = require('./db');
const config = require('./config');
const A = require('./auth');
const G = require('./gms');

const r = express.Router();
const wrap = fn => (req, res) => {
  try { fn(req, res); } catch (e) { console.error(e); res.status(500).json({ error: 'Er ging iets mis op de server.' }); }
};
const who = u => u.display_name;
const now = () => Date.now();
const str = (v, max = 200) => (v == null ? '' : String(v).trim().slice(0, max));

// ---------- kaart ----------
// Satellietkaart (8192 px, 4x4 tegels) met kalibratie; beheerders kunnen bijstellen via de live kaart
const SAT_BOUNDS = { minX: -5661.2, maxX: 6694.0, minY: -4058.5, maxY: 8429.3 };
function mapSettings() {
  return { tegels: { pad: '/img/kaart/sat_{r}_{c}.jpg', n: 4, overzicht: '/img/kaart/sat_overzicht.jpg' },
    postcodes: '/data/postcodes.json', bounds: getSetting('map.bounds.v2', SAT_BOUNDS) };
}
r.get('/kaart/instellingen', A.requireLogin, (req, res) => res.json(mapSettings()));
r.post('/kaart/kalibratie', A.requireRight('*'), wrap((req, res) => {
  const b = req.body.bounds || {};
  const ok = ['minX', 'maxX', 'minY', 'maxY'].every(k => Number.isFinite(Number(b[k]))) && b.maxX > b.minX && b.maxY > b.minY;
  if (!ok) return res.status(400).json({ error: 'Ongeldige kalibratie.' });
  const bounds = { minX: +b.minX, maxX: +b.maxX, minY: +b.minY, maxY: +b.maxY };
  setSetting('map.bounds.v2', bounds);
  res.json({ ok: true, bounds });
}));
r.post('/kaart/kalibratie/reset', A.requireRight('*'), (req, res) => {
  db.prepare(`DELETE FROM settings WHERE key = 'map.bounds.v2'`).run();
  res.json({ ok: true, bounds: SAT_BOUNDS });
});

// ---------- GMS ----------
const gms = A.requireRight('gms');
r.get('/gms/overzicht', gms, wrap((req, res) => {
  res.json({ incidents: G.incidentsOverview(), units: G.unitsList(), fivemOnline: G.fivemOnline(),
    centralisten: [...G.dispatchers.values()], aanvragen: G.aanvragen(), berichten: G.eenheidBerichten });
}));
r.get('/gms/incidenten/:id', gms, wrap((req, res) => {
  const inc = G.incidentFull(Number(req.params.id));
  if (!inc) return res.status(404).json({ error: 'Melding niet gevonden.' });
  res.json(inc);
}));
r.get('/gms/archief', gms, wrap((req, res) => {
  const q = String(req.query.q || '').slice(0, 80).replace(/[%_]/g, '');
  const like = `%${q}%`;
  res.json(db.prepare(`SELECT id, nr, prio, classification, street, city, created_at, closed_at, close_reason FROM incidents
    WHERE status = 'gesloten' AND (nr LIKE ? OR street LIKE ? OR city LIKE ? OR classification LIKE ?)
    ORDER BY closed_at DESC LIMIT 100`).all(like, like, like, like)
    .map(i => ({ ...i, classificatieNaam: G.classificatie(i.classification).naam })));
}));
r.post('/gms/incidenten', gms, wrap((req, res) => {
  const id = G.createIncident({ ...req.body, dispatcher_id: req.user.id }, who(req.user), 'gms');
  res.json({ ok: true, id });
}));
r.post('/gms/incidenten/:id', gms, wrap((req, res) => {
  const ok = G.updateIncident(Number(req.params.id), { ...req.body, dispatcher_id: req.user.id }, who(req.user));
  res.status(ok ? 200 : 404).json(ok ? { ok } : { error: 'Melding niet gevonden.' });
}));
r.post('/gms/incidenten/:id/kladblok', gms, wrap((req, res) => {
  const id = Number(req.params.id);
  const text = String(req.body.text || '').trim().slice(0, 1000);
  if (!text) return res.status(400).json({ error: 'Leeg bericht.' });
  if (!db.prepare('SELECT 1 FROM incidents WHERE id = ?').get(id)) return res.status(404).json({ error: 'Melding niet gevonden.' });
  G.addLog(id, who(req.user), text);
  if (req.body.naarEenheden !== false) G.sendNotepadToUnits(id, text, req.user.display_name);
  G.broadcastIncident(id);
  res.json({ ok: true });
}));
r.post('/gms/incidenten/:id/koppel', gms, wrap((req, res) => {
  const ids = Array.isArray(req.body.units) ? req.body.units : [req.body.unit];
  const errors = [];
  for (const u of ids) { const out = G.assignUnit(Number(req.params.id), String(u), who(req.user)); if (out.error) errors.push(out.error); }
  res.json({ ok: errors.length < ids.length, errors });
}));
r.post('/gms/incidenten/:id/ontkoppel', gms, wrap((req, res) => {
  res.json({ ok: G.releaseUnit(Number(req.params.id), String(req.body.unit), who(req.user)) });
}));
r.get('/gms/incidenten/:id/inzetvoorstel', gms, wrap((req, res) => res.json(G.inzetvoorstel(Number(req.params.id)))));
r.post('/gms/incidenten/:id/archiveer', gms, wrap((req, res) => {
  res.json({ ok: G.closeIncident(Number(req.params.id), who(req.user), req.body.reason) });
}));
r.post('/gms/incidenten/:id/heropen', gms, wrap((req, res) => { G.reopenIncident(Number(req.params.id), who(req.user)); res.json({ ok: true }); }));
r.post('/gms/eenheden/status', gms, wrap((req, res) => {
  res.json({ ok: G.setUnitStatus(String(req.body.unit), String(req.body.status), who(req.user)) });
}));
r.post('/gms/eenheden/bericht', gms, wrap((req, res) => {
  const text = String(req.body.text || '').trim().slice(0, 300);
  if (!text) return res.status(400).json({ error: 'Leeg bericht.' });
  const target = req.body.unit ? String(req.body.unit) : null;
  const targets = target ? [target] : G.unitsList().filter(u => !req.body.dienst || u.dienst === req.body.dienst).map(u => u.id);
  for (const t of targets) {
    if (String(t).startsWith('shift:')) {
      const sh = db.prepare('SELECT user_id FROM shifts WHERE id = ?').get(Number(String(t).slice(6)));
      if (sh) G.emitToUser(sh.user_id, 'citygis:bericht', { text, author: req.user.display_name, ts: now(), soort: 'bericht' });
      continue;
    }
    G.queue.push({ type: 'message', target: t, text, author: req.user.display_name });
    G.emitToUnit(t, 'citygis:bericht', { text, author: req.user.display_name, ts: now(), soort: 'bericht' });
  }
  res.json({ ok: true, aantal: targets.length });
}));

// Roepnummer-aanvragen (inmelden bij aanvang dienst)
r.post('/gms/aanvragen/:id/uitgeven', gms, wrap((req, res) => {
  const sh = db.prepare(`SELECT * FROM shifts WHERE id = ? AND status = 'aangevraagd'`).get(req.params.id);
  if (!sh) return res.status(404).json({ error: 'Aanvraag niet (meer) gevonden.' });
  const nr = str(req.body.roepnummer, 20).toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9 -]{1,18}$/.test(nr)) return res.status(400).json({ error: 'Ongeldig roepnummer.' });
  if (db.prepare(`SELECT 1 FROM shifts WHERE status = 'actief' AND roepnummer = ?`).get(nr)) return res.status(400).json({ error: `Roepnummer ${nr} is al uitgegeven.` });
  db.prepare(`UPDATE shifts SET status = 'actief', roepnummer = ?, issued_at = ?, issued_by = ? WHERE id = ?`).run(nr, now(), who(req.user), sh.id);
  G.emitToUser(sh.user_id, 'citygis:update', { reden: 'roepnummer', roepnummer: nr });
  const u = db.prepare('SELECT fivem_license FROM users WHERE id = ?').get(sh.user_id);
  if (u?.fivem_license) G.queue.push({ type: 'message', target: u.fivem_license, author: 'Meldkamer',
    text: `Roepnummer ${nr} is aan je uitgegeven. Log in met /inloggen ${nr}` });
  G.emitAanvragen(); G.emitUnits();
  res.json({ ok: true });
}));
r.post('/gms/aanvragen/:id/afwijzen', gms, wrap((req, res) => {
  const sh = db.prepare(`SELECT * FROM shifts WHERE id = ? AND status = 'aangevraagd'`).get(req.params.id);
  if (!sh) return res.status(404).json({ error: 'Aanvraag niet gevonden.' });
  db.prepare(`UPDATE shifts SET status = 'afgewezen', ended_at = ?, issued_by = ?, opmerking = ? WHERE id = ?`)
    .run(now(), who(req.user), str(req.body.reden, 200) || sh.opmerking, sh.id);
  G.emitToUser(sh.user_id, 'citygis:update', { reden: 'afgewezen', tekst: str(req.body.reden, 200) });
  G.emitAanvragen();
  res.json({ ok: true });
}));
// Meldkamer meldt een eenheid af (einde dienst)
r.post('/gms/diensten/:id/beeindigen', gms, wrap((req, res) => {
  res.json({ ok: beeindigShift(Number(req.params.id), `meldkamer (${who(req.user)})`) });
}));
// Gespreksgroepen: de meldkamer koppelt eenheden aan een gespreksgroep
const groepVan = id => config.portofoon.gespreksgroepen.find(g => g.id === id);
function koppelGroep(unitId, groepId, door) {
  const g = groepVan(groepId);
  const p = G.players.get(unitId);
  if (!g || !p || !p.onDuty) return false;
  G.queue.push({ type: 'radio', target: unitId, groep: g.id, kanaal: g.kanaal, door });
  p.radio = g.id;
  G.emitUnits();
  return true;
}
r.post('/gms/eenheden/gespreksgroep', gms, wrap((req, res) => {
  const ok = koppelGroep(String(req.body.unit), String(req.body.groep), 'meldkamer');
  res.status(ok ? 200 : 400).json(ok ? { ok } : { error: 'Eenheid niet in-game of onbekende gespreksgroep.' });
}));
r.post('/gms/incidenten/:id/gespreksgroep', gms, wrap((req, res) => {
  const id = Number(req.params.id), g = groepVan(String(req.body.groep));
  if (!g) return res.status(400).json({ error: 'Onbekende gespreksgroep.' });
  const units = db.prepare('SELECT unit_id FROM incident_units WHERE incident_id = ? AND released_at IS NULL').all(id);
  let n = 0;
  for (const u of units) if (koppelGroep(u.unit_id, g.id, 'meldkamer')) n++;
  G.addLog(id, 'Systeem', `${n} eenhe${n === 1 ? 'id' : 'den'} gekoppeld aan gespreksgroep ${g.id} (${g.naam}) door ${who(req.user)}`, 'systeem');
  G.broadcastIncident(id);
  res.json({ ok: true, aantal: n });
}));
r.post('/gms/berichten/:id/afhandelen', gms, wrap((req, res) => { G.berichtAfhandelen(req.params.id); res.json({ ok: true }); }));

function beeindigShift(shiftId, door) {
  const sh = db.prepare(`SELECT * FROM shifts WHERE id = ? AND status IN ('aangevraagd','actief')`).get(shiftId);
  if (!sh) return false;
  db.prepare(`UPDATE shifts SET status = 'beeindigd', ended_at = ? WHERE id = ?`).run(now(), sh.id);
  const u = db.prepare('SELECT fivem_license FROM users WHERE id = ?').get(sh.user_id);
  if (u?.fivem_license && sh.status === 'actief') {
    const inc = G.activeIncidentOfUnit(u.fivem_license);
    if (inc) G.releaseUnit(inc, u.fivem_license, `Systeem (einde dienst)`);
    G.queue.push({ type: 'logout', target: u.fivem_license, text: `Je dienst als ${sh.roepnummer} is beëindigd door ${door}.` });
  }
  G.emitToUser(sh.user_id, 'citygis:update', { reden: 'beeindigd' });
  G.emitAanvragen(); G.emitUnits();
  return true;
}

// ---------- CityGIS (hulpdiensten op straat) ----------
const cg = A.requireRight('citygis');
function eigenUnitId(user) {
  const u = db.prepare('SELECT fivem_license FROM users WHERE id = ?').get(user.id);
  return u?.fivem_license || null;
}
function cityGisStaat(user) {
  const shift = G.actieveShift(user.id);
  const laatste = !shift ? db.prepare(`SELECT status, opmerking, issued_by, ended_at FROM shifts WHERE user_id = ? ORDER BY id DESC LIMIT 1`).get(user.id) : null;
  const unitId = eigenUnitId(user);
  const live = unitId ? G.players.get(unitId) : null;
  const ingame = !!(live && live.onDuty && shift?.status === 'actief' && live.callsign === shift.roepnummer);
  const incId = ingame ? G.activeIncidentOfUnit(unitId) : null;
  let melding = null;
  if (incId) {
    const inc = G.incidentFull(incId);
    const p = G.prioVoorDienst(inc, user.dienst);
    melding = { id: inc.id, nr: inc.nr, prioLabel: p.label, prioUitleg: p.uitleg, prio: p.prio, signalen: p.signalen,
      grip: inc.grip, gripLabel: inc.gripLabel, classificatie: inc.classificatieNaam, adres: inc.adres, x: inc.x, y: inc.y,
      melder: inc.caller_name, telefoon: inc.caller_phone, aangemaakt: inc.created_at,
      log: inc.log.filter(l => l.kind !== 'systeem' || /gekoppeld|GRIP|Prioriteit|Urgentie|status/.test(l.text)).slice(-40),
      eenheden: inc.units.filter(u => !u.released_at).map(u => ({ callsign: u.callsign, dienst: u.dienst, unitId: u.unit_id,
        status: u.live?.status || null, x: u.live?.x, y: u.live?.y })) };
  }
  return {
    user: A.publicUser(user), shift, laatsteShift: laatste, unitId, ingame, gekoppeld: !!unitId,
    status: ingame ? live.status : null, melding,
    functies: [...new Set([...(config.diensten[user.dienst]?.basisFuncties || []), ...A.specs(user)])]
  };
}
r.get('/citygis/staat', cg, wrap((req, res) => res.json(cityGisStaat(req.user))));
r.post('/citygis/inmelden', cg, wrap((req, res) => {
  if (G.actieveShift(req.user.id)) return res.status(400).json({ error: 'Je bent al ingemeld of je aanvraag loopt nog.' });
  const functies = cityGisStaat(req.user).functies;
  const functie = functies.includes(req.body.functie) ? req.body.functie : functies[0];
  if (!functie) return res.status(400).json({ error: 'Kies een functie.' });
  db.prepare(`INSERT INTO shifts(user_id, dienst, functie, opmerking, requested_at) VALUES(?,?,?,?,?)`)
    .run(req.user.id, req.user.dienst, functie, str(req.body.opmerking, 200), now());
  G.emitAanvragen();
  res.json({ ok: true });
}));
r.post('/citygis/annuleren', cg, wrap((req, res) => {
  const sh = G.actieveShift(req.user.id);
  if (sh) beeindigShift(sh.id, 'jezelf');
  res.json({ ok: true });
}));
r.post('/citygis/status', cg, wrap((req, res) => {
  const st = cityGisStaat(req.user);
  if (!st.ingame) return res.status(400).json({ error: 'Log eerst in-game in met je roepnummer.' });
  res.json({ ok: G.setUnitStatus(st.unitId, String(req.body.status), st.shift.roepnummer) });
}));
r.post('/citygis/bericht', cg, wrap((req, res) => {
  const st = cityGisStaat(req.user);
  const text = str(req.body.text, 500);
  const soort = ['bericht', 'spraak', 'prio-spraak'].includes(req.body.soort) ? req.body.soort : 'bericht';
  if (!st.shift || st.shift.status !== 'actief') return res.status(400).json({ error: 'Je bent niet ingemeld.' });
  if (soort === 'bericht' && !text) return res.status(400).json({ error: 'Leeg bericht.' });
  const callsign = st.shift.roepnummer;
  if (st.melding && soort === 'bericht') {
    G.addLog(st.melding.id, callsign, text);
    G.broadcastIncident(st.melding.id);
  }
  G.eenheidBericht({ soort, callsign, dienst: req.user.dienst, naam: req.user.display_name, text,
    incidentId: st.melding?.id || null, nr: st.melding?.nr || null });
  res.json({ ok: true });
}));
r.post('/citygis/noodknop', cg, wrap((req, res) => {
  const st = cityGisStaat(req.user);
  if (!st.ingame) return res.status(400).json({ error: 'Noodknop werkt alleen als je in-game bent ingelogd. Gebruik /noodknop in-game.' });
  const p = G.players.get(st.unitId);
  noodknop({ id: st.unitId, callsign: p.callsign, name: p.name, dienst: p.dienst, street: p.street, zone: p.zone, x: p.x, y: p.y, z: p.z });
  res.json({ ok: true });
}));
r.post('/citygis/afmelden', cg, wrap((req, res) => {
  const sh = G.actieveShift(req.user.id);
  if (!sh) return res.status(400).json({ error: 'Je bent niet ingemeld.' });
  beeindigShift(sh.id, 'jezelf');
  res.json({ ok: true });
}));
r.get('/citygis/meldingen', cg, wrap((req, res) => {
  const d = req.user.dienst;
  res.json(G.incidentsOverview().filter(i => i.status !== 'nieuw' &&
    (i.units.some(u => u.dienst === d) || Object.keys(G.classificatie(i.classification).inzet || {}).includes(d)))
    .map(i => {
      const inc = { prio_code: i.prio_code, ambu_code: i.ambu_code };
      const p = G.prioVoorDienst(inc, d);
      return { id: i.id, nr: i.nr, prioLabel: p.label, prio: p.prio, gripLabel: i.grip ? i.gripLabel : '', classificatie: i.classificatieNaam,
        adres: i.adres, x: i.x, y: i.y, created_at: i.created_at, eenheden: i.units.map(u => u.callsign) };
    }));
}));

function noodknop(b) {
  const id = G.createIncident({ classification: 'OO-NOO', prio_code: 'P1M', ambu_code: 'A1', street: b.street, city: b.zone, x: b.x, y: b.y, z: b.z,
    caller_name: b.callsign, notes: `NOODKNOP ingedrukt door ${b.callsign} (${b.name})` }, b.callsign || 'Eenheid', 'noodknop');
  const active = G.activeIncidentOfUnit(String(b.id));
  if (active) G.addLog(active, 'Systeem', `NOODKNOP ${b.callsign} — zie melding ${db.prepare('SELECT nr FROM incidents WHERE id = ?').get(id).nr}`, 'systeem');
  G.assignUnit(id, String(b.id), 'Systeem (noodknop)');
  G.eenheidBericht({ soort: 'noodknop', callsign: b.callsign, dienst: b.dienst, naam: b.name, text: `NOODKNOP — ${b.street || 'onbekende locatie'}`, incidentId: id });
  for (const u of G.unitsList()) if (!u.offline && u.id !== b.id && u.dienst === b.dienst) {
    G.queue.push({ type: 'message', target: u.id, text: `NOODKNOP ${b.callsign} — ${b.street || 'onbekende locatie'}`, author: 'Meldkamer', urgent: true });
    G.emitToUnit(u.id, 'citygis:bericht', { text: `NOODKNOP ${b.callsign} — ${b.street || 'onbekende locatie'}`, author: 'Meldkamer', ts: now(), soort: 'nood' });
  }
}

// ---------- FiveM-server (beveiligd met API-sleutel) ----------
function fivemAuth(req, res, next) {
  const key = Buffer.from(String(req.headers['x-api-key'] || ''));
  const expected = Buffer.from(String(config.fivemApiKey));
  if (key.length !== expected.length || !crypto.timingSafeEqual(key, expected)) return res.status(401).json({ error: 'Ongeldige API-sleutel.' });
  next();
}
const fm = express.Router();
fm.use(fivemAuth);

fm.post('/sync', wrap((req, res) => {
  const events = G.handleSync(req.body || {});
  res.json({ ok: true, events, time: Date.now() });
}));

// Speler koppelt zijn FiveM-account met een code van de website
fm.post('/koppel', wrap((req, res) => {
  const code = String(req.body.code || '').trim().toUpperCase();
  const license = String(req.body.license || '');
  if (!code || !license) return res.status(400).json({ error: 'Code ontbreekt.' });
  const u = db.prepare('SELECT id, display_name FROM users WHERE link_code = ? AND link_code_expires > ?').get(code, Date.now());
  if (!u) return res.json({ ok: false, error: 'Code ongeldig of verlopen. Maak een nieuwe code aan op de website.' });
  db.prepare('UPDATE users SET fivem_license = NULL WHERE fivem_license = ?').run(license);
  db.prepare('UPDATE users SET fivem_license = ?, link_code = NULL WHERE id = ?').run(license, u.id);
  res.json({ ok: true, name: u.display_name });
}));

// Inloggen in-game: alleen met een roepnummer dat de meldkamer via CityGIS heeft uitgegeven
fm.post('/dienst', wrap((req, res) => {
  const license = String(req.body.license || '');
  const u = db.prepare('SELECT * FROM users WHERE fivem_license = ?').get(license);
  if (!u) return res.json({ ok: false, error: 'Je FiveM-account is niet gekoppeld. Ga naar Mijn profiel op de website en gebruik /koppel <code>.' });
  if (!u.dienst || u.dienst === 'meldkamer') return res.json({ ok: false, error: 'Je account is niet aangesteld bij een hulpdienst. Solliciteer via het intranet.' });
  const sh = G.actieveShift(u.id);
  if (!sh) return res.json({ ok: false, error: 'Je bent niet ingemeld. Meld je in via CityGIS op de website; de meldkamer geeft je dan een roepnummer.' });
  if (sh.status === 'aangevraagd') return res.json({ ok: false, error: 'Je aanvraag ligt bij de meldkamer. Wacht op je roepnummer in CityGIS.' });
  const gevraagd = String(req.body.callsign || '').trim().toUpperCase();
  if (gevraagd && gevraagd !== sh.roepnummer) return res.json({ ok: false, error: `Roepnummer ${gevraagd} is niet aan jou uitgegeven. Jouw roepnummer: ${sh.roepnummer}` });
  G.emitToUser(u.id, 'citygis:update', { reden: 'ingelogd' });
  res.json({ ok: true, dienst: u.dienst, dienstNaam: config.diensten[u.dienst].naam, callsign: sh.roepnummer, functie: sh.functie,
    naam: u.display_name, rang: u.rang, specialisaties: A.specs(u) });
}));

// In-game meldingenscherm: korte samenvatting van open meldingen voor de dienst van de speler
fm.post('/meldingen', wrap((req, res) => {
  const p = G.players.get(String(req.body.license || ''));
  const dienst = p?.onDuty ? p.dienst : null;
  if (!dienst) return res.json({ ok: false, error: 'Niet ingelogd als eenheid.' });
  const eigen = G.activeIncidentOfUnit(p.id);
  const lijst = G.incidentsOverview().filter(i => i.status !== 'nieuw' &&
    (i.id === eigen || i.units.some(u => u.dienst === dienst) || Object.keys(G.classificatie(i.classification).inzet || {}).includes(dienst)))
    .map(i => {
      const full = G.incidentFull(i.id);
      const pr = G.prioVoorDienst(i, dienst);
      return { id: i.id, nr: i.nr, prio: pr.prio, prioLabel: pr.label, signalen: pr.signalen, grip: i.grip ? i.gripLabel : '',
        classificatie: i.classificatieNaam, adres: i.adres, postcode: full.postal || '', x: i.x, y: i.y, z: full.z,
        tijd: i.created_at, eigen: i.id === eigen, eenheden: i.units.map(u => u.callsign),
        notities: full.log.filter(l => l.kind === 'kladblok').slice(-3).map(l => l.text) };
    })
    .sort((a, b) => (b.eigen - a.eigen) || (a.prio - b.prio) || (b.tijd - a.tijd));
  res.json({ ok: true, dienst, meldingen: lijst.slice(0, 15) });
}));

// Portofoon-instellingen voor de resource (gespreksgroepen, statusnummers)
fm.post('/portofoon', wrap((req, res) => res.json({ ok: true, ...config.portofoon })));
// Spraakaanvraag / prio spraakaanvraag vanaf de portofoon
fm.post('/bericht', wrap((req, res) => {
  const soort = ['spraak', 'prio-spraak', 'bericht'].includes(req.body.soort) ? req.body.soort : 'spraak';
  const p = G.players.get(String(req.body.id));
  if (!p || !p.onDuty) return res.json({ ok: false });
  const inc = G.activeIncidentOfUnit(p.id);
  G.eenheidBericht({ soort, callsign: p.callsign, dienst: p.dienst, naam: p.name, text: str(req.body.text, 200) || (req.body.groep ? `via portofoon (${req.body.groep})` : ''),
    incidentId: inc, nr: inc ? db.prepare('SELECT nr FROM incidents WHERE id = ?').get(inc)?.nr : null });
  res.json({ ok: true });
}));

// Statuswijziging vanuit het spel
fm.post('/status', wrap((req, res) => {
  res.json({ ok: G.setUnitStatus(String(req.body.id), String(req.body.status), String(req.body.callsign || 'Eenheid'), { fromFivem: true }) });
}));

// 112-melding vanuit het spel
fm.post('/112', wrap((req, res) => {
  const b = req.body;
  const text = String(b.text || '').trim().slice(0, 500);
  if (!text) return res.status(400).json({ error: 'Lege melding.' });
  const id = G.createIncident({
    classification: guessClassification(text, b.dienst), street: b.street, city: b.zone, x: b.x, y: b.y, z: b.z,
    caller_name: b.name, caller_phone: b.phone || '', notes: `112${b.dienst ? ` (${b.dienst})` : ''}: ${text}`
  }, `Melder ${b.name || 'onbekend'}`, '112');
  const inc = db.prepare('SELECT nr FROM incidents WHERE id = ?').get(id);
  res.json({ ok: true, nr: inc.nr });
}));

// Noodknop: direct P1, eenheid koppelen aan eigen melding
fm.post('/noodknop', wrap((req, res) => { noodknop(req.body); res.json({ ok: true }); }));

function guessClassification(text, dienst) {
  const t = text.toLowerCase();
  const rules = [
    [/reanim|niet meer ademen|ademt niet|hartstilstand/, 'GW-REA'],
    [/beknel/, 'VK-BEK'],
    [/(ongeluk|ongeval|aanrijding|crash).*(gewond|bloed|letsel)|(gewond|letsel).*(ongeluk|ongeval|aanrijding|crash)/, 'VK-LET'],
    [/ongeluk|ongeval|aanrijding|crash|botsing/, 'VK-MAT'],
    [/overval|beroving/, 'GE-OVV'],
    [/schiet|schot|geweer|pistool/, 'GE-SCH'],
    [/steek|neergestoken|\bmes\b/, 'GE-STE'],
    [/inbraak|inbreker|ingebroken|inbreken/, 'GE-INB'],
    [/achtervolg/, 'GE-ACH'],
    [/vecht|mishandel|geslagen/, 'GE-MIS'],
    [/(brand|vuur|rook).*(huis|woning|flat|appartement)|(huis|woning|flat).*(brand|vuur|rook)/, 'BR-WON'],
    [/(brand|vuur).*(auto|voertuig|wagen)|(auto|voertuig).*(brand|vuur)/, 'BR-VOE'],
    [/brand|vuur|rook/, 'BR-BUI'],
    [/water|verdrink/, 'WA-PER'],
    [/onwel|bewusteloos|flauw|pijn op de borst/, 'GW-ONW'],
    [/gewond|gevallen|bloed/, 'GW-LET'],
    [/gestolen|diefstal/, 'GE-DIE'],
    [/overlast|ruzie|herrie/, 'OO-OVL'],
    [/verdacht/, 'GE-VER']
  ];
  for (const [re, code] of rules) if (re.test(t)) return code;
  return 'OV-OVR';
}

module.exports = { router: r, fivem: fm };
