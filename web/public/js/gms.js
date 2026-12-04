// GMS — meldkamerclient
(async () => {
  const E = App.esc;
  const $ = s => document.querySelector(s);
  try { await App.loadMeta(); } catch { location.href = '/'; return; }
  if (!App.meta.user) { location.href = '/'; return; }
  if (!App.can('gms')) { document.body.innerHTML = '<div class="leeg-detail"><div><h2>Geen toegang</h2><p>Je hebt de rol Centralist nodig voor het GMS.</p><a href="/intranet">Terug naar intranet</a></div></div>'; return; }
  const me = App.meta.user;
  const S = App.meta.statussen;
  $('#wie').textContent = `${me.displayName}${me.rang ? ' · ' + me.rang : ''}`;

  const state = { aanvragen: [], berichten: [], bekendAanvraag: new Set(), bekendBericht: new Set(), eersteAanvraag: true, eersteBericht: true,
    incidents: [], units: [], selected: null, detail: null, draft: null, pick: false, geluid: true, filter: '', bekend112: new Set(), eersteLading: true };

  // ---------- kaart ----------
  const mapSettings = await App.api('/kaart/instellingen');
  const gis = GameMap.create($('#gis'), mapSettings, {
    civLabels: false,
    onIncidentClick: i => select(i.id),
    onPlayerClick: p => {
      if (!p.onDuty) return;
      const inc = state.detail;
      const koppelbaar = inc && inc.status !== 'gesloten' && !inc.units.some(u => u.unit_id === p.id && !u.released_at);
      L.popup({ offset: [0, -6] }).setLatLng([p.y, p.x]).setContent(`<b>${E(p.name)}</b> — ${E(S[p.status]?.naam || p.status)}<br>${E(App.dienstNaam(p.dienst))}${p.unitType ? ' · ' + E(p.unitType) : ''}
        ${koppelbaar ? `<br><button class="mini-btn blauw" style="margin-top:6px" onclick="window.__koppel('${E(p.id)}')">Koppel aan ${E(inc.nr)}</button>` : ''}`).openOn(gis.map);
    }
  });
  window.__koppel = id => { gis.map.closePopup(); koppel(id); };
  gis.map.on('click', e => {
    if (!state.pick) return;
    const x = Math.round(e.latlng.lng), y = Math.round(e.latlng.lat);
    state.pick = false; document.body.classList.remove('kies-modus');
    setFormLocatie(x, y);
  });
  gis.map.on('contextmenu', e => nieuweMelding({ x: Math.round(e.latlng.lng), y: Math.round(e.latlng.lat) }));

  // ---------- socket ----------
  const socket = io({ transports: ['websocket', 'polling'] });
  socket.on('connect', () => { socket.emit('join', 'gms'); $('#verbinding-weg').classList.remove('toon'); if (state.selected) laadDetail(state.selected); });
  socket.on('disconnect', () => $('#verbinding-weg').classList.add('toon'));
  socket.on('connect_error', () => $('#verbinding-weg').classList.add('toon'));
  socket.on('fout', m => App.toast(m, 'fout'));
  socket.on('incidents', list => {
    // Geluid bij nieuwe 112-melding
    for (const i of list) if (i.status === 'nieuw' && !state.bekend112.has(i.id)) {
      state.bekend112.add(i.id);
      if (!state.eersteLading) { if (state.geluid) App.beep(i.source === 'noodknop' ? 1200 : 880, .15, i.source === 'noodknop' ? 5 : 3); App.toast(`Nieuwe 112-melding: ${i.classificatieNaam} — ${i.adres}`, 'let'); }
    }
    for (const i of list) if (i.source === 'noodknop' && !state.bekend112.has('n' + i.id)) {
      state.bekend112.add('n' + i.id);
      if (!state.eersteLading) { if (state.geluid) App.beep(1200, .12, 6); App.toast(`NOODKNOP — ${i.adres}`, 'fout'); }
    }
    state.eersteLading = false;
    state.incidents = list;
    renderIncidents();
  });
  socket.on('incident', inc => {
    if (inc && inc.id === state.selected) { state.detail = inc; updateDetail(); }
  });
  socket.on('units', d => { state.units = d.units; $('#fivem-lamp').classList.toggle('aan', d.fivemOnline); renderUnits(); renderGespreksgroepen(); if (state.detail) updateDetail(); });
  socket.on('centralisten', list => {
    const uniek = [...new Map(list.map(c => [c.userId, c])).values()];
    $('#n-centralisten').textContent = uniek.length;
    $('#centralisten').innerHTML = uniek.map(c => `<div class="centralist"><span class="lamp aan"></span><b>${E(c.name)}</b>${c.rang ? `<span class="hint">${E(c.rang)}</span>` : ''}
      <span class="hint" style="margin-left:auto">sinds ${App.fmtTime(c.since)}</span></div>`).join('');
  });
  socket.on('aanvragen', list => {
    for (const a of list) if (!state.bekendAanvraag.has(a.id)) {
      state.bekendAanvraag.add(a.id);
      if (!state.eersteAanvraag) { if (state.geluid) App.beep(660, .12, 2); App.toast(`Roepnummer aangevraagd: ${a.display_name} (${App.dienstNaam(a.dienst)})`, 'let'); }
    }
    state.eersteAanvraag = false;
    state.aanvragen = list; renderInbox(); alarmAanvragen();
  });
  socket.on('eenheidberichten', list => {
    for (const b of list) if (!state.bekendBericht.has(b.id)) {
      state.bekendBericht.add(b.id);
      if (!state.eersteBericht && state.geluid) App.beep(b.soort === 'prio-spraak' || b.soort === 'noodknop' ? 1300 : 990, .1, b.soort === 'prio-spraak' ? 4 : 1);
    }
    state.eersteBericht = false;
    state.berichten = list; renderInbox();
  });
  socket.on('map:players', list => gis.setPlayers(list));
  socket.on('map:incidents', list => gis.setIncidents(list));

  // ---------- lijsten ----------
  const sinds = ts => { const m = Math.floor((Date.now() - ts) / 60000); return m < 60 ? `${m}m` : `${Math.floor(m / 60)}u${String(m % 60).padStart(2, '0')}`; };
  function renderIncidents() {
    const lopend = state.incidents.filter(i => i.status === 'actief');
    const open = state.incidents.filter(i => i.status === 'open');
    const nieuw = state.incidents.filter(i => i.status === 'nieuw');
    $('#n-lopend').textContent = lopend.length; $('#n-open').textContent = open.length; $('#n-nieuw').textContent = nieuw.length;
    const sel = i => i.id === state.selected ? 'sel' : '';
    $('#t-lopend').innerHTML = lopend.map(i => `<tr class="klik p${i.prio} ${sel(i)}" data-id="${i.id}"><td>${E(i.nr)}${i.grip ? ` <span class="grip-mini">${E(i.gripLabel)}</span>` : ''}</td><td>${E(i.prioTekst)}</td><td>${E(i.classificatieNaam)}</td>
      <td title="${E(i.adres)}">${E(i.street || i.adres)}</td><td>${i.units.length}</td><td>${App.fmtTime(i.created_at)}</td></tr>`).join('') || `<tr><td colspan="6" class="leeg-rij">Geen lopende incidenten</td></tr>`;
    $('#t-open').innerHTML = open.map(i => `<tr class="klik p${i.prio} ${sel(i)}" data-id="${i.id}"><td>${E(i.nr)}</td><td>${E(i.prioTekst)}</td><td>${E(i.classificatieNaam)}</td>
      <td title="${E(i.adres)}">${E(i.street || i.adres)}</td><td>${App.fmtTime(i.created_at)}</td></tr>`).join('') || `<tr><td colspan="5" class="leeg-rij">Geen openstaande incidenten</td></tr>`;
    $('#t-nieuw').innerHTML = nieuw.map(i => `<tr class="klik nieuw ${Date.now() - i.created_at < 60000 ? 'knipper' : ''} ${sel(i)}" data-id="${i.id}"><td>${App.fmtTime(i.created_at)}</td>
      <td>${E(i.source === 'noodknop' ? 'NOODKNOP' : '112')}</td><td title="${E(i.adres)}">${E(i.street || i.adres)}</td>
      <td><button class="mini-btn blauw" data-aannemen="${i.id}">Aannemen</button></td></tr>`).join('') || `<tr><td colspan="4" class="leeg-rij">Geen actieve oproepen</td></tr>`;
    document.querySelectorAll('tr[data-id]').forEach(tr => tr.onclick = e => { if (!e.target.dataset.aannemen) select(Number(tr.dataset.id)); });
    document.querySelectorAll('[data-aannemen]').forEach(b => b.onclick = async e => {
      e.stopPropagation();
      const id = Number(b.dataset.aannemen);
      await post(`/gms/incidenten/${id}`, { accept: true });
      select(id);
    });
  }

  const dienstSel = $('#filter-dienst');
  dienstSel.innerHTML += Object.entries(App.meta.diensten).filter(([k]) => k !== 'meldkamer').map(([k, v]) => `<option value="${k}">${E(v.naam)}</option>`).join('');
  dienstSel.onchange = () => { state.filter = dienstSel.value; renderUnits(); };
  function renderUnits() {
    const list = state.units.filter(u => !state.filter || u.dienst === state.filter)
      .sort((a, b) => (a.dienst || '').localeCompare(b.dienst || '') || a.callsign.localeCompare(b.callsign, 'nl', { numeric: true }));
    $('#n-eenheden').textContent = list.length;
    const inc = state.detail && state.detail.status !== 'gesloten' ? state.detail : null;
    if (document.activeElement?.classList.contains('st-select')) return; // niet verversen tijdens kiezen
    $('#t-eenheden').innerHTML = list.map(u => {
      const opDeze = inc && inc.units.some(x => x.unit_id === u.id && !x.released_at);
      if (u.offline) return `<tr class="st-off" data-unit="${E(u.id)}" title="${E(u.name)}${u.rang ? ' — ' + E(u.rang) : ''}">
        <td><span class="dienst-streep" style="--k:${App.dienstKleur(u.dienst)}"></span><b>${E(u.callsign)}</b></td>
        <td class="st">—</td><td>${sinds(u.since)}</td><td>—</td><td>${E(u.unitType || '—')}</td><td>${E(App.dienstNaam(u.dienst).split(' ')[0])}</td>
        <td><i>niet in-game ingelogd</i></td><td>—</td>
        <td style="overflow:visible"><button class="mini-btn" data-bericht="${E(u.id)}" title="Bericht naar CityGIS">✉</button>
          <button class="mini-btn" data-einde="${u.shiftId}" title="Dienst beëindigen">⏻</button></td></tr>`;
      return `<tr class="st-${u.status}" data-unit="${E(u.id)}" title="${E(u.name)}${u.rang ? ' — ' + E(u.rang) : ''}">
        <td><span class="dienst-streep" style="--k:${App.dienstKleur(u.dienst)}"></span><b>${E(u.callsign)}</b></td>
        <td class="st" title="${E(S[u.status]?.naam)}">${E(u.status)}${u.siren ? ' 🚨' : ''}</td>
        <td>${sinds(u.since)}</td>
        <td>${u.incidentNr ? `<a href="#" data-goto="${u.incidentId}" style="color:inherit;font-weight:700">${E(u.incidentNr)}</a>` : '—'}</td>
        <td>${E(u.unitType || '—')}</td><td>${E(App.dienstNaam(u.dienst).split(' ')[0])}</td>
        <td title="${E(u.street)}${u.zone ? ', ' + E(u.zone) : ''}">${u.postcode ? `<b>${E(u.postcode)}</b> ` : ''}${E(u.street || '—')}</td>
        <td style="overflow:visible"><select class="mini st-select gg-select" data-gg="${E(u.id)}" title="Gespreksgroep">${u.radio ? '' : '<option value="">— uit —</option>'}${App.meta.portofoon.gespreksgroepen.map(g => `<option value="${g.id}" ${u.radio === g.id ? 'selected' : ''}>${E(g.id)}</option>`).join('')}</select></td>
        <td style="overflow:visible">
          ${inc ? (opDeze ? `<button class="mini-btn rood" data-ontkoppel="${E(u.id)}">Ontk.</button>` : `<button class="mini-btn blauw" data-koppel="${E(u.id)}">Koppel</button>`) : ''}
          <select class="mini st-select" data-status="${E(u.id)}">${Object.keys(S).map(k => `<option ${k === u.status ? 'selected' : ''} value="${k}">${k}</option>`).join('')}</select>
          <button class="mini-btn" data-bericht="${E(u.id)}" title="Bericht sturen">✉</button>
          <button class="mini-btn" data-zoom="${E(u.id)}" title="Toon op kaart">⌖</button>
          ${u.shiftId ? `<button class="mini-btn" data-einde="${u.shiftId}" title="Dienst beëindigen">⏻</button>` : ''}</td></tr>`;
    }).join('') || `<tr><td colspan="9" class="leeg-rij">${state.units.length ? 'Geen eenheden binnen dit filter' : 'Geen eenheden in dienst'}</td></tr>`;
    const t = $('#t-eenheden');
    t.querySelectorAll('[data-koppel]').forEach(b => b.onclick = () => koppel(b.dataset.koppel));
    t.querySelectorAll('[data-ontkoppel]').forEach(b => b.onclick = () => post(`/gms/incidenten/${state.selected}/ontkoppel`, { unit: b.dataset.ontkoppel }));
    t.querySelectorAll('[data-status]').forEach(s => s.onchange = () => { post('/gms/eenheden/status', { unit: s.dataset.status, status: s.value }); s.blur(); });
    t.querySelectorAll('[data-bericht]').forEach(b => b.onclick = () => berichtModal(b.dataset.bericht));
    t.querySelectorAll('[data-gg]').forEach(sel => sel.onchange = async () => {
      const r = await post('/gms/eenheden/gespreksgroep', { unit: sel.dataset.gg, groep: sel.value });
      if (r?.ok) App.toast(`Eenheid gekoppeld aan ${sel.value}.`, 'ok');
      sel.blur();
    });
    t.querySelectorAll('[data-zoom]').forEach(b => b.onclick = () => { const u = state.units.find(x => x.id === b.dataset.zoom); if (u) gis.focus(u.x, u.y, -0.5); });
    t.querySelectorAll('[data-einde]').forEach(b => b.onclick = async () => {
      const u = state.units.find(x => String(x.shiftId) === b.dataset.einde);
      if (confirm(`Dienst van ${u?.callsign || 'deze eenheid'} beëindigen? Het roepnummer komt weer vrij.`)) post(`/gms/diensten/${b.dataset.einde}/beeindigen`, {});
    });
    t.querySelectorAll('[data-goto]').forEach(a => a.onclick = e => { e.preventDefault(); select(Number(a.dataset.goto)); });
    t.querySelectorAll('tr[data-unit]').forEach(tr => tr.ondblclick = () => { const u = state.units.find(x => x.id === tr.dataset.unit); if (u) gis.focus(u.x, u.y, -0.5); });
  }

  // Opvallend alarm zolang er roepnummeraanvragen openstaan: knop in de kopbalk, knipperende titel,
  // herhaald geluid en (als toegestaan) een Windows-melding
  const titel = document.title;
  let titelTimer = null, herhaalTimer = null, laatsteNotificatie = 0;
  function alarmAanvragen() {
    const n = state.aanvragen.length, knop = $('#alarm-aanvraag');
    knop.hidden = !n;
    knop.querySelector('span').textContent = `${n} roepnummeraanvra${n === 1 ? 'ag' : 'gen'}`;
    clearInterval(titelTimer); clearInterval(herhaalTimer); document.title = titel;
    if (!n) return;
    let aan = false;
    titelTimer = setInterval(() => { aan = !aan; document.title = aan ? `📟 (${n}) Roepnummeraanvraag` : titel; }, 900);
    herhaalTimer = setInterval(() => { if (state.geluid) App.beep(660, .12, 2); }, 20000);
    const nieuwste = state.aanvragen[state.aanvragen.length - 1];
    if ('Notification' in window && Notification.permission === 'granted' && nieuwste.requested_at > laatsteNotificatie) {
      laatsteNotificatie = nieuwste.requested_at;
      try { new Notification('GMS — roepnummeraanvraag', { body: `${nieuwste.display_name} (${App.dienstNaam(nieuwste.dienst)}) meldt zich in als ${nieuwste.functie}`, tag: 'gms-aanvraag' }); } catch { /* niet ondersteund */ }
    }
  }
  $('#alarm-aanvraag').onclick = () => {
    const box = $('#inbox'); box.scrollTop = 0;
    box.closest('.paneel').classList.add('flits'); setTimeout(() => box.closest('.paneel').classList.remove('flits'), 1500);
    box.querySelector('.rn')?.focus();
  };
  // Vraag eenmalig toestemming voor Windows-meldingen (na een klik, anders blokkeert de browser dit)
  document.addEventListener('click', () => { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); }, { once: true });

  // Inmeldingen (roepnummer-aanvragen) en berichten / spraakaanvragen van eenheden
  function renderInbox() {
    const n = state.aanvragen.length + state.berichten.length;
    $('#n-inbox').textContent = n;
    $('#n-inbox').classList.toggle('alarm', state.aanvragen.length > 0 || state.berichten.some(b => b.soort !== 'bericht'));
    const soortLabel = { bericht: 'BERICHT', spraak: 'SPRAAKAANVRAAG', 'prio-spraak': 'PRIO SPRAAKAANVRAAG', noodknop: 'NOODKNOP' };
    $('#inbox').innerHTML =
      state.aanvragen.map(a => `<div class="inbox-item aanvraag">
        <div class="inbox-kop"><span class="dienst-streep" style="--k:${App.dienstKleur(a.dienst)}"></span><b>${E(a.display_name)}</b>
          <span class="hint">${E(a.rang || '')}</span><span class="tijd">${App.fmtTime(a.requested_at)}</span></div>
        <div class="inbox-tekst">Inmelden als <b>${E(a.functie)}</b> · ${E(App.dienstNaam(a.dienst))}${a.opmerking ? ` — ${E(a.opmerking)}` : ''}</div>
        <div class="inbox-acties"><input type="text" class="rn" value="${E(a.voorstel)}" data-rn="${a.id}" aria-label="Roepnummer">
          <button class="mini-btn blauw" data-uitgeven="${a.id}">Uitgeven</button><button class="mini-btn" data-afwijzen="${a.id}" title="Afwijzen">✕</button></div></div>`).join('') +
      state.berichten.map(b => `<div class="inbox-item ${b.soort}">
        <div class="inbox-kop"><span class="dienst-streep" style="--k:${App.dienstKleur(b.dienst)}"></span><b>${E(b.callsign)}</b>
          <span class="soort">${soortLabel[b.soort] || b.soort}</span><span class="tijd">${App.fmtTime(b.ts)}</span></div>
        ${b.text ? `<div class="inbox-tekst">${E(b.text)}</div>` : ''}
        <div class="inbox-acties">${b.incidentId ? `<button class="mini-btn" data-goto-inc="${b.incidentId}">${E(b.nr || 'Melding')}</button>` : ''}
          <button class="mini-btn" data-afhandelen="${b.id}">✓ Afgehandeld</button></div></div>`).join('') ||
      '<div class="leeg-rij">Geen aanvragen of berichten</div>';
    const box = $('#inbox');
    box.querySelectorAll('[data-uitgeven]').forEach(b => b.onclick = async () => {
      const rn = box.querySelector(`[data-rn="${b.dataset.uitgeven}"]`).value.trim();
      const r = await post(`/gms/aanvragen/${b.dataset.uitgeven}/uitgeven`, { roepnummer: rn });
      if (r?.ok) App.toast(`Roepnummer ${rn.toUpperCase()} uitgegeven.`, 'ok');
    });
    box.querySelectorAll('.rn').forEach(i => i.onkeydown = e => { if (e.key === 'Enter') box.querySelector(`[data-uitgeven="${i.dataset.rn}"]`).click(); });
    box.querySelectorAll('[data-afwijzen]').forEach(b => b.onclick = () => {
      const reden = prompt('Reden van afwijzen (optioneel):', '');
      if (reden !== null) post(`/gms/aanvragen/${b.dataset.afwijzen}/afwijzen`, { reden });
    });
    box.querySelectorAll('[data-afhandelen]').forEach(b => b.onclick = () => post(`/gms/berichten/${b.dataset.afhandelen}/afhandelen`, {}));
    box.querySelectorAll('[data-goto-inc]').forEach(b => b.onclick = () => select(Number(b.dataset.gotoInc)));
  }

  function renderGespreksgroepen() {
    const el = $('#gespreksgroepen'); if (!el) return;
    const leden = {};
    for (const u of state.units) if (u.radio) (leden[u.radio] ||= []).push(u);
    el.innerHTML = `<table><tbody>${App.meta.portofoon.gespreksgroepen.filter(g => leden[g.id]?.length || g.id.startsWith('LN-MD') || g.id.startsWith('LN-COPI')).map(g => `<tr>
      <td style="width:110px"><b>${E(g.id)}</b></td><td style="width:140px;color:#5b6575">${E(g.naam)}</td>
      <td style="white-space:normal;max-width:none">${(leden[g.id] || []).map(u => `<span class="gg-chip" style="--k:${App.dienstKleur(u.dienst)}" title="${E(u.name)}">${E(u.callsign)}</span>`).join('') || '<span class="hint">leeg</span>'}</td></tr>`).join('')}</tbody></table>`;
  }

  async function post(path, body) {
    try { return await App.api(path, { body }); } catch (e) { App.toast(e.message, 'fout'); return null; }
  }
  async function koppel(unitId) {
    if (!state.selected) return App.toast('Selecteer eerst een melding.', 'let');
    const r = await post(`/gms/incidenten/${state.selected}/koppel`, { unit: unitId });
    if (r?.errors?.length) App.toast(r.errors.join(' '), 'fout');
  }

  // ---------- detail ----------
  async function select(id) {
    state.draft = null; state.selected = id;
    gis.selectIncident(id);
    await laadDetail(id);
    renderIncidents(); renderUnits();
  }
  async function laadDetail(id) {
    try { state.detail = await App.api('/gms/incidenten/' + id); } catch (e) { App.toast(e.message, 'fout'); return; }
    renderDetail();
    if (state.detail.x != null) gis.focus(state.detail.x, state.detail.y, -1.5);
  }
  function deselect() {
    state.selected = null; state.detail = null; state.draft = null; state.pick = false;
    document.body.classList.remove('kies-modus');
    gis.selectIncident(null); renderDetail(); renderIncidents(); renderUnits();
  }

  function classOptions(sel) {
    return App.meta.classificaties.map(c => `<option value="${c.code}" ${c.code === sel ? 'selected' : ''}>${E(c.naam)} (${c.code})</option>`).join('');
  }

  function renderDetail() {
    const d = state.detail, draft = state.draft;
    const kop = $('#detail-kop');
    if (!d && !draft) {
      kop.textContent = 'Melding';
      kop.style.background = '';
      $('#detail').innerHTML = `<div class="leeg-detail"><div><p>Geen melding geselecteerd.</p><p>Kies een melding links of druk op <kbd>F2</kbd> voor een nieuwe melding.<br>Rechtsklik op de kaart maakt een melding op die plek.</p>
        <button class="btn btn-oranje" id="btn-nieuw">+ Nieuwe melding</button></div></div>`;
      $('#btn-nieuw').onclick = () => nieuweMelding();
      return;
    }
    const v = d || draft;
    kop.innerHTML = d ? `Melding ${E(d.nr)} <span class="teller">${d.status === 'gesloten' ? 'GEARCHIVEERD' : d.status.toUpperCase()}</span>` : 'Nieuwe melding';
    kop.style.background = d?.status === 'gesloten' ? '#5b6575' : '';
    const ro = d?.status === 'gesloten' ? 'disabled' : '';
    $('#detail').innerHTML = `
      <div class="melding-kop"><span class="nr">${d ? E(d.nr) : 'NIEUW'}</span>
</div>
      <div class="veld"><span>Prioriteit politie / brandweer / handhaving / RWS / KMar</span>
        <div class="prio-knoppen">${App.meta.prioSchalen.P.map(p => `<button class="b${p.prio} ${p.signalen ? 'sig' : ''} ${v.prio_code === p.code ? 'aan' : ''}" data-prio="${p.code}" title="${E(p.uitleg)}" ${ro}>${E(p.label)}</button>`).join('')}</div></div>
      <div class="r2"><label class="veld"><span>Urgentie ambulance</span><select name="ambu_code" ${ro}><option value="">— geen ambulance —</option>${App.meta.prioSchalen.A.map(a => `<option value="${a.code}" ${v.ambu_code === a.code ? 'selected' : ''}>${E(a.label)} — ${E(a.uitleg)}</option>`).join('')}</select></label>
        <label class="veld"><span>GRIP</span><select name="grip" ${ro}>${App.meta.grip.map(g => `<option value="${g.niveau}" ${Number(v.grip || 0) === g.niveau ? 'selected' : ''}>${E(g.label)}${g.niveau ? ' — ' + E(g.uitleg) : ''}</option>`).join('')}</select></label></div>
      <div class="r2"><label class="veld"><span>Meldtijd</span><input type="text" readonly value="${d ? App.fmtDateTime(d.created_at) : App.fmtDateTime(Date.now())}"></label>
        <label class="veld"><span>Bron</span><input type="text" readonly value="${E(d ? ({ '112': '112-oproep', gms: 'GMS', noodknop: 'Noodknop' }[d.source] || d.source) : 'GMS')}"></label></div>
      <label class="veld"><span>Classificatie</span><select name="classification" ${ro}>${classOptions(v.classification || 'OV-OVR')}</select></label>
      <div class="r2"><label class="veld"><span>Melder</span><input type="text" name="caller_name" value="${E(v.caller_name)}" ${ro}></label>
        <label class="veld"><span>Telefoon</span><input type="text" name="caller_phone" value="${E(v.caller_phone)}" ${ro}></label></div>
      <div class="r3"><label class="veld"><span>Straat</span><input type="text" name="street" value="${E(v.street)}" ${ro}></label>
        <label class="veld"><span>Huisnr</span><input type="text" name="housenr" value="${E(v.housenr)}" ${ro}></label>
        <label class="veld"><span>Postcode</span><input type="text" name="postal" value="${E(v.postal)}" ${ro}></label></div>
      <div class="r2"><label class="veld"><span>Plaats / gebied</span><input type="text" name="city" value="${E(v.city)}" ${ro}></label>
        <label class="veld"><span>Coördinaten</span><div style="display:flex;gap:4px"><input type="text" id="coords" readonly value="${v.x != null ? `${Math.round(v.x)}, ${Math.round(v.y)}` : 'geen locatie'}">
          <button class="mini-btn" id="kies-loc" title="Locatie kiezen op kaart" ${ro}>⌖</button></div></label></div>
      ${d ? `
        <div class="veld"><span>Kladblok</span><div class="kladblok" id="kladblok"></div></div>
        <div style="display:flex;gap:4px;align-items:center"><input type="text" id="kb-input" placeholder="Typ bericht en druk op Enter…" ${ro}>
          <label title="Ook naar gekoppelde eenheden in-game sturen" style="display:flex;gap:3px;align-items:center;margin:0;font-size:11px;white-space:nowrap"><input type="checkbox" id="kb-eenheden" checked> eh</label></div>
        <div class="veld"><span>Gekoppelde eenheden</span><div class="eenheden-lijst" id="eh-lijst"></div></div>
        ${ro ? '' : `<div style="display:flex;gap:4px;align-items:center"><select id="inc-gg" style="flex:1">${App.meta.portofoon.gespreksgroepen.map(g => `<option value="${g.id}">${E(g.id)} — ${E(g.naam)}</option>`).join('')}</select>
          <button class="mini-btn blauw" id="inc-gg-knop" title="Alle gekoppelde eenheden in deze gespreksgroep zetten">Koppel eenheden aan GG</button></div>`}
        ${ro ? '' : `<div class="veld"><span style="display:flex;justify-content:space-between">Inzetvoorstel <button class="mini-btn" id="vernieuw-voorstel">↻ Vernieuw (F4)</button></span><div class="voorstel" id="voorstel">…</div></div>`}
        <div class="knoppen" style="margin-top:auto">
          ${ro ? `<button class="btn btn-licht" id="heropen">Heropenen</button>` : `
          <select id="reden" style="width:auto;flex:1"><option value="">Reden archiveren…</option><option>Afgehandeld</option><option>Loos alarm</option><option>Dubbele melding</option><option>Geen eenheden beschikbaar</option><option>Overgedragen</option></select>
          <button class="btn btn-rood" id="archiveer">Archiveren</button>`}
          <button class="btn btn-licht" id="sluit">Sluit</button></div>`
      : `<label class="veld"><span>Eerste kladblokregel</span><textarea name="notes" style="min-height:90px" placeholder="Wat is er aan de hand?"></textarea></label>
        <div class="knoppen"><button class="btn btn-oranje" id="aanmaken">Melding aanmaken</button><button class="btn btn-licht" id="sluit">Annuleren</button></div>`}`;

    const det = $('#detail');
    det.querySelectorAll('[data-prio]').forEach(b => b.onclick = () => {
      det.querySelectorAll('[data-prio]').forEach(x => x.classList.toggle('aan', x === b));
      if (d) post(`/gms/incidenten/${d.id}`, { prio_code: b.dataset.prio }); else draft.prio_code = b.dataset.prio;
    });
    det.querySelectorAll('input[name], select[name], textarea[name]').forEach(el => el.addEventListener('change', () => {
      if (d) post(`/gms/incidenten/${d.id}`, { [el.name]: el.value });
      else {
        draft[el.name] = el.value;
        if (el.name === 'classification') { // standaard prio overnemen
          const c = App.meta.classificaties.find(c => c.code === el.value);
          if (c) {
            draft.prio_code = c.p; draft.ambu_code = c.a;
            det.querySelectorAll('[data-prio]').forEach(x => x.classList.toggle('aan', x.dataset.prio === c.p));
            det.querySelector('[name=ambu_code]').value = c.a || '';
          }
        }
      }
    }));
    $('#kies-loc').onclick = () => { state.pick = true; document.body.classList.add('kies-modus'); };
    $('#sluit').onclick = deselect;
    if (!d) {
      $('#aanmaken').onclick = async () => {
        det.querySelectorAll('[name]').forEach(el => { draft[el.name] = el.value; });
        const r = await post('/gms/incidenten', draft);
        if (r?.ok) { App.toast('Melding aangemaakt.', 'ok'); select(r.id); }
      };
      return;
    }
    const kb = $('#kb-input');
    kb?.addEventListener('keydown', async e => {
      if (e.key !== 'Enter' || !kb.value.trim()) return;
      const text = kb.value.trim(); kb.value = '';
      await post(`/gms/incidenten/${d.id}/kladblok`, { text, naarEenheden: $('#kb-eenheden').checked });
    });
    $('#archiveer')?.addEventListener('click', async () => {
      const reden = $('#reden').value;
      if (!reden) return App.toast('Kies een reden om te archiveren.', 'let');
      const r = await post(`/gms/incidenten/${d.id}/archiveer`, { reason: reden });
      if (r?.ok) { App.toast(`Melding ${d.nr} gearchiveerd.`, 'ok'); deselect(); }
    });
    $('#inc-gg-knop')?.addEventListener('click', async () => {
      const r = await post(`/gms/incidenten/${d.id}/gespreksgroep`, { groep: $('#inc-gg').value });
      if (r?.ok) App.toast(`${r.aantal} eenhe${r.aantal === 1 ? 'id' : 'den'} gekoppeld aan ${$('#inc-gg').value}.`, 'ok');
    });
    $('#heropen')?.addEventListener('click', async () => { await post(`/gms/incidenten/${d.id}/heropen`, {}); laadDetail(d.id); });
    $('#vernieuw-voorstel')?.addEventListener('click', laadVoorstel);
    updateDetail();
    laadVoorstel();
  }

  // Werkt dynamische delen bij zonder de invoervelden te overschrijven
  function updateDetail() {
    const d = state.detail;
    if (!d || !$('#kladblok')) return;
    const kb = $('#kladblok');
    const onderaan = kb.scrollTop + kb.clientHeight >= kb.scrollHeight - 10;
    kb.innerHTML = d.log.map(l => `<div class="regel k-${l.kind}"><span class="tijd">[${App.fmtTime(l.ts, true)}]</span> ${l.kind === 'kladblok' ? `<b>${E(l.author)}:</b> ` : ''}${E(l.text)}</div>`).join('');
    if (onderaan) kb.scrollTop = kb.scrollHeight;
    const actief = d.units.filter(u => !u.released_at);
    const live = id => state.units.find(u => u.id === id);
    $('#eh-lijst').innerHTML = actief.map(u => {
      const l = live(u.unit_id);
      const afst = l && d.x != null ? Math.hypot(l.x - d.x, l.y - d.y) : null;
      return `<div><span><span class="dienst-streep" style="--k:${App.dienstKleur(u.dienst)}"></span><b>${E(u.callsign)}</b> ${l ? `<span class="st">${E(l.status)}</span>` : '<span class="hint">offline</span>'}
        ${afst != null && afst > 40 ? `<span class="hint">${(afst / 1000).toFixed(1)} km · ±${Math.max(1, Math.round(afst * 1.35 / 22 / 60))} min</span>` : afst != null ? '<span class="hint">ter plaatse</span>' : ''}</span>
        ${d.status !== 'gesloten' ? `<button class="mini-btn rood" data-ontk="${E(u.unit_id)}">Ontk.</button>` : ''}</div>`;
    }).join('') || '<div class="hint">Nog geen eenheden gekoppeld</div>';
    $('#eh-lijst').querySelectorAll('[data-ontk]').forEach(b => b.onclick = () => post(`/gms/incidenten/${d.id}/ontkoppel`, { unit: b.dataset.ontk }));
    // velden bijwerken als ze niet gefocust zijn
    for (const el of document.querySelectorAll('#detail [name]')) {
      if (el === document.activeElement) continue;
      if (d[el.name] != null && el.value !== String(d[el.name])) el.value = d[el.name];
    }
    document.querySelectorAll('#detail [data-prio]').forEach(x => x.classList.toggle('aan', x.dataset.prio === d.prio_code));
    const gb = document.querySelector('#detail .melding-kop');
    if (gb) { gb.querySelector('.grip-badge')?.remove(); if (d.grip) gb.insertAdjacentHTML('beforeend', `<span class="grip-badge">${E(d.gripLabel)}</span>`); }
    const c = $('#coords'); if (c) c.value = d.x != null ? `${Math.round(d.x)}, ${Math.round(d.y)}` : 'geen locatie';
    $('#detail-kop').innerHTML = `Melding ${E(d.nr)} <span class="teller">${d.status === 'gesloten' ? 'GEARCHIVEERD' : d.status.toUpperCase()}</span>`;
  }

  async function laadVoorstel() {
    const box = $('#voorstel');
    if (!box || !state.detail) return;
    const v = await App.api(`/gms/incidenten/${state.detail.id}/inzetvoorstel`).catch(() => []);
    if (!v.length) { box.innerHTML = '<span class="hint">Geen aanvullende eenheden nodig volgens de classificatie.</span>'; return; }
    const beschikbaar = v.filter(x => x.id);
    box.innerHTML = v.map(x => x.id
      ? `<div class="rij-v"><span><span class="dienst-streep" style="--k:${App.dienstKleur(x.dienst)}"></span><b>${E(x.callsign)}</b> ${E(x.unitType || '')}</span><span>${x.afstand != null ? `${(x.afstand / 1000).toFixed(1)} km · ±${x.eta} min` : '?'}</span></div>`
      : `<div class="rij-v tekort"><span>${E(App.dienstNaam(x.dienst))}</span><span>geen eenheid beschikbaar</span></div>`).join('') +
      (beschikbaar.length ? `<button class="mini-btn blauw" style="margin-top:6px;width:100%" id="voorstel-koppel">Inzetvoorstel koppelen (${beschikbaar.length})</button>` : '');
    $('#voorstel-koppel')?.addEventListener('click', async () => {
      const r = await post(`/gms/incidenten/${state.detail.id}/koppel`, { units: beschikbaar.map(x => x.id) });
      if (r?.errors?.length) App.toast(r.errors.join(' '), 'fout');
      setTimeout(laadVoorstel, 400);
    });
  }

  function setFormLocatie(x, y) {
    if (state.detail) post(`/gms/incidenten/${state.detail.id}`, { x, y });
    else if (state.draft) {
      state.draft.x = x; state.draft.y = y;
      $('#coords').value = `${x}, ${y}`;
      vulAdresVanuitDichtsteSpeler(x, y);
    }
  }
  // Vul straat in op basis van de dichtstbijzijnde speler (de server kent straatnamen alleen via spelers)
  function vulAdresVanuitDichtsteSpeler(x, y) {
    const pc = gis.postcodeBij(x, y);
    if (pc && state.draft) { state.draft.postal = pc; const f = document.querySelector('#detail [name=postal]'); if (f) f.value = pc; }
    let best = null, bd = 150;
    for (const u of state.units) { const dd = Math.hypot(u.x - x, u.y - y); if (u.street && dd < bd) { best = u; bd = dd; } }
    if (best && state.draft && !state.draft.street) {
      state.draft.street = best.street; state.draft.city = best.zone || '';
      const s = document.querySelector('#detail [name=street]'), c = document.querySelector('#detail [name=city]');
      if (s) s.value = best.street; if (c) c.value = best.zone || '';
    }
  }

  function nieuweMelding(pos = {}) {
    state.selected = null; state.detail = null;
    state.draft = { prio_code: 'P2', ambu_code: '', grip: 0, classification: 'OV-OVR', ...pos };
    gis.selectIncident(null);
    renderDetail(); renderIncidents(); renderUnits();
    if (pos.x != null) vulAdresVanuitDichtsteSpeler(pos.x, pos.y);
    document.querySelector('#detail [name=classification]')?.focus();
  }

  function berichtModal(unitId) {
    const u = unitId ? state.units.find(x => x.id === unitId) : null;
    const m = App.modal(`<h2>Bericht ${u ? 'aan ' + E(u.callsign) : 'aan eenheden'}</h2><form>
      ${u ? '' : `<label>Ontvangers</label><select name="dienst"><option value="">Alle eenheden</option>${Object.entries(App.meta.diensten).map(([k, v]) => `<option value="${k}">${E(v.naam)}</option>`).join('')}</select>`}
      <label>Bericht (verschijnt in-game)</label><input type="text" name="text" maxlength="300" required>
      <div class="modal-acties"><button class="btn">Versturen</button></div></form>`);
    m.el.querySelector('form').onsubmit = async e => {
      e.preventDefault();
      const d = App.formData(e.target);
      const r = await post('/gms/eenheden/bericht', { ...d, unit: unitId || undefined });
      if (r?.ok) { m.close(); App.toast(`Bericht verstuurd naar ${r.aantal} eenhe${r.aantal === 1 ? 'id' : 'den'}.`, 'ok'); }
    };
  }

  async function archief() {
    const m = App.modal(`<h2>Archief / zoek melding</h2><input type="search" id="arch-q" placeholder="Zoek op nummer, straat, plaats of classificatie"><div id="arch-res" style="margin-top:10px"></div>`, { wide: true });
    const zoek = async () => {
      const lijst = await App.api('/gms/archief?q=' + encodeURIComponent(m.el.querySelector('#arch-q').value));
      const open = state.incidents.filter(i => { const q = m.el.querySelector('#arch-q').value.toLowerCase(); return !q || (i.nr + i.adres + i.classificatieNaam).toLowerCase().includes(q); });
      m.el.querySelector('#arch-res').innerHTML = `<table class="tabel"><thead><tr><th>Nr</th><th>Prio</th><th>Classificatie</th><th>Locatie</th><th>Status</th><th></th></tr></thead><tbody>
        ${[...open.map(i => ({ ...i, st: i.status })), ...lijst.map(i => ({ ...i, adres: [i.street, i.city].filter(Boolean).join(', '), st: 'gesloten' }))].map(i => `<tr><td class="mono">${E(i.nr)}</td><td>${E(i.prioTekst || ('P' + i.prio))}</td><td>${E(i.classificatieNaam)}</td><td>${E(i.adres || '—')}</td>
        <td>${E(i.st)}${i.close_reason ? ` — ${E(i.close_reason)}` : ''}</td><td><button class="btn btn-licht btn-klein" data-open="${i.id}">Openen</button></td></tr>`).join('') || '<tr><td colspan="6" class="leeg">Niets gevonden</td></tr>'}</tbody></table>`;
      m.el.querySelectorAll('[data-open]').forEach(b => b.onclick = () => { m.close(); select(Number(b.dataset.open)); });
    };
    let t; m.el.querySelector('#arch-q').oninput = () => { clearTimeout(t); t = setTimeout(zoek, 250); };
    zoek();
  }

  // ---------- menu & sneltoetsen ----------
  document.querySelectorAll('.menu > button').forEach(b => b.onclick = e => {
    e.stopPropagation();
    const menu = b.parentElement, was = menu.classList.contains('open');
    document.querySelectorAll('.menu').forEach(m => m.classList.remove('open'));
    if (!was) menu.classList.add('open');
  });
  document.addEventListener('click', () => document.querySelectorAll('.menu').forEach(m => m.classList.remove('open')));
  const acties = {
    nieuw: () => nieuweMelding(), zoek: archief, archief, uitloggen: () => App.logout(),
    voorstel: () => state.detail ? laadVoorstel() : App.toast('Selecteer eerst een melding.', 'let'),
    'bericht-alle': () => berichtModal(null),
    geluid: () => { state.geluid = !state.geluid; App.toast(`Geluid ${state.geluid ? 'aan' : 'uit'}.`); if (state.geluid) App.beep(660, .1, 1); },
    vrijgeven: deselect,
    'gis-groot': () => { $('#gis-paneel').classList.toggle('groot'); setTimeout(() => gis.map.invalidateSize(), 50); },
    'gis-melding': () => state.detail?.x != null ? gis.focus(state.detail.x, state.detail.y, 0) : App.toast('Melding heeft geen locatie.', 'let'),
    help: () => App.modal(`<h2>Werkwijze GMS</h2><div class="prose">${App.md(`
- **112-meldingen** komen binnen onder *Meldingen in behandeling*. Klik **Aannemen** om de melding te verwerken.
- Kies de **classificatie**: de prioriteit en het **inzetvoorstel** passen zich hierop aan.
- **Koppel** eenheden via de eenhedenlijst, de kaart (klik op een eenheid) of met *Inzetvoorstel koppelen*.
- Een gekoppelde eenheid krijgt in-game direct de melding, een GPS-route en status **AR**. Binnen 40 meter gaat de status automatisch naar **TP**.
- Berichten in het **kladblok** worden (met vinkje *eh*) ook naar de eenheden gestuurd.
- **Archiveren** ontkoppelt alle eenheden en zet ze terug op **BS**.

| Toets | Actie |
|---|---|
| F2 | Nieuwe melding |
| F3 | Zoeken / archief |
| F4 | Inzetvoorstel vernieuwen |
| Esc | Melding sluiten / locatie kiezen annuleren |
| Rechtsklik kaart | Nieuwe melding op die plek |
| Dubbelklik eenheid | Toon op kaart |`)}</div>`, { wide: true })
  };
  document.querySelectorAll('[data-act]').forEach(b => b.onclick = () => acties[b.dataset.act]?.());
  document.addEventListener('keydown', e => {
    if (document.querySelector('.modal-bg')) return;
    if (e.key === 'F2') { e.preventDefault(); acties.nieuw(); }
    if (e.key === 'F3') { e.preventDefault(); acties.zoek(); }
    if (e.key === 'F4') { e.preventDefault(); acties.voorstel(); }
    if (e.key === 'Escape') { if (state.pick) { state.pick = false; document.body.classList.remove('kies-modus'); } else if (!['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) deselect(); }
  });

  setInterval(() => { $('#klok').textContent = new Date().toLocaleTimeString('nl-NL'); }, 1000);
  setInterval(() => { renderUnits(); renderIncidents(); }, 15000);
  renderDetail();
})();
