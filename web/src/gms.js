'use strict';
// Live GMS-status: spelers/eenheden uit FiveM, koppelingen, wachtrij naar FiveM.
const { db } = require('./db');
const config = require('./config');

// Postcodes (nearest-postal dataset) om bij een locatie automatisch de postcode te bepalen
const POSTCODES = (() => {
  try { return JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'public', 'data', 'postcodes.json'), 'utf8')); }
  catch { return []; }
})();
function postcodeBij(x, y) {
  if (x == null || y == null || !POSTCODES.length) return '';
  let best = null, bd = Infinity;
  for (const [code, px, py] of POSTCODES) { const d = (px - x) ** 2 + (py - y) ** 2; if (d < bd) { bd = d; best = code; } }
  return bd < 600 ** 2 ? best : '';
}
const players = new Map();      // unitId (license) -> speler/eenheid
const queue = [];               // gebeurtenissen die FiveM bij de volgende sync ophaalt
const pendingStatus = new Map(); // unitId -> { status, until }
const dispatchers = new Map();  // socketId -> { userId, name, dienst, since }
let lastSync = 0;
let io = null;

function setIo(server) { io = server; }
const now = () => Date.now();

// ---------- hulpfuncties ----------
function classificatie(code) {
  return config.classificaties.find(c => c.code === code) || { code, naam: code, prio: 2, inzet: {} };
}
// Prioriteit: P-code (politie e.a.) en A-code (ambulance); "prio" is het hoogste van beide (1 = hoogst)
function berekenPrio(pCode, aCode) {
  const p = config.prioInfo(pCode)?.prio ?? 2;
  const a = aCode ? (config.prioInfo(aCode)?.prio ?? 3) : 3;
  return Math.min(p, a);
}
function prioVoorDienst(inc, dienst) {
  if (config.schaalVan(dienst) === 'A' && inc.ambu_code) return config.prioInfo(inc.ambu_code);
  return config.prioInfo(inc.prio_code) || config.prioInfo('P2');
}
const gripLabel = n => (config.grip.find(g => g.niveau === Number(n)) || config.grip[0]).label;
function prioTekst(inc) {
  const p = config.prioInfo(inc.prio_code)?.label || inc.prio_code;
  return inc.ambu_code ? `${p} / ${inc.ambu_code}` : p;
}
function adresTekst(inc) {
  const straat = [inc.street, inc.housenr].filter(Boolean).join(' ');
  return [straat, inc.postal, inc.city].filter(Boolean).join(', ') || 'Locatie onbekend';
}
function dist(a, b) {
  if (a == null || b == null || a.x == null || b.x == null) return Infinity;
  return Math.hypot(a.x - b.x, a.y - b.y);
}
function fivemOnline() { return now() - lastSync < 15000; }

function activeIncidentOfUnit(unitId) {
  const r = db.prepare(`SELECT iu.incident_id FROM incident_units iu JOIN incidents i ON i.id = iu.incident_id
    WHERE iu.unit_id = ? AND iu.released_at IS NULL AND i.status != 'gesloten' ORDER BY iu.assigned_at DESC LIMIT 1`).get(unitId);
  return r ? r.incident_id : null;
}

