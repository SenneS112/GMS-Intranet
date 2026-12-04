// Portofoon-interface (NUI). Praat met client.lua/portofoon_client.lua via postMessage en NUI-callbacks.
const $ = s => document.querySelector(s);
const res = typeof GetParentResourceName === 'function' ? GetParentResourceName() : 'gms_koppeling';
const S = {
  aan: false, open: false, groepen: [], groep: null, kies: null, status: null, statusNaam: '', callsign: '—',
  statusNummers: {}, statusNamen: {}, volume: 6, nood: false, ingelogd: false
};

function stuur(actie, waarde) {
  fetch(`https://${res}/portofoon`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ actie, waarde }) }).catch(() => {});
}

// ---------- geluid (TETRA-achtige piepjes) ----------
let ctx = null;
function toon(freq, dur, start = 0, vol = 0.06, type = 'square') {
  try {
    ctx = ctx || new AudioContext();
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = freq; g.gain.value = vol * (S.volume / 6);
    o.connect(g); g.connect(ctx.destination);
    const t = ctx.currentTime + start; o.start(t); o.stop(t + dur);
  } catch { /* geen audio */ }
}
const geluid = {
  toets: () => toon(1400, 0.03, 0, 0.03),
  ok: () => { toon(880, 0.07); toon(1320, 0.09, 0.09); },
  fout: () => { toon(400, 0.12); toon(300, 0.15, 0.14); },
  zenden: () => { toon(1800, 0.05); toon(2300, 0.06, 0.06); },
  groep: () => { toon(1000, 0.06); toon(1000, 0.06, 0.1); },
  melding: () => { for (let i = 0; i < 3; i++) { toon(1250, 0.12, i * 0.22); toon(950, 0.1, i * 0.22 + 0.12); } },
  nood: () => { for (let i = 0; i < 8; i++) toon(i % 2 ? 750 : 1150, 0.18, i * 0.2, 0.08, 'sawtooth'); }
};

// ---------- toetsenbord ----------
const toetsen = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];
function bouwKeypad() {
  $('#keypad').innerHTML = toetsen.map(k => {
    const st = S.statusNummers[k];
    const kort = { SPRAAK: 'SPR', PRIO: 'PRIO', NOOD: 'NOOD' };
    const label = st ? (kort[st] || st) : (k === '*' ? 'SPR' : k === '#' ? 'PRIO' : '');
    return `<button data-toets="${k}">${k}${label ? `<small>${label}</small>` : ''}</button>`;
  }).join('');
}
let noodToets = 0;
function noodoproep() { stuur('nood'); S.nood = true; geluid.nood(); regel('NOODOPROEP VERZONDEN', 'tx', 8000); render(); }
function toets(k) {
  if (!S.aan) return;
  geluid.toets();
  const st = S.statusNummers[k];
  if (st === 'SPRAAK') return spraak('spraak');
  if (st === 'PRIO') return spraak('prio-spraak');
  if (st === 'NOOD') {
    // Noodknop via toets 0: twee keer drukken binnen 2 seconden
    if (Date.now() - noodToets < 2000) { noodToets = 0; return noodoproep(); }
    noodToets = Date.now(); regel('Nogmaals 0 = NOODOPROEP', 'tx', 2000); return;
  }
  if (st) { stuur('status', st); regel(`Status ${k} (${st}) verzonden…`, 'info'); return; }
  if (k === '*') return spraak('spraak');
  if (k === '#') return spraak('prio-spraak');
}
function spraak(soort) {
  if (!S.aan) return;
  stuur('spraak', soort);
  regel(soort === 'prio-spraak' ? 'PRIO spraakaanvraag verzonden' : 'Spraakaanvraag verzonden', 'info');
  geluid.ok();
}

// ---------- gespreksgroepen ----------
function groepIndex(id) { return S.groepen.findIndex(g => g.id === id); }
function kiesStap(stap) {
  if (!S.aan || !S.groepen.length) return;
  const basis = S.kies ?? groepIndex(S.groep);
  S.kies = (Math.max(0, basis) + stap + S.groepen.length) % S.groepen.length;
  geluid.toets(); render();
}
function bevestigGroep() {
  if (S.kies == null) return;
  const g = S.groepen[S.kies]; S.kies = null;
  if (g && g.id !== S.groep) { stuur('groep', g.id); regel(`Verbinden met ${g.id}…`, 'info'); }
  render();
}
function draaiKnop(e, stap) {
  if (!S.aan || !S.groepen.length) return;
  const r = e.currentTarget.getBoundingClientRect();
  const richting = e.clientX < r.left + r.width / 2 ? -1 : 1;
  if (stap === 'groep') { kiesStap(richting); bevestigGroep(); }
  else { S.volume = Math.min(10, Math.max(1, S.volume + richting)); stuur('volume', S.volume); geluid.toets(); toonVolume(); }
}

