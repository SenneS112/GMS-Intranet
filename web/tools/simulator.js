'use strict';
// Simuleert een FiveM-server: eenheden rijden rond, reageren op koppelingen en gaan automatisch ter plaatse.
// Gebruik: node tools/simulator.js   (website moet draaien; leest de API-sleutel uit config.json)
const path = require('node:path');
const config = require(path.join(__dirname, '..', 'config.json'));
const BASE = process.env.GMS_URL || `http://127.0.0.1:${config.port}`;
const KEY = config.fivemApiKey;

const straten = ['Vespucci Blvd', 'San Andreas Ave', 'Alta St', 'Power St', 'Strawberry Ave', 'Elgin Ave', 'Sinner St', 'Mirror Park Blvd', 'Grove St', 'Route 68'];
const zones = ['Pillbox Hill', 'Mission Row', 'Downtown Vinewood', 'Little Seoul', 'Mirror Park', 'Strawberry', 'Sandy Shores'];
const eenheden = [
  ['17-101', 'politie', 'POLICE', 420, -990], ['17-102', 'politie', 'POLICE2', 380, -1000], ['17-201', 'politie', 'POLICEB', 120, -700],
  ['17-310', 'politie', 'POLICE3', 1850, 3690],
  ['17-701', 'ambulance', 'AMBULAN', 300, -590], ['17-702', 'ambulance', 'AMBULAN', 1830, 3680],
  ['17-4531', 'brandweer', 'FIRETRUK', 210, -1640], ['17-4532', 'brandweer', 'FIRETRUK', 1690, 3585],
  ['WI-01', 'rws', 'TOWTRUCK', -200, -1200], ['HH-01', 'handhaving', 'POLICE4', 150, -300], ['KM-01', 'kmar', 'FBI2', -1030, -2700]
].map(([cs, d, veh, x, y], i) => ({ id: `license:sim${i}`, src: i + 1, name: `Sim ${cs}`, callsign: cs, dienst: d, vehicle: veh,
  x, y, z: 30, heading: 0, status: 'BS', onDuty: true, doel: null, unitType: null,
  radio: { politie: 'LN-POL-01', brandweer: 'LN-BRW-01', ambulance: 'LN-AMB-01', handhaving: 'LN-HH-01', rws: 'LN-RWS-01', kmar: 'LN-KMR-01' }[d] }));
const burgers = Array.from({ length: 12 }, (_, i) => ({ id: `license:civ${i}`, src: 100 + i, name: `Burger_${i + 1}`,
  x: -1500 + Math.random() * 3500, y: -2000 + Math.random() * 3500, z: 30, heading: Math.random() * 360, onDuty: false }));
const typen = { POLICE: 'Incidentafhandeling', POLICE2: 'Incidentafhandeling', POLICE3: 'Incidentafhandeling', POLICEB: 'Motorrijder', AMBULAN: 'Ambulance (A-rit)', FIRETRUK: 'Tankautospuit (TS)', TOWTRUCK: 'Weginspecteur', POLICE4: 'Surveillance BOA', FBI2: 'Patrouille KMar' };