function unitView(p) {
  const incId = p.onDuty ? activeIncidentOfUnit(p.id) : null;
  const inc = incId ? db.prepare('SELECT nr FROM incidents WHERE id = ?').get(incId) : null;
  return {
    id: p.id, name: p.name, x: p.x, y: p.y, z: p.z, heading: p.heading, speed: p.speed,
    street: p.street, zone: p.zone, vehicle: p.vehicle, siren: p.siren,
    onDuty: p.onDuty, callsign: p.callsign, dienst: p.dienst, unitType: p.unitType,
    status: p.status, incidentId: incId, incidentNr: inc?.nr || null, since: p.statusSince, radio: p.radio || null, postcode: postcodeBij(p.x, p.y)
  };
}
function unitsList() {
  const live = [...players.values()].filter(p => p.onDuty).map(unitView);
  // Ingemelde eenheden met roepnummer die (nog) niet in-game zijn ingelogd
  const callsigns = new Set(live.map(u => u.callsign));
  const offline = db.prepare(`SELECT s.*, u.display_name, u.rang FROM shifts s JOIN users u ON u.id = s.user_id WHERE s.status = 'actief'`).all()
    .filter(sh => !callsigns.has(sh.roepnummer))
    .map(sh => ({ id: 'shift:' + sh.id, shiftId: sh.id, name: sh.display_name, callsign: sh.roepnummer, dienst: sh.dienst, unitType: sh.functie,
      status: null, offline: true, since: sh.issued_at, rang: sh.rang }));
  const rangen = new Map(db.prepare(`SELECT s.roepnummer, u.rang, u.display_name, s.id FROM shifts s JOIN users u ON u.id = s.user_id WHERE s.status = 'actief'`).all().map(r => [r.roepnummer, r]));
  return [...live.map(u => ({ ...u, rang: rangen.get(u.callsign)?.rang || null, shiftId: rangen.get(u.callsign)?.id || null })), ...offline];
}
function mapPlayers(full) {
  return [...players.values()]
    .filter(p => full || p.onDuty)
    .map(p => ({ id: p.id, name: p.onDuty ? p.callsign : p.name, x: p.x, y: p.y, heading: p.heading,
      onDuty: p.onDuty, dienst: p.onDuty ? p.dienst : null, unitType: p.unitType, status: p.status, speed: p.speed, radio: p.onDuty ? p.radio : null,
      siren: p.siren, vehicle: p.vehicle, incidentId: p.onDuty ? activeIncidentOfUnit(p.id) : null }));
}

// ---------- incidenten ----------
function incidentFull(id) {
  const inc = db.prepare('SELECT * FROM incidents WHERE id = ?').get(id);
  if (!inc) return null;
  const log = db.prepare('SELECT ts, author, text, kind FROM incident_log WHERE incident_id = ? ORDER BY ts, id').all(id);
  const units = db.prepare(`SELECT unit_id, callsign, dienst, assigned_at, released_at FROM incident_units
    WHERE incident_id = ? ORDER BY assigned_at`).all(id);
  const cls = classificatie(inc.classification);
  return { ...inc, classificatieNaam: cls.naam, adres: adresTekst(inc), log, prioTekst: prioTekst(inc), gripLabel: gripLabel(inc.grip),
    units: units.map(u => ({ ...u, live: players.get(u.unit_id) ? unitView(players.get(u.unit_id)) : null })) };
}
function incidentsOverview() {
  const rows = db.prepare(`SELECT * FROM incidents WHERE status != 'gesloten' ORDER BY prio, created_at`).all();
  return rows.map(i => {
    const units = db.prepare(`SELECT unit_id, callsign, dienst FROM incident_units WHERE incident_id = ? AND released_at IS NULL`).all(i.id);
    return { id: i.id, nr: i.nr, prio: i.prio, prio_code: i.prio_code, ambu_code: i.ambu_code, grip: i.grip,
      prioTekst: prioTekst(i), gripLabel: gripLabel(i.grip), classification: i.classification,
      classificatieNaam: classificatie(i.classification).naam, adres: adresTekst(i), street: i.street, city: i.city,
      x: i.x, y: i.y, status: i.status, source: i.source, created_at: i.created_at, units };
  });
}