// ---------- weergave ----------
let regelTimer = null, volTimer = null;
function regel(tekst, soort = '', duur = 3500) {
  const el = $('#d-regel'); el.textContent = tekst; el.className = 'd-regel ' + soort;
  clearTimeout(regelTimer);
  if (duur) regelTimer = setTimeout(() => { el.textContent = ''; el.className = 'd-regel'; }, duur);
}
function toonVolume() {
  $('#d-volume').textContent = `VOL ${'▮'.repeat(S.volume)}${'▯'.repeat(10 - S.volume)}`;
  clearTimeout(volTimer); volTimer = setTimeout(() => { $('#d-volume').textContent = ''; }, 2000);
}
function render() {
  const g = S.groepen.find(x => x.id === S.groep);
  const k = S.kies != null ? S.groepen[S.kies] : null;
  $('#display').classList.toggle('uit', !S.aan && S.ingelogd);
  $('#display').classList.toggle('nood', S.nood);
  $('#d-groep').textContent = !S.ingelogd ? 'NIET INGELOGD' : (k ? k.id : (g ? g.id : 'GEEN GROEP'));
  $('#d-groep').classList.toggle('kies', !!k);
  $('#d-groepnaam').textContent = !S.ingelogd ? 'Meld je in via CityGIS en typ /inloggen <roepnummer>' : (k ? `${k.naam}  — OK om te koppelen` : (g ? g.naam : 'Kies een gespreksgroep'));
  $('#d-rn').textContent = S.callsign || '—';
  $('#d-status').textContent = S.status ? `${S.status} ${S.statusNaam}` : '—';
  $('#mini').classList.toggle('verborgen', S.open || !S.aan || !S.ingelogd);
  $('#mini').classList.toggle('nood', S.nood);
  $('#mini-groep').textContent = g ? g.id : '—';
  $('#mini-info').textContent = `${S.callsign || ''} · ${S.status || '—'}${g ? ' · ' + g.naam : ''}`;
  $('#porto').classList.toggle('verborgen', !S.open);
}
const klok = () => { $('#d-klok').textContent = new Date().toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }); };
setInterval(klok, 1000); klok();

function zetLed(soort) {
  for (const el of [$('#led'), $('#mini-led')]) { el.classList.remove('tx', 'rx'); if (soort) el.classList.add(soort); }
}

// ---------- noodknop: 1 seconde ingedrukt houden ----------
let noodTimer = null;
$('#noodknop').addEventListener('mousedown', () => {
  if (!S.aan) return;
  $('#noodknop').classList.add('laden');
  noodTimer = setTimeout(() => { $('#noodknop').classList.remove('laden'); noodoproep(); }, 1000);
});
for (const ev of ['mouseup', 'mouseleave']) $('#noodknop').addEventListener(ev, () => { clearTimeout(noodTimer); $('#noodknop').classList.remove('laden'); });

// Aan/uit: rode toets 1 seconde ingedrukt houden
let aanTimer = null;
document.addEventListener('mousedown', e => {
  const b = e.target.closest('[data-actie="aanuit"]'); if (!b) return;
  aanTimer = setTimeout(() => { stuur('aanuit', !S.aan); }, 900);
});
document.addEventListener('mouseup', () => clearTimeout(aanTimer));

// ---------- klikken ----------
document.addEventListener('click', e => {
  const t = e.target.closest('[data-toets]'); if (t) return toets(t.dataset.toets);
  const a = e.target.closest('[data-actie]'); if (!a) return;
  const actie = a.dataset.actie;
  if (actie === 'op') kiesStap(-1);
  else if (actie === 'neer') kiesStap(1);
  else if (actie === 'ok' || actie === 'groep') { if (S.kies != null) bevestigGroep(); else if (actie === 'groep') kiesStap(1); }
  else if (actie === 'spraak') spraak('spraak');
});
$('#knop-kanaal').addEventListener('click', e => draaiKnop(e, 'groep'));
$('#knop-volume').addEventListener('click', e => draaiKnop(e, 'volume'));

document.addEventListener('keydown', e => {
  if (mdtOpen) { if (e.key === 'Escape' || e.key === 'F9') meldStuur('sluit'); return; }
  if (!S.open) return;
  if (e.key === 'Escape' || e.key === 'F10' || e.key === 'Backspace') { stuur('sluit'); return; }
  if (toetsen.includes(e.key)) return toets(e.key);
  if (e.key === 'ArrowUp') kiesStap(-1);
  if (e.key === 'ArrowDown') kiesStap(1);
  if (e.key === 'Enter') bevestigGroep();
});