async function post(p, body) {
  const r = await fetch(BASE + '/api/fivem' + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': KEY }, body: JSON.stringify(body) });
  return r.json();
}

function stap(u, dt) {
  if (u.doel && ['AR', 'VV'].includes(u.status)) {
    const dx = u.doel.x - u.x, dy = u.doel.y - u.y, d = Math.hypot(dx, dy);
    const v = 28 * dt; // ~100 km/u
    if (d > v) { u.x += dx / d * v; u.y += dy / d * v; }
    else { u.x = u.doel.x; u.y = u.doel.y; }
    u.heading = (Math.atan2(-dx, dy) * 180 / Math.PI + 360) % 360;
    u.siren = u.status === 'AR' && u.prio === 1;
    if (u.status === 'AR' && d < 40) { u.status = 'TP'; u.siren = false; post('/status', { id: u.id, status: 'TP', callsign: u.callsign }); }
  } else {
    u.heading = (u.heading + (Math.random() - .5) * 20 + 360) % 360;
    const r = u.heading * Math.PI / 180, v = (u.onDuty ? 8 : 4) * dt;
    u.x += -Math.sin(r) * v; u.y += Math.cos(r) * v;
    u.siren = false;
  }
  u.street = straten[Math.abs(Math.floor((u.x + u.y) / 400)) % straten.length];
  u.zone = zones[Math.abs(Math.floor((u.x - u.y) / 900)) % zones.length];
}

// Optioneel: een "echte" speler nabootsen die met een gekoppeld account inlogt (zoals /inloggen in-game).
// Gebruik: SIM_LICENSE=license:xyz node tools/simulator.js
if (process.env.SIM_LICENSE) {
  const echt = { id: process.env.SIM_LICENSE, src: 999, name: 'Testspeler', x: 440, y: -980, z: 30, heading: 90, onDuty: false, status: 'BS' };
  eenheden.push(echt);
  setInterval(async () => {
    if (echt.onDuty) return;
    const r = await post('/dienst', { license: echt.id }).catch(() => null);
    if (r?.ok) { Object.assign(echt, { onDuty: true, callsign: r.callsign, dienst: r.dienst, functie: r.functie }); console.log(`Testspeler ingelogd als ${r.callsign}`); }
  }, 3000);
}

async function tick() {
  for (const u of [...eenheden, ...burgers]) stap(u, 2);
  const players = [...eenheden, ...burgers].map(u => ({ ...u, unitType: u.onDuty ? (u.functie || typen[u.vehicle]) : null, dienst: u.onDuty ? u.dienst : null }));
  try {
    const res = await post('/sync', { players });
    for (const ev of res.events || []) {
      const u = eenheden.find(x => x.id === ev.target);
      if (!u) continue;
      if (ev.type === 'assign') { u.doel = { x: ev.incident.x, y: ev.incident.y }; u.prio = ev.incident.prio; console.log(`[${u.callsign}] gekoppeld aan ${ev.incident.nr} ${ev.incident.classificatie}`); }
      if (ev.type === 'release') { u.doel = null; console.log(`[${u.callsign}] ontkoppeld van ${ev.nr}`); }
      if (ev.type === 'status') { u.status = ev.status; }
      if (ev.type === 'radio') { u.radio = ev.groep; console.log(`[${u.callsign}] portofoon gekoppeld aan ${ev.groep}`); }
      if (ev.type === 'logout') { u.onDuty = false; u.doel = null; console.log(`[${u.callsign}] uitgelogd`); }
      if (ev.type === 'notepad' || ev.type === 'message') console.log(`[${u.callsign}] bericht: ${ev.text}`);
    }
  } catch (e) { console.log('Website niet bereikbaar:', e.message); }
}

const voorbeelden = [
  ['Er staat rook uit het raam van de woning naast mij', 'Strawberry Ave', 'Strawberry', 60, -1520],
  ['Aanrijding tussen twee auto’s, één persoon is gewond', 'Vespucci Blvd', 'Pillbox Hill', 250, -850],
  ['Er wordt ingebroken bij de buren, ik zie twee mannen', 'Mirror Park Blvd', 'Mirror Park', 1150, -640],
  ['Mijn opa is onwel geworden en reageert slecht', 'Alta St', 'Downtown Vinewood', 280, -180]
];
let n = 0;
async function nep112() {
  const [text, street, zone, x, y] = voorbeelden[n++ % voorbeelden.length];
  const b = burgers[n % burgers.length];
  const r = await post('/112', { text, name: b.name, street, zone, x, y, z: 30 }).catch(() => null);
  if (r?.ok) console.log(`112-melding ${r.nr}: ${text}`);
}

console.log(`Simulator verbonden met ${BASE} — ${eenheden.length} eenheden, ${burgers.length} burgers.`);
setInterval(tick, 2000); tick();
setTimeout(nep112, 4000);
setInterval(nep112, Number(process.env.SIM_112_INTERVAL || 90000));