function nextNr() {
  const d = new Date();
  const prefix = `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const c = db.prepare('SELECT COUNT(*) c FROM incidents WHERE nr LIKE ?').get(prefix + '-%').c;
  return `${prefix}-${String(c + 1).padStart(3, '0')}`;
}

function addLog(incidentId, author, text, kind = 'kladblok') {
  db.prepare('INSERT INTO incident_log(incident_id, ts, author, text, kind) VALUES(?,?,?,?,?)')
    .run(incidentId, now(), author, String(text).slice(0, 2000), kind);
}

function createIncident(data, author, source = 'gms') {
  const cls = classificatie(data.classification || 'OV-OVR');
  const status = data.status || (source === '112' ? 'nieuw' : 'open');
  const pCode = config.prioSchalen.P.some(p => p.code === data.prio_code) ? data.prio_code : (cls.p || 'P2');
  const aCode = 'ambu_code' in data ? (config.prioSchalen.A.some(p => p.code === data.ambu_code) ? data.ambu_code : '') : (cls.a || '');
  const r = db.prepare(`INSERT INTO incidents(nr, prio, prio_code, ambu_code, grip, classification, street, housenr, city, postal, x, y, z,
      caller_name, caller_phone, status, source, dispatcher_id, created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    nextNr(), berekenPrio(pCode, aCode), pCode, aCode, Math.min(6, Math.max(0, Number(data.grip) || 0)), cls.code,
    s(data.street, 120), s(data.housenr, 20), s(data.city, 80), s(data.postal, 20) || postcodeBij(num(data.x), num(data.y)),
    num(data.x), num(data.y), num(data.z), s(data.caller_name, 80), s(data.caller_phone, 30),
    status, source, data.dispatcher_id || null, now());
  const id = Number(r.lastInsertRowid);
  addLog(id, 'Systeem', `Melding aangemaakt (${source === '112' ? '112-melding' : source === 'noodknop' ? 'noodknop' : 'GMS'}) door ${author}`, 'systeem');
  if (data.notes) addLog(id, author, data.notes);
  broadcastIncident(id);
  return id;
}

const editable = ['prio_code', 'ambu_code', 'grip', 'classification', 'street', 'housenr', 'city', 'postal', 'x', 'y', 'z', 'caller_name', 'caller_phone'];
function updateIncident(id, data, author) {
  const inc = db.prepare('SELECT * FROM incidents WHERE id = ?').get(id);
  if (!inc) return false;
  const changes = [];
  let prioGewijzigd = false;
  for (const k of editable) {
    if (!(k in data)) continue;
    let v = data[k];
    if (['x', 'y', 'z'].includes(k)) v = num(v);
    else if (k === 'prio_code') { if (!config.prioSchalen.P.some(p => p.code === v)) continue; }
    else if (k === 'ambu_code') { v = config.prioSchalen.A.some(p => p.code === v) ? v : ''; }
    else if (k === 'grip') v = Math.min(6, Math.max(0, Number(v) || 0));
    else v = s(v, 120);
    if (v !== inc[k]) {
      db.prepare(`UPDATE incidents SET ${k} = ? WHERE id = ?`).run(v, id);
      inc[k] = v;
      if (k === 'prio_code') { changes.push(`Prioriteit gewijzigd naar ${config.prioInfo(v).label}`); prioGewijzigd = true; }
      if (k === 'ambu_code') { changes.push(v ? `Urgentie ambulance gewijzigd naar ${v}` : 'Urgentie ambulance vervallen'); prioGewijzigd = true; }
      if (k === 'grip') changes.push(`*** ${gripLabel(v)} afgekondigd ***`);
      if (k === 'classification') changes.push(`Classificatie gewijzigd naar ${classificatie(v).naam}`);
    }
  }
  if (prioGewijzigd) db.prepare('UPDATE incidents SET prio = ? WHERE id = ?').run(berekenPrio(inc.prio_code, inc.ambu_code), id);
  if (('x' in data || 'y' in data) && !('postal' in data) && inc.x != null) {
    const pc = postcodeBij(inc.x, inc.y);
    if (pc) db.prepare('UPDATE incidents SET postal = ? WHERE id = ?').run(pc, id);
  }
  if (data.accept && inc.status === 'nieuw') {
    db.prepare(`UPDATE incidents SET status = 'open', dispatcher_id = ? WHERE id = ?`).run(data.dispatcher_id || null, id);
    changes.push(`Melding in behandeling genomen door ${author}`);
  }
  for (const c of changes) addLog(id, 'Systeem', c, 'systeem');
  broadcastIncident(id);
  pushIncidentToUnits(id, true);
  return true;
}