// ---------- meldingenscherm en pop-up ----------
let mdtOpen = false, popupTimer = null;
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const prioKleur = (prio, label) => label === 'P1 zonder' ? '#a3122a' : prio === 1 ? '#d42020' : prio === 2 ? '#e07800' : '#b59300';
function meldStuur(actie, extra = {}) {
  fetch(`https://${res}/meldingen`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ actie, ...extra }) }).catch(() => {});
}
$('#mdt-sluit').onclick = () => meldStuur('sluit');
$('#mdt-ververs').onclick = () => meldStuur('ververs');
function tijd(ts) { return new Date(ts).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }); }
function renderMeldingen(d) {
  const el = $('#mdt-lijst');
  if (!d || !d.ok) { el.innerHTML = `<div class="mdt-leeg">${esc(d?.error || 'Geen gegevens.')}</div>`; return; }
  $('#mdt-dienst').textContent = `${d.meldingen.length} open melding${d.meldingen.length === 1 ? '' : 'en'}`;
  el.innerHTML = d.meldingen.length ? d.meldingen.map(m => `<div class="mk ${m.eigen ? 'eigen' : ''}" style="--pk:${prioKleur(m.prio, m.prioLabel)}">
      <div class="mk-kop"><span class="mk-prio">${esc(m.prioLabel)}${m.signalen ? ' 🚨' : ''}</span>
        <span>${m.eigen ? '<span class="mk-badge">JOUW MELDING</span> ' : ''}${m.grip ? `<span class="mk-grip">${esc(m.grip)}</span> ` : ''}<span class="mk-nr">${esc(m.nr)} · ${tijd(m.tijd)}</span></span></div>
      <div class="mk-titel">${esc(m.classificatie)}</div>
      <div class="mk-adres">${m.postcode ? `<b>${esc(m.postcode)}</b> · ` : ''}${esc(m.adres)}</div>
      ${m.notities.length ? `<div class="mk-notities">${m.notities.map(n => `<div>${esc(n)}</div>`).join('')}</div>` : ''}
      <div class="mk-voet"><span>${m.eenheden.length ? esc(m.eenheden.join(', ')) : 'nog geen eenheden'}</span>
        ${m.x != null ? `<button data-route="${m.id}">Route</button>` : ''}</div></div>`).join('')
    : '<div class="mdt-leeg">Geen open meldingen voor jouw dienst. ✓</div>';
  el.querySelectorAll('[data-route]').forEach(b => b.onclick = () => {
    const m = d.meldingen.find(x => String(x.id) === b.dataset.route);
    if (m) { meldStuur('route', { x: m.x, y: m.y, nr: m.nr }); geluid.ok(); }
  });
}
function toonPopup(m, update, duur) {
  const el = $('#popup');
  el.style.setProperty('--pk', prioKleur(m.prio, m.prioLabel));
  el.innerHTML = `<div class="p-kop"><span>${update ? 'Melding bijgewerkt' : 'Nieuwe melding'} · ${esc(m.nr)}</span><span>F9 = overzicht</span></div>
    <div class="p-titel"><span class="p-prio">${esc(m.prioLabel || '')}</span>${esc(m.classificatie || '')}</div>
    <div class="p-adres">${esc(m.adres || '')}</div>
    ${m.grip ? `<span class="p-grip">${esc(m.grip)}</span>` : ''}
    ${(m.kladblok || []).length ? `<div class="p-notities">${m.kladblok.slice(-3).map(n => `<div>${esc(n)}</div>`).join('')}</div>` : ''}
    ${(m.eenheden || []).length ? `<div class="p-eh">${esc(m.eenheden.join(' · '))}</div>` : ''}`;
  el.classList.remove('verborgen');
  clearTimeout(popupTimer);
  popupTimer = setTimeout(() => el.classList.add('verborgen'), (duur || 12) * 1000);
}

// ---------- berichten van de game ----------
window.addEventListener('message', ({ data: m }) => {
  if (!m || !m.type) return;
  switch (m.type) {
    case 'staat': {
      const oudGroep = S.groep;
      Object.assign(S, m.staat);
      if (m.staat.statusNummers) bouwKeypad();
      if (m.staat.schaal) document.documentElement.style.setProperty('--schaal', m.staat.schaal);
      if (oudGroep !== S.groep && S.groep) { geluid.groep(); regel(m.door ? `Gekoppeld door ${m.door}` : `Verbonden: ${S.groep}`, 'info'); }
      render(); break;
    }
    case 'open': S.open = m.open; if (m.open) S.kies = null; render(); break;
    case 'tx': zetLed(m.aan ? 'tx' : null); if (m.aan) { geluid.zenden(); regel('ZENDEN', 'tx', 0); } else regel('', '', 1); break;
    case 'rx': zetLed(m.aan ? 'rx' : null); if (m.aan) regel(`◀ ${m.naam}`, 'rx', 0); else regel('', '', 1); break;
    case 'status': S.status = m.status; S.statusNaam = m.naam; geluid.ok(); regel(`Status ${m.status} bevestigd`, 'info'); render(); break;
    case 'info': regel(m.tekst, 'info', m.duur || 4000); if (m.geluid) geluid[m.geluid]?.(); break;
    case 'melding': geluid.melding(); regel(m.tekst, 'info', 10000); break;
    case 'noodalarm': geluid.nood(); regel(`NOOD ${m.callsign}`, 'tx', 12000); break;
    case 'nooduit': S.nood = false; render(); break;
    case 'meldingenOpen': mdtOpen = m.open; $('#mdt').classList.toggle('verborgen', !m.open); if (m.open) $('#mdt-lijst').innerHTML = '<div class="mdt-leeg">Laden…</div>'; break;
    case 'meldingenLijst': renderMeldingen(m.data); break;
    case 'popup': toonPopup(m.melding, m.update, m.duur); break;
  }
});

bouwKeypad();
render();
