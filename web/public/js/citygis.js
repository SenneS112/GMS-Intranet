// CityGIS — mobiele datacomputer voor de hulpdiensten op straat
(async () => {
  const E = App.esc;
  const $ = s => document.querySelector(s);
  const main = $('#cg-main');
  try { await App.loadMeta(); } catch { location.href = '/'; return; }
  const me = App.meta.user;
  if (!me) { location.href = '/'; return; }
  if (!me.rechten.includes('citygis')) {
    main.innerHTML = `<div class="cg-inmelden"><h1>Geen toegang</h1><p>CityGIS is voor medewerkers van een hulpdienst.
      ${me.dienst === 'meldkamer' ? 'Als centralist werk je in het <a href="/gms">GMS</a>.' : 'Solliciteer via het <a href="/intranet#vacatures">intranet</a>.'}</p></div>`;
    return;
  }
  document.body.style.setProperty('--k', App.dienstKleur(me.dienst));
  document.title = `CityGIS — ${App.meta.serverName}`;
  const S = App.meta.statussen;
  const ui = { staat: null, tab: 'melding', berichten: [], ongelezen: 0, volg: true, meldingen: [], players: [], incidents: [], kaart: null, laatsteMelding: null, functie: null };
  try { if (localStorage.getItem('cg-dag') === '1') document.body.classList.remove('nacht'); } catch { /* geen opslag */ }
  $('#dagnacht').onclick = () => {
    document.body.classList.toggle('nacht');
    try { localStorage.setItem('cg-dag', document.body.classList.contains('nacht') ? '0' : '1'); } catch { /* geen opslag */ }
  };
  setInterval(() => { $('#cg-klok').textContent = new Date().toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }); }, 1000);

  const prioKleur = (prio, code) => code === 'P1Z' ? '#a3122a' : prio === 1 ? '#d42020' : prio === 2 ? '#e07800' : '#b59300';
  const statusKleur = st => S[st]?.kleur || '#3b434d';
  const post = async (path, body = {}) => { try { return await App.api(path, { body }); } catch (e) { App.toast(e.message, 'fout'); return null; } };
  const afstand = (a, b) => (a && b && a.x != null && b.x != null) ? Math.hypot(a.x - b.x, a.y - b.y) : null;
  const eigenUnit = () => ui.players.find(p => p.id === ui.staat?.unitId && p.onDuty);

  // ---------- socket ----------
  const socket = io({ transports: ['websocket', 'polling'] });
  socket.on('connect', () => { socket.emit('join', 'citygis'); $('#lamp-net').classList.add('aan'); laad(); });
  socket.on('disconnect', () => $('#lamp-net').classList.remove('aan'));
  socket.on('citygis:update', d => {
    if (d?.reden === 'roepnummer') { App.beep(880, .12, 2); }
    if (d?.reden === 'afgewezen') App.toast(`Je aanvraag is afgewezen${d.tekst ? ': ' + d.tekst : ''}.`, 'fout');
    if (d?.reden === 'beeindigd') App.toast('Je dienst is beëindigd.', 'let');
    laad();
  });
  socket.on('citygis:bericht', b => {
    ui.berichten.unshift(b); ui.berichten.splice(100);
    if (ui.tab !== 'berichten') ui.ongelezen++;
    App.beep(b.soort === 'nood' ? 1300 : 990, .1, b.soort === 'nood' ? 6 : 1);
    App.toast(`${b.author || 'Meldkamer'}: ${b.text}`, b.soort === 'nood' ? 'fout' : 'info');
    if (b.soort === 'kladblok') laad();
    if (ui.staat?.shift?.status === 'actief') { renderTabs(); if (ui.tab === 'berichten') renderTab(); }
  });
  socket.on('map:players', list => {
    ui.players = list;
    if (!ui.kaart) return;
    ui.kaart.setPlayers(list);
    const ik = eigenUnit();
    if (ik && ui.volg) ui.kaart.map.panTo([ik.y, ik.x], { animate: true });
    updateNavbalk();
    if (ui.tab === 'eenheden') renderTab();
    const st = (ik?.status || '') + '|' + (ik?.radio || '');
    if (st !== ui.laatsteStatus) { ui.laatsteStatus = st; renderStatusbalk(); renderTop(); }
  });
  socket.on('map:incidents', list => {
    ui.incidents = list;
    if (ui.kaart) ui.kaart.setIncidents(list);
    clearTimeout(ui.tMeld); ui.tMeld = setTimeout(laadMeldingen, 400);
  });

  async function laad() {
    try { ui.staat = await App.api('/citygis/staat'); } catch (e) { App.toast(e.message, 'fout'); return; }
    const st = ui.staat;
    const nieuweMelding = st.melding?.id || null;
    if (nieuweMelding && nieuweMelding !== ui.laatsteMelding) {
      App.beep(st.melding.prio === 1 ? 1100 : 880, .18, st.melding.prio === 1 ? 4 : 2);
      ui.tab = 'melding';
    }
    ui.laatsteMelding = nieuweMelding;
    render();
  }
  async function laadMeldingen() {
    if (ui.staat?.shift?.status !== 'actief') return;
    try { ui.meldingen = await App.api('/citygis/meldingen'); } catch { return; }
    renderTabs();
    if (ui.tab === 'meldingen') renderTab();
  }

  // ---------- weergave ----------
  function renderTop() {
    const st = ui.staat, sh = st?.shift;
    const ik = eigenUnit();
    $('#cg-eenheid').innerHTML = `${sh?.status === 'actief' ? `<span class="cg-rn">${E(sh.roepnummer)}</span>` : ''}
      <div class="cg-wie"><b>${E(me.displayName)}</b><br><span>${E(me.rang || '')} · ${E(App.dienstNaam(me.dienst))}${sh ? ' · ' + E(sh.functie) : ''}</span></div>
      ${ik ? `<span class="cg-status-top" style="--sk:${statusKleur(ik.status)}">${E(ik.status)} ${E(S[ik.status]?.naam || '')}</span>` : ''}
      ${ik?.radio ? `<span class="cg-gg" title="Gespreksgroep (portofoon)">📻 ${E(ik.radio)}</span>` : ''}`;
    const g = $('#lamp-game');
    g.classList.toggle('aan', !!st?.ingame);
    g.classList.toggle('half', !st?.ingame && sh?.status === 'actief');
  }

  function render() {
    renderTop();
    const st = ui.staat, sh = st.shift;
    if (!sh) return renderInmelden();
    if (sh.status === 'aangevraagd') return renderWacht();
    renderWerk();
  }

  function renderInmelden() {
    ui.kaart = null;
    const laatste = st => st?.laatsteShift;
    const af = laatste(ui.staat)?.status === 'afgewezen' ? laatste(ui.staat) : null;
    ui.functie = ui.functie && ui.staat.functies.includes(ui.functie) ? ui.functie : ui.staat.functies[0];
    main.innerHTML = `<div class="cg-inmelden">
      <h1>Inmelden</h1>
      <p>${E(me.rang || '')} ${E(me.displayName)} · ${E(App.dienstNaam(me.dienst))}${me.specialisaties.length ? `<br>Specialisaties: ${E(me.specialisaties.join(', '))}` : ''}</p>
      ${!ui.staat.gekoppeld ? `<p style="color:#f2a400">⚠ Je FiveM-account is nog niet gekoppeld. Doe dat via <a href="/intranet#profiel">Mijn profiel</a>, anders kun je straks niet in-game inloggen.</p>` : ''}
      ${af ? `<p style="color:#ff6b6b">Je vorige aanvraag is afgewezen door ${E(af.issued_by || 'de meldkamer')}${af.opmerking ? `: ${E(af.opmerking)}` : ''}.</p>` : ''}
      <label>Als welke eenheid meld je je in?</label>
      <div class="cg-functies">${ui.staat.functies.map(f => `<button class="cg-functie ${f === ui.functie ? 'actief' : ''}" data-f="${E(f)}">${E(f)}
        <small>${App.meta.diensten[me.dienst].basisFuncties.includes(f) ? 'Basiseenheid' : 'Specialisatie'}</small></button>`).join('')}</div>
      <label for="opm">Opmerking voor de meldkamer (optioneel)</label>
      <input type="text" id="opm" maxlength="200" placeholder="Bijv. duo met J. de Vries, voertuig 2">
      <button class="btn btn-oranje cg-groot" id="aanvragen">Roepnummer aanvragen bij de meldkamer</button>
      <p class="hint" style="margin-top:10px">De meldkamer geeft je een roepnummer. Daarmee log je in-game in met <code>/inloggen &lt;roepnummer&gt;</code>.</p>
    </div>`;
    main.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { ui.functie = b.dataset.f; renderInmelden(); });
    $('#aanvragen').onclick = async () => {
      const r = await post('/citygis/inmelden', { functie: ui.functie, opmerking: $('#opm').value });
      if (r?.ok) laad();
    };
  }

  function renderWacht() {
    ui.kaart = null;
    const sh = ui.staat.shift;
    main.innerHTML = `<div class="cg-inmelden cg-wacht">
      <div class="cg-radar"></div>
      <h1>Wachten op roepnummer…</h1>
      <p>Je aanvraag als <b>${E(sh.functie)}</b> ligt bij de meldkamer.<br>Aangevraagd om ${App.fmtTime(sh.requested_at)} (<span id="wachttijd"></span>).</p>
      <button class="btn btn-licht" id="annuleer">Aanvraag intrekken</button></div>`;
    const tik = () => { const el = $('#wachttijd'); if (!el) return clearInterval(t); const s = Math.floor((Date.now() - sh.requested_at) / 1000); el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min`; };
    const t = setInterval(tik, 1000); tik();
    $('#annuleer').onclick = async () => { await post('/citygis/annuleren'); laad(); };
  }

  async function renderWerk() {
    const st = ui.staat, sh = st.shift;
    if (!st.ingame) {
      // Roepnummer uitgegeven, nog niet in-game ingelogd
      ui.kaart = null;
      main.innerHTML = `<div class="cg-inmelden cg-wacht">
        <p>De meldkamer heeft je een roepnummer gegeven:</p>
        <div class="cg-uitgifte">${E(sh.roepnummer)}</div>
        <p>Uitgegeven door ${E(sh.issued_by || 'de meldkamer')} om ${App.fmtTime(sh.issued_at)} · ${E(sh.functie)}</p>
        <p>Log nu in-game in met:</p>
        <div class="cg-cmd">/inloggen ${E(sh.roepnummer)}</div>
        ${!st.gekoppeld ? `<p style="color:#f2a400;margin-top:14px">⚠ Koppel eerst je FiveM-account via <a href="/intranet#profiel">Mijn profiel</a>.</p>` : '<p class="hint" style="margin-top:14px">Dit scherm schakelt automatisch door zodra je in-game bent ingelogd.</p>'}
        <button class="btn btn-licht" id="stop" style="margin-top:10px">Dienst beëindigen</button></div>`;
      $('#stop').onclick = afmelden;
      return;
    }
    if (!ui.kaart || !document.getElementById('cg-map')) {
      main.innerHTML = `<div class="cg-werk">
        <div class="cg-kaart"><div id="cg-map"></div><div id="cg-nav"></div>
          <div class="cg-kaart-knoppen"><button id="volg" class="${ui.volg ? 'aan' : ''}">⌖ Volg mij</button><button id="naar-melding">⚑ Melding</button></div></div>
        <aside class="cg-paneel"><div class="cg-tabs" id="cg-tabs"></div><div class="cg-tab-inhoud" id="cg-tab"></div></aside>
      </div><div class="cg-onder" id="cg-onder"></div>`;
      const settings = await App.api('/kaart/instellingen');
      ui.kaart = GameMap.create($('#cg-map'), settings, { isEigen: p => p.id === ui.staat?.unitId, routeFilter: i => i.id === ui.staat?.melding?.id,
        onIncidentClick: i => { ui.tab = 'meldingen'; renderTabs(); renderTab(); ui.kaart.focus(i.x, i.y, 0); } });
      ui.kaart.map.setZoom(-1);
      ui.kaart.map.on('dragstart', () => { ui.volg = false; $('#volg').classList.remove('aan'); });
      $('#volg').onclick = () => { ui.volg = !ui.volg; $('#volg').classList.toggle('aan', ui.volg); const ik = eigenUnit(); if (ui.volg && ik) ui.kaart.focus(ik.x, ik.y, -0.5); };
      $('#naar-melding').onclick = () => { const m = ui.staat.melding; if (m?.x != null) { ui.volg = false; $('#volg').classList.remove('aan'); ui.kaart.focus(m.x, m.y, 0); } else App.toast('Geen melding met locatie.', 'let'); };
      ui.kaart.setPlayers(ui.players); ui.kaart.setIncidents(ui.incidents);
      laadMeldingen();
    }
    if (ui.staat.melding?.id) ui.kaart.selectIncident(ui.staat.melding.id);
    renderTabs(); renderTab(); renderStatusbalk(); updateNavbalk();
  }

  function renderTabs() {
    const el = $('#cg-tabs'); if (!el) return;
    const m = ui.staat.melding;
    const tabs = [['melding', m ? `Melding ${E(m.prioLabel)}` : 'Melding'], ['meldingen', `Meldingen${ui.meldingen.length ? ` (${ui.meldingen.length})` : ''}`],
      ['eenheden', 'Eenheden'], ['berichten', `Berichten${ui.ongelezen ? `<span class="tel">${ui.ongelezen}</span>` : ''}`]];
    el.innerHTML = tabs.map(([k, t]) => `<button class="${ui.tab === k ? 'actief' : ''}" data-tab="${k}">${t}</button>`).join('');
    el.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { ui.tab = b.dataset.tab; if (ui.tab === 'berichten') ui.ongelezen = 0; renderTabs(); renderTab(); });
  }

  function renderTab() {
    const el = $('#cg-tab'); if (!el) return;
    const st = ui.staat;
    if (ui.tab === 'melding') {
      const m = st.melding;
      if (!m) {
        el.innerHTML = `<div class="cg-leeg"><div class="groot">◎</div><p><b>Geen melding gekoppeld</b></p>
          <p>Je bent ingelogd als ${E(st.shift.roepnummer)}. De meldkamer koppelt je aan een melding; je krijgt dan hier en in-game een alarm met route.</p></div>`;
        return;
      }
      const ik = eigenUnit();
      const d = afstand(ik, m);
      el.innerHTML = `
        <div class="cg-melding-prio ${m.signalen ? 'sig' : ''}" style="--pk:${prioKleur(m.prio, m.prioLabel === 'P1 zonder' ? 'P1Z' : '')}">
          <div class="code">${E(m.prioLabel)}</div><div><div class="wat">${E(m.classificatie)}</div><div class="uitleg">${E(m.prioUitleg || '')}${m.signalen && !/signalen/.test(m.prioUitleg || '') ? ' · met optische en geluidssignalen' : ''}</div></div></div>
        ${m.grip ? `<div class="cg-grip">${E(m.gripLabel)} AFGEKONDIGD</div>` : ''}
        <div class="cg-adres">${E(m.adres)}</div>
        <div class="cg-meta"><span>${E(m.nr)}</span><span>${App.fmtTime(m.aangemaakt)}</span>${d != null ? `<span>${(d / 1000).toFixed(1)} km · ±${Math.max(1, Math.round(d * 1.35 / 22 / 60))} min</span>` : ''}</div>
        ${m.melder || m.telefoon ? `<div class="cg-blok"><h4>Melder</h4>${E(m.melder || '—')}${m.telefoon ? ` · ${E(m.telefoon)}` : ''}</div>` : ''}
        <div class="cg-blok"><h4>Eenheden op deze melding</h4>${m.eenheden.map(u => {
          const live = ui.players.find(p => p.id === u.unitId); const dd = afstand(live, m);
          return `<div class="cg-eh"><span class="cg-streep" style="--dk:${App.dienstKleur(u.dienst)}"></span><b>${E(u.callsign)}</b>
            ${live?.status ? `<span class="chip" style="--sk:${statusKleur(live.status)}">${E(live.status)}</span>` : ''}
            <span style="margin-left:auto;color:var(--cg-zacht)">${dd != null ? (dd < 40 ? 'ter plaatse' : (dd / 1000).toFixed(1) + ' km') : ''}</span></div>`; }).join('')}</div>
        <div class="cg-blok"><h4>Kladblok</h4><div class="cg-kladblok" id="cg-kb">${m.log.map(l => `<div class="${l.kind === 'systeem' ? 'sys' : ''}"><span class="t">${App.fmtTime(l.ts)}</span> ${l.kind === 'kladblok' ? `<b>${E(l.author)}:</b> ` : ''}${E(l.text)}</div>`).join('') || '<div class="sys">Nog geen kladblokregels</div>'}</div>
          <div class="cg-invoer"><input type="text" id="cg-msg" maxlength="500" placeholder="Bericht aan meldkamer (in kladblok)…"><button class="btn" id="cg-send">Verstuur</button></div></div>`;
      const kb = $('#cg-kb'); kb.scrollTop = kb.scrollHeight;
      const stuur = async () => { const t = $('#cg-msg').value.trim(); if (!t) return; $('#cg-msg').value = ''; const r = await post('/citygis/bericht', { text: t, soort: 'bericht' }); if (r?.ok) laad(); };
      $('#cg-send').onclick = stuur; $('#cg-msg').onkeydown = e => { if (e.key === 'Enter') stuur(); };
    } else if (ui.tab === 'meldingen') {
      el.innerHTML = ui.meldingen.length ? ui.meldingen.map(m => `<div class="cg-lijst-item ${m.id === st.melding?.id ? 'eigen' : ''}" style="--pk:${prioKleur(m.prio)}" data-x="${m.x}" data-y="${m.y}">
          <div style="display:flex;justify-content:space-between;gap:8px"><b>${E(m.prioLabel)} · ${E(m.classificatie)}</b><span class="cg-meta">${App.fmtTime(m.created_at)}</span></div>
          <div>${E(m.adres)}</div>
          <div class="cg-meta"><span>${E(m.nr)}</span>${m.gripLabel ? `<span style="color:#ffcf4d;font-weight:800">${E(m.gripLabel)}</span>` : ''}<span>${m.eenheden.length ? E(m.eenheden.join(', ')) : 'geen eenheden'}</span></div></div>`).join('')
        : '<div class="cg-leeg"><div class="groot">✓</div><p>Geen open meldingen voor jouw dienst.</p></div>';
      el.querySelectorAll('[data-x]').forEach(i => i.onclick = () => { if (i.dataset.x !== 'null') { ui.volg = false; $('#volg')?.classList.remove('aan'); ui.kaart.focus(+i.dataset.x, +i.dataset.y, 0); } });
    } else if (ui.tab === 'eenheden') {
      const perDienst = {};
      for (const p of ui.players.filter(p => p.onDuty)) (perDienst[p.dienst] ||= []).push(p);
      el.innerHTML = Object.keys(App.meta.diensten).filter(d => perDienst[d]).map(d => `<div class="cg-blok"><h4>${E(App.dienstNaam(d))} (${perDienst[d].length})</h4>
        ${perDienst[d].sort((a, b) => a.name.localeCompare(b.name, 'nl', { numeric: true })).map(p => `<div class="cg-eh" data-x="${p.x}" data-y="${p.y}" style="cursor:pointer">
          <span class="cg-streep" style="--dk:${App.dienstKleur(d)}"></span><b>${E(p.name)}</b><span class="chip" style="--sk:${statusKleur(p.status)}">${E(p.status)}</span>
          <span style="margin-left:auto;color:var(--cg-zacht);font-size:12px">${E(p.unitType || '')}</span></div>`).join('')}</div>`).join('') ||
        '<div class="cg-leeg">Geen eenheden in-game ingelogd.</div>';
      el.querySelectorAll('[data-x]').forEach(i => i.onclick = () => { ui.volg = false; $('#volg')?.classList.remove('aan'); ui.kaart.focus(+i.dataset.x, +i.dataset.y, 0); });
    } else {
      el.innerHTML = ui.berichten.length ? ui.berichten.map(b => `<div class="cg-bericht ${b.soort}"><small>${App.fmtTime(b.ts, true)} · ${E(b.author || 'Meldkamer')}${b.nr ? ' · ' + E(b.nr) : ''}</small>${E(b.text)}</div>`).join('')
        : '<div class="cg-leeg"><div class="groot">✉</div><p>Nog geen berichten van de meldkamer.</p></div>';
    }
  }

  function renderStatusbalk() {
    const el = $('#cg-onder'); if (!el) return;
    const ik = eigenUnit();
    el.innerHTML = Object.entries(S).map(([k, v]) => `<button class="cg-st ${ik?.status === k ? 'aan' : ''}" style="--sk:${v.kleur}" data-st="${k}" ${ik ? '' : 'disabled'}>${k}<small>${E(v.naam)}</small></button>`).join('') +
      `<span class="cg-sep"></span>
      <button class="cg-actie" data-spraak="spraak">🎙 Spraak&shy;aanvraag</button>
      <button class="cg-actie prio" data-spraak="prio-spraak">🎙 PRIO spraak&shy;aanvraag</button>
      <button class="cg-actie nood" id="nood">NOODKNOP</button>
      <button class="cg-actie uit" id="afmelden">⏻ Dienst beëindigen</button>`;
    el.querySelectorAll('[data-st]').forEach(b => b.onclick = () => post('/citygis/status', { status: b.dataset.st }));
    el.querySelectorAll('[data-spraak]').forEach(b => b.onclick = async () => {
      const r = await post('/citygis/bericht', { soort: b.dataset.spraak });
      if (r?.ok) App.toast(b.dataset.spraak === 'prio-spraak' ? 'Prio spraakaanvraag verzonden.' : 'Spraakaanvraag verzonden. De meldkamer roept je op.', 'ok');
    });
    // Noodknop: twee keer drukken binnen 3 seconden om vals alarm te voorkomen
    const nood = $('#nood');
    nood.onclick = async () => {
      if (!nood.classList.contains('wacht')) {
        nood.classList.add('wacht'); nood.textContent = 'NOGMAALS = ALARM';
        setTimeout(() => { nood.classList.remove('wacht'); nood.textContent = 'NOODKNOP'; }, 3000);
        return;
      }
      nood.classList.remove('wacht'); nood.textContent = 'NOODKNOP';
      const r = await post('/citygis/noodknop');
      if (r?.ok) App.toast('NOODKNOP verzonden naar de meldkamer.', 'fout');
    };
    $('#afmelden').onclick = afmelden;
  }

  function updateNavbalk() {
    const el = $('#cg-nav'); if (!el) return;
    const m = ui.staat?.melding, ik = eigenUnit();
    const d = afstand(ik, m);
    if (!m || d == null) { el.innerHTML = ''; return; }
    el.innerHTML = `<div class="cg-navbalk" style="--pk:${prioKleur(m.prio)}"><div><span>Naar</span><b>${E(m.prioLabel)}</b></div>
      <div><span>Afstand</span><b>${d < 40 ? 'ter plaatse' : (d / 1000).toFixed(1) + ' km'}</b></div>
      <div><span>Aanrijtijd</span><b>${d < 40 ? '—' : '±' + Math.max(1, Math.round(d * 1.35 / 22 / 60)) + ' min'}</b></div>
      <div><span>Snelheid</span><b>${ik?.speed != null ? Math.round(ik.speed) : '—'}</b></div></div>`;
  }

  async function afmelden() {
    if (!confirm('Dienst beëindigen? Je roepnummer komt weer vrij en je wordt in-game uitgelogd.')) return;
    const r = await post('/citygis/afmelden');
    if (r?.ok) { App.toast('Dienst beëindigd. Tot de volgende keer!', 'ok'); laad(); }
  }
})();