function closeIncident(id, author, reason) {
  const inc = db.prepare('SELECT * FROM incidents WHERE id = ?').get(id);
  if (!inc || inc.status === 'gesloten') return false;
  const active = db.prepare('SELECT unit_id FROM incident_units WHERE incident_id = ? AND released_at IS NULL').all(id);
  for (const u of active) releaseUnit(id, u.unit_id, author, true);
  db.prepare(`UPDATE incidents SET status = 'gesloten', closed_at = ?, close_reason = ? WHERE id = ?`).run(now(), s(reason, 200), id);
  addLog(id, 'Systeem', `Melding gearchiveerd door ${author}${reason ? ` — ${reason}` : ''}`, 'systeem');
  broadcastIncident(id);
  return true;
}

function reopenIncident(id, author) {
  db.prepare(`UPDATE incidents SET status = 'open', closed_at = NULL WHERE id = ?`).run(id);
  addLog(id, 'Systeem', `Melding heropend door ${author}`, 'systeem');
  broadcastIncident(id);
}

function incidentForUnit(id, dienst) {
  const inc = incidentFull(id);
  if (!inc) return null;
  const p = prioVoorDienst(inc, dienst);
  return {
    id: inc.id, nr: inc.nr, prio: p.prio, prioLabel: p.label, signalen: p.signalen, grip: inc.grip ? gripLabel(inc.grip) : '',
    classificatie: inc.classificatieNaam, adres: inc.adres,
    x: inc.x, y: inc.y, z: inc.z, melder: inc.caller_name,
    kladblok: inc.log.filter(l => l.kind === 'kladblok').slice(-5).map(l => l.text),
    eenheden: inc.units.filter(u => !u.released_at).map(u => u.callsign)
  };
}

function pushIncidentToUnits(id, update = false) {
  const active = db.prepare('SELECT unit_id, dienst FROM incident_units WHERE incident_id = ? AND released_at IS NULL').all(id);
  for (const u of active) {
    queue.push({ type: 'assign', target: u.unit_id, update, incident: incidentForUnit(id, u.dienst) });
    emitToUnit(u.unit_id, 'citygis:update', { reden: update ? 'melding-bijgewerkt' : 'melding' });
  }
}

function assignUnit(incidentId, unitId, author) {
  const inc = db.prepare('SELECT * FROM incidents WHERE id = ?').get(incidentId);
  const p = players.get(unitId);
  if (!inc || inc.status === 'gesloten') return { error: 'Melding bestaat niet of is gesloten.' };
  if (!p || !p.onDuty) return { error: 'Eenheid is niet in dienst.' };
  const already = db.prepare('SELECT 1 FROM incident_units WHERE incident_id = ? AND unit_id = ? AND released_at IS NULL').get(incidentId, unitId);
  if (already) return { error: `${p.callsign} is al gekoppeld.` };
  // Ontkoppel van eventuele andere melding
  const other = activeIncidentOfUnit(unitId);
  if (other && other !== incidentId) releaseUnit(other, unitId, author, false);

  db.prepare('INSERT INTO incident_units(incident_id, unit_id, callsign, dienst, assigned_at) VALUES(?,?,?,?,?)')
    .run(incidentId, unitId, p.callsign, p.dienst, now());
  if (inc.status !== 'actief') db.prepare(`UPDATE incidents SET status = 'actief' WHERE id = ?`).run(incidentId);
  addLog(incidentId, 'Systeem', `${p.callsign} (${p.unitType || p.dienst}) gekoppeld door ${author}`, 'systeem');
  setUnitStatus(unitId, 'AR', 'Systeem', { silentLog: true });
  // Vertel alle eenheden op deze melding wie er nog meer aanrijdt
  pushIncidentToUnits(incidentId, false);
  broadcastIncident(incidentId);
  return { ok: true };
}

function releaseUnit(incidentId, unitId, author, closing = false) {
  const r = db.prepare('UPDATE incident_units SET released_at = ? WHERE incident_id = ? AND unit_id = ? AND released_at IS NULL')
    .run(now(), incidentId, unitId);
  if (!r.changes) return false;
  const row = db.prepare('SELECT callsign FROM incident_units WHERE incident_id = ? AND unit_id = ? ORDER BY id DESC LIMIT 1').get(incidentId, unitId);
  const inc = db.prepare('SELECT nr FROM incidents WHERE id = ?').get(incidentId);
  addLog(incidentId, 'Systeem', `${row?.callsign || unitId} ontkoppeld${closing ? ' (melding gesloten)' : ''} door ${author}`, 'systeem');
  queue.push({ type: 'release', target: unitId, nr: inc?.nr });
  emitToUnit(unitId, 'citygis:update', { reden: 'ontkoppeld' });
  if (players.get(unitId)?.onDuty) setUnitStatus(unitId, 'BS', 'Systeem', { silentLog: true });
  if (!closing) {
    const left = db.prepare('SELECT COUNT(*) c FROM incident_units WHERE incident_id = ? AND released_at IS NULL').get(incidentId).c;
    if (!left) db.prepare(`UPDATE incidents SET status = 'open' WHERE id = ? AND status = 'actief'`).run(incidentId);
    broadcastIncident(incidentId);
  }
  return true;
}

function setUnitStatus(unitId, status, author, opts = {}) {
  const p = players.get(unitId);
  if (!p || !config.statussen[status]) return false;
  if (p.status === status) return true;
  p.status = status;
  p.statusSince = now();
  if (opts.fromFivem) pendingStatus.delete(unitId);
  else {
    pendingStatus.set(unitId, { status, until: now() + 8000 });
    queue.push({ type: 'status', target: unitId, status });
  }
  const incId = activeIncidentOfUnit(unitId);
  if (incId && !opts.silentLog) {
    addLog(incId, 'Systeem', `${p.callsign} status ${status} — ${config.statussen[status].naam}${author !== 'Systeem' ? ` (${author})` : ''}`, 'status');
    broadcastIncident(incId);
  }
  emitUnits();
  return true;
}

function sendNotepadToUnits(incidentId, text, author) {
  const inc = db.prepare('SELECT nr FROM incidents WHERE id = ?').get(incidentId);
  const active = db.prepare('SELECT unit_id FROM incident_units WHERE incident_id = ? AND released_at IS NULL').all(incidentId);
  for (const u of active) {
    queue.push({ type: 'notepad', target: u.unit_id, nr: inc.nr, text, author });
    emitToUnit(u.unit_id, 'citygis:bericht', { nr: inc.nr, text, author, ts: now(), soort: 'kladblok' });
  }
}

// Inzetvoorstel: dichtstbijzijnde beschikbare eenheden per dienst volgens de classificatie
function inzetvoorstel(incidentId) {
  const inc = db.prepare('SELECT * FROM incidents WHERE id = ?').get(incidentId);
  if (!inc) return [];
  const need = { ...classificatie(inc.classification).inzet };
  const assigned = db.prepare('SELECT dienst FROM incident_units WHERE incident_id = ? AND released_at IS NULL').all(incidentId);
  for (const a of assigned) if (need[a.dienst]) need[a.dienst]--;
  const voorstel = [];
  for (const [dienst, n] of Object.entries(need)) {
    if (n <= 0) continue;
    const kandidaten = [...players.values()]
      .filter(p => p.onDuty && p.dienst === dienst && config.statussen[p.status]?.beschikbaar && !activeIncidentOfUnit(p.id))
      .map(p => ({ id: p.id, callsign: p.callsign, dienst, unitType: p.unitType, status: p.status, afstand: dist(p, inc) }))
      .sort((a, b) => a.afstand - b.afstand);
    for (let i = 0; i < n; i++) {
      if (kandidaten[i]) voorstel.push({ ...kandidaten[i], afstand: Number.isFinite(kandidaten[i].afstand) ? Math.round(kandidaten[i].afstand) : null,
        eta: Number.isFinite(kandidaten[i].afstand) ? Math.max(1, Math.round(kandidaten[i].afstand / 22 / 60 * 1.35)) : null });
      else voorstel.push({ id: null, dienst, tekort: true });
    }
  }
  return voorstel;
}

// ---------- FiveM-sync ----------
function handleSync(payload) {
  lastSync = now();
  const seen = new Set();
  for (const raw of Array.isArray(payload.players) ? payload.players : []) {
    const id = s(raw.id, 80);
    if (!id) continue;
    seen.add(id);
    const prev = players.get(id) || { statusSince: now() };
    let status = config.statussen[raw.status] ? raw.status : 'BS';
    const pend = pendingStatus.get(id);
    if (pend) {
      if (pend.until < now() || pend.status === status) pendingStatus.delete(id);
      else status = pend.status;
    }
    const p = {
      ...prev, id, src: Number(raw.src) || null, name: s(raw.name, 64),
      x: num(raw.x), y: num(raw.y), z: num(raw.z), heading: num(raw.heading), speed: num(raw.speed),
      street: s(raw.street, 120), zone: s(raw.zone, 80), vehicle: s(raw.vehicle, 40), siren: !!raw.siren,
      onDuty: !!raw.onDuty, callsign: s(raw.callsign, 20), dienst: config.diensten[raw.dienst] ? raw.dienst : null,
      unitType: s(raw.unitType, 40), status, userId: prev.userId, lastSeen: now(), radio: s(raw.radio, 30) || null
    };
    if (prev.status !== status) {
      p.statusSince = now();
      // Statuswijziging vanuit het spel die via de sync binnenkomt: vastleggen op de melding
      if (prev.onDuty && p.onDuty && prev.status) {
        const incId = activeIncidentOfUnit(id);
        if (incId) {
          addLog(incId, 'Systeem', `${p.callsign} status ${status} — ${config.statussen[status].naam}`, 'status');
          players.set(id, p);
          broadcastIncident(incId);
        }
      }
    }
    if (!!p.onDuty !== !!prev.onDuty) emitToUnit(id, 'citygis:update', { reden: 'ingame' });
    if (!p.onDuty && prev.onDuty) {
      // Uit dienst: ontkoppel lopende melding
      const inc = activeIncidentOfUnit(id);
      if (inc) releaseUnit(inc, id, 'Systeem (uit dienst)');
    }
    players.set(id, p);
  }
  for (const id of [...players.keys()]) {
    if (!seen.has(id)) {
      const inc = activeIncidentOfUnit(id);
      if (inc) releaseUnit(inc, id, 'Systeem (speler offline)');
      players.delete(id);
    }
  }
  emitUnits();
  return queue.splice(0, queue.length);
}

function emitUnits() {
  if (!io) return;
  const full = mapPlayers(true);
  io.to('gms').emit('units', { units: unitsList(), fivemOnline: fivemOnline() });
  io.to('map-full').emit('map:players', full);
  io.to('map-units').emit('map:players', full.filter(p => p.onDuty));
}

function broadcastIncident(id) {
  if (!io) return;
  io.to('gms').emit('incident', incidentFull(id));
  io.to('gms').emit('incidents', incidentsOverview());
  io.to('map-full').emit('map:incidents', mapIncidents());
  io.to('map-units').emit('map:incidents', mapIncidents());
}
function mapIncidents() {
  return incidentsOverview().filter(i => i.x != null && i.status !== 'nieuw')
    .map(i => ({ id: i.id, nr: i.nr, prio: i.prio, prioTekst: i.prioTekst, grip: i.grip, gripLabel: i.gripLabel, naam: i.classificatieNaam,
      x: i.x, y: i.y, adres: i.adres, units: i.units.map(u => u.unit_id), diensten: [...new Set(i.units.map(u => u.dienst))],
      inzet: Object.keys(classificatie(i.classification).inzet || {}) }));
}

function emitDispatchers() {
  if (io) io.to('gms').emit('centralisten', [...dispatchers.values()]);
}

function s(v, max) { return v == null ? '' : String(v).slice(0, max); }
function num(v) { const n = Number(v); return v === null || v === '' || v === undefined || !Number.isFinite(n) ? null : Math.round(n * 100) / 100; }

// ---------- CityGIS-koppeling ----------
function userIdVanUnit(unitId) {
  if (!unitId) return null;
  return db.prepare('SELECT id FROM users WHERE fivem_license = ?').get(unitId)?.id || null;
}
function emitToUser(userId, event, data) { if (io && userId) io.to('user:' + userId).emit(event, data); }
function emitToUnit(unitId, event, data) { emitToUser(userIdVanUnit(unitId), event, data); }

// ---------- inmelden / roepnummers ----------
function actieveShift(userId) {
  return db.prepare(`SELECT * FROM shifts WHERE user_id = ? AND status IN ('aangevraagd','actief') ORDER BY id DESC LIMIT 1`).get(userId) || null;
}
function roepnummerVoorstel(dienst) {
  const patroon = config.diensten[dienst]?.roepnummer;
  if (!patroon) return '';
  const bezet = new Set(db.prepare(`SELECT roepnummer FROM shifts WHERE status = 'actief'`).all().map(r => r.roepnummer));
  const n = (patroon.match(/#/g) || []).length;
  for (let i = 1; i < 10 ** n; i++) {
    const kandidaat = patroon.replace(/#+/, String(i).padStart(n, '0'));
    if (!bezet.has(kandidaat)) return kandidaat;
  }
  return patroon.replace(/#/g, '0');
}
function aanvragen() {
  return db.prepare(`SELECT s.*, u.display_name, u.rang, u.specialisaties FROM shifts s JOIN users u ON u.id = s.user_id
    WHERE s.status = 'aangevraagd' ORDER BY s.requested_at`).all()
    .map(a => ({ ...a, specialisaties: JSON.parse(a.specialisaties || '[]'), voorstel: roepnummerVoorstel(a.dienst) }));
}
function emitAanvragen() { if (io) io.to('gms').emit('aanvragen', aanvragen()); }

// ---------- berichten van eenheden aan de meldkamer ----------
const eenheidBerichten = [];
let berichtId = 0;
function eenheidBericht(b) {
  const item = { id: ++berichtId, ts: now(), ...b };
  eenheidBerichten.unshift(item);
  eenheidBerichten.splice(50);
  if (io) io.to('gms').emit('eenheidberichten', eenheidBerichten);
  return item;
}
function berichtAfhandelen(id) {
  const i = eenheidBerichten.findIndex(b => b.id === Number(id));
  if (i >= 0) eenheidBerichten.splice(i, 1);
  if (io) io.to('gms').emit('eenheidberichten', eenheidBerichten);
}

module.exports = {
  players, queue, dispatchers, setIo, fivemOnline, unitsList, mapPlayers, mapIncidents,
  incidentFull, incidentsOverview, createIncident, updateIncident, closeIncident, reopenIncident,
  assignUnit, releaseUnit, setUnitStatus, addLog, sendNotepadToUnits, inzetvoorstel, handleSync,
  broadcastIncident, emitDispatchers, emitUnits, activeIncidentOfUnit, classificatie, incidentForUnit,
  emitToUser, emitToUnit, userIdVanUnit, actieveShift, roepnummerVoorstel, aanvragen, emitAanvragen,
  eenheidBerichten, eenheidBericht, berichtAfhandelen, prioVoorDienst, gripLabel, prioTekst, postcodeBij
};
