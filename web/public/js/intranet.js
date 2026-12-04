// Intranet: dashboard, trainingen, vacatures, sollicitaties, handboeken, personeel, profiel
(async () => {
  const E = App.esc;
  const $ = s => document.querySelector(s);
  const main = $('#inhoud');

  try { await App.loadMeta(); } catch { location.href = '/'; return; }
  const me = App.meta.user;
  if (!me) { location.href = '/'; return; }
  $('#naam').textContent = App.meta.serverName;
  document.title = `Intranet — ${App.meta.serverName}`;
  const intranet = App.can('intranet');

  const navItems = [
    ['dashboard', '⌂', 'Dashboard', intranet],
    ['trainingen', '✎', 'Trainingen', intranet],
    ['vacatures', '✦', 'Vacatures', true],
    ['handboeken', '❏', 'Handboeken', intranet],
    ['personeel', '☰', 'Personeel', App.can('personeel.inzien')],
    ['specialisaties', '◆', 'Specialisaties', App.can('gebruikers.dienst')],
    ['sollicitaties', '✉', 'Sollicitaties', App.can('vacatures.beheer')],
    ['profiel', '◉', 'Mijn profiel', true]
  ];
  // Meldingen (open sollicitaties, nieuwe trainingen/vacatures) voor tellers in het menu en het dashboard
  let tellers = {}, meldingen = [], huidigePagina = null;
  async function laadMeldingen() {
    try { const r = await App.api('/meldingen'); meldingen = r.meldingen; tellers = r.tellers; } catch { return; }
    if (huidigePagina) renderNav(huidigePagina);
  }
  setInterval(laadMeldingen, 60000);
  function renderNav(active) {
    huidigePagina = active;
    $('#nav').innerHTML =
      navItems.filter(n => n[3]).map(([k, i, t]) => `<a class="nav ${k === active ? 'actief' : ''}" href="#${k}"><span class="ico">${i}</span>${t}${tellers[k] ? `<span class="nav-teller">${tellers[k]}</span>` : ''}</a>`).join('') +
      `<div class="kop">Meldkamer</div>` +
      (App.can('gms') ? `<a class="nav" href="/gms"><span class="ico">☎</span>GMS openen</a>` : '') +
      (me.rechten.includes('citygis') ? `<a class="nav" href="/citygis"><span class="ico">◈</span>CityGIS</a>` : '') +
      `<a class="nav" href="/kaart"><span class="ico">⌖</span>Live kaart</a>`;
    $('#gebruiker').innerHTML = `<b>${E(me.displayName)}</b>${E(me.rolNaam)}${me.dienst ? ` · ${E(App.dienstNaam(me.dienst))}` : ''}
      ${me.rang ? `<br><span style="color:#fff">${E(me.rang)}</span>` : ''}${me.specialisaties.length ? `<br><span style="font-size:12px">${E(me.specialisaties.join(' · '))}</span>` : ''}<br><button class="btn-link" style="color:#ffcf4d;margin-top:6px" id="uitlog">Uitloggen</button>`;
    $('#uitlog').onclick = () => App.logout();
  }

  const specBadges = (lijst = []) => lijst.map(x => `<span class="badge badge-spec">${E(x)}</span>`).join(' ');
  const rangRegel = u => `${u.rang ? `<b>${E(u.rang)}</b>` : ''}${u.specialisaties?.length ? ' · ' + E(u.specialisaties.join(', ')) : ''}`;
  const dienstBadge = d => `<span class="badge badge-dienst" style="--k:${App.dienstKleur(d)}">${E(App.dienstNaam(d))}</span>`;
  const kop = (titel, sub, acties = '') => `<div class="pagina-kop"><div><h1>${titel}</h1>${sub ? `<p>${sub}</p>` : ''}</div><div style="display:flex;gap:8px">${acties}</div></div>`;
  const fout = e => App.toast(e.message, 'fout');
  const toDatetimeLocal = ts => { const d = new Date(ts); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };

  // ---------------- dashboard ----------------
  function meldingenPaneel() {
    if (!meldingen.length) return '';
    const ico = { sollicitaties: '✉', training: '✎', vacature: '✦' };
    return `<div class="kaart meldingen-kaart" style="margin-bottom:16px"><div style="display:flex;justify-content:space-between;align-items:center">
      <h3 style="margin:0">Meldingen <span class="nav-teller" style="position:static">${meldingen.length}</span></h3>
      ${meldingen.some(m => !m.vast) ? '<button class="btn-link" id="alles-gelezen">Alles gelezen</button>' : ''}</div>
      ${meldingen.map(m => `<div class="melding melding-${m.soort}">
        <span class="melding-ico">${ico[m.soort] || '•'}</span>
        <a href="${m.link}" class="melding-tekst"><b>${E(m.titel)}</b><span>${E(m.tekst || '')}</span></a>
        ${m.vast ? '' : `<button class="btn-link" data-gelezen="${E(m.sleutel)}" title="Melding verbergen">✕</button>`}</div>`).join('')}</div>`;
  }
  function koppelMeldingen() {
    main.querySelectorAll('[data-gelezen]').forEach(b => b.onclick = async () => {
      await App.api('/meldingen/gelezen', { body: { sleutel: b.dataset.gelezen } }); await laadMeldingen(); dashboard();
    });
    $('#alles-gelezen')?.addEventListener('click', async () => {
      await App.api('/meldingen/gelezen', { body: { sleutels: meldingen.filter(m => !m.vast).map(m => m.sleutel) } }); await laadMeldingen(); dashboard();
    });
  }
  async function dashboard() {
    await laadMeldingen();
    const [nieuws, trainingen, vacatures, profiel] = await Promise.all([
      App.api('/nieuws'), App.api('/trainingen'), App.api('/vacatures'), App.api('/profiel')]);
    const mijn = trainingen.filter(t => t.mijnStatus && t.starts_at > Date.now());
    const uur = new Date().getHours();
    const groet = uur < 6 ? 'Goedenacht' : uur < 12 ? 'Goedemorgen' : uur < 18 ? 'Goedemiddag' : 'Goedenavond';
    main.innerHTML = kop(`${groet}, ${E(me.displayName.split(' ')[0])}`, `${me.dienst ? E(App.dienstNaam(me.dienst)) + ' · ' : ''}${me.rang ? E(me.rang) : E(me.rolNaam)}${me.specialisaties.length ? ' · ' + E(me.specialisaties.join(', ')) : ''}`,
      App.can('nieuws.beheer') ? `<button class="btn" id="nieuw-bericht">+ Nieuwsbericht</button>` : '') +
      meldingenPaneel() +
      `<div class="raster" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr));margin-bottom:16px">
        <div class="kaart stat"><b>${mijn.length}</b><span>Komende trainingen waarvoor je bent aangemeld</span></div>
        <div class="kaart stat"><b>${profiel.certificaten.length}</b><span>Behaalde certificaten</span></div>
        <div class="kaart stat"><b>${vacatures.filter(v => v.open).length}</b><span>Open vacatures</span></div>
        <div class="kaart stat"><b style="color:${me.gekoppeld ? 'var(--groen)' : 'var(--rood)'}">${me.gekoppeld ? 'Gekoppeld' : 'Niet gekoppeld'}</b><span>FiveM-account ${me.gekoppeld ? '' : '— <a href="#profiel">nu koppelen</a>'}</span></div>
      </div>
      <div class="raster-2">
        <div class="kaart"><h3>Nieuws en mededelingen</h3>${nieuws.length ? nieuws.map(n => `
          <div class="lijst-item"><div style="display:flex;justify-content:space-between;gap:10px"><h4 style="margin:0">${E(n.title)}</h4>
          ${App.can('nieuws.beheer') ? `<button class="btn-link" data-del-nieuws="${n.id}" style="color:var(--rood)">Verwijderen</button>` : ''}</div>
          <div class="meta">${dienstBadge(n.dienst)}<span>${App.fmtDateTime(n.created_at)}</span>${n.author ? `<span>${E(n.author)}</span>` : ''}</div>
          <div class="prose">${App.md(n.body)}</div></div>`).join('') : '<div class="leeg">Nog geen nieuws.</div>'}</div>
        <div class="kaart"><h3>Mijn trainingen</h3>${mijn.length ? mijn.map(t => `<div class="lijst-item"><b>${E(t.title)}</b>
          <div class="meta"><span>${App.fmtDateTime(t.starts_at)}</span><span>${E(t.location)}</span></div></div>`).join('') : `<p class="hint">Je bent nergens voor aangemeld. <a href="#trainingen">Bekijk trainingen</a></p>`}
          <h3 style="margin-top:18px">Snel naar</h3>
          <div style="display:grid;gap:8px">${App.can('gms') ? '<a class="btn btn-oranje" href="/gms">GMS openen</a>' : ''}${me.rechten.includes('citygis') ? '<a class="btn btn-oranje" href="/citygis">CityGIS openen</a>' : ''}<a class="btn btn-licht" href="/kaart">Live kaart</a><a class="btn btn-licht" href="#handboeken">Handboeken</a></div>
        </div>
      </div>`;
    koppelMeldingen();
    $('#nieuw-bericht')?.addEventListener('click', () => {
      const m = App.modal(`<h2>Nieuwsbericht</h2><form><label>Titel</label><input type="text" name="title" required>
        <label>Voor</label><select name="dienst">${App.dienstOptions(App.can('*') ? '' : me.dienst, { algemeen: true })}</select>
        <label>Bericht (markdown toegestaan)</label><textarea name="body" required></textarea>
        <div class="modal-acties"><button class="btn">Plaatsen</button></div></form>`);
      m.el.querySelector('form').onsubmit = async e => { e.preventDefault();
        try { await App.api('/nieuws', { body: App.formData(e.target) }); m.close(); dashboard(); } catch (err) { fout(err); } };
    });
    main.querySelectorAll('[data-del-nieuws]').forEach(b => b.onclick = async () => {
      if (!confirm('Bericht verwijderen?')) return;
      try { await App.api('/nieuws/' + b.dataset.delNieuws, { method: 'DELETE' }); dashboard(); } catch (e) { fout(e); }
    });
  }

  // ---------------- trainingen ----------------
  let trainingFilter = '';
  async function trainingen() {
    const lijst = await App.api('/trainingen');
    const komend = lijst.filter(t => t.starts_at + t.duration_min * 60000 > Date.now());
    const zichtbaar = komend.filter(t => !trainingFilter || (trainingFilter === 'mijn' ? t.mijnStatus : (t.dienst || '') === trainingFilter));
    main.innerHTML = kop('Trainingen', 'Meld je aan voor trainingen en bekijk je resultaten.',
      App.can('trainingen.beheer') ? `<button class="btn" id="nieuwe-training">+ Training plannen</button>` : '') +
      `<div class="filters">${[['', 'Alle'], ['mijn', 'Mijn aanmeldingen'], ...Object.entries(App.meta.diensten).map(([k, v]) => [k, v.naam])]
        .map(([k, t]) => `<button class="chip ${trainingFilter === k ? 'actief' : ''}" data-f="${k}">${E(t)}</button>`).join('')}</div>
      <div class="kaart">${zichtbaar.length ? zichtbaar.map(t => {
        const d = new Date(t.starts_at);
        const vol = t.aanmeldingen >= t.capacity;
        const statusBadge = t.mijnStatus ? `<span class="badge ${t.mijnStatus === 'geslaagd' ? 'badge-groen' : t.mijnStatus.includes('niet') || t.mijnStatus === 'afwezig' ? 'badge-rood' : 'badge-blauw'}">${E(t.mijnStatus)}</span>` : '';
        return `<div class="lijst-item training">
          <div class="training-datum"><b>${d.getDate()}</b><span>${d.toLocaleDateString('nl-NL', { month: 'short' })}</span></div>
          <div style="flex:1;min-width:0">
            <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><h3 style="margin:0;font-size:17px">${E(t.title)} ${statusBadge}</h3>
              <div style="display:flex;gap:6px;flex-wrap:wrap">
                ${t.mijnStatus === 'aangemeld' ? `<button class="btn btn-licht btn-klein" data-af="${t.id}">Afmelden</button>`
                  : !t.mijnStatus && t.magAanmelden ? `<button class="btn btn-groen btn-klein" data-aan="${t.id}" ${vol ? 'disabled' : ''}>${vol ? 'Vol' : 'Aanmelden'}</button>` : ''}
                ${t.magBeheren ? `<button class="btn btn-licht btn-klein" data-deeln="${t.id}">Deelnemers</button><button class="btn btn-licht btn-klein" data-edit="${t.id}">Bewerken</button>` : ''}
              </div></div>
            <div class="meta">${dienstBadge(t.dienst)}<span>🕑 ${App.fmtTime(t.starts_at)} (${t.duration_min} min)</span><span>📍 ${E(t.location || 'n.t.b.')}</span>
              ${t.instructeur ? `<span>👤 ${E(t.instructeur)}</span>` : ''}${t.certificate ? `<span>🎓 ${E(t.certificate)}</span>` : ''}${t.specialisatie ? `<span class="badge badge-spec">Geeft specialisatie: ${E(t.specialisatie)}</span>` : ''}</div>
            ${t.description ? `<p style="margin:6px 0 0">${E(t.description)}</p>` : ''}
            <div class="hint" style="margin-top:6px">${t.aanmeldingen} / ${t.capacity} plaatsen bezet</div>
            <div class="balk"><i style="width:${Math.min(100, t.aanmeldingen / t.capacity * 100)}%;${vol ? 'background:var(--rood)' : ''}"></i></div>
          </div></div>`;
      }).join('') : '<div class="leeg">Geen trainingen gevonden.</div>'}</div>`;
    main.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { trainingFilter = b.dataset.f; trainingen(); });
    main.querySelectorAll('[data-aan]').forEach(b => b.onclick = async () => {
      try { await App.api(`/trainingen/${b.dataset.aan}/aanmelden`, { body: {} }); App.toast('Je bent aangemeld.', 'ok'); trainingen(); } catch (e) { fout(e); } });
    main.querySelectorAll('[data-af]').forEach(b => b.onclick = async () => {
      try { await App.api(`/trainingen/${b.dataset.af}/afmelden`, { body: {} }); App.toast('Je bent afgemeld.'); trainingen(); } catch (e) { fout(e); } });
    main.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => trainingForm(lijst.find(t => t.id == b.dataset.edit)));
    main.querySelectorAll('[data-deeln]').forEach(b => b.onclick = () => deelnemers(lijst.find(t => t.id == b.dataset.deeln)));
    $('#nieuwe-training')?.addEventListener('click', () => trainingForm(null));
  }
  function trainingForm(t) {
    const m = App.modal(`<h2>${t ? 'Training bewerken' : 'Training plannen'}</h2><form>
      <label>Titel</label><input type="text" name="title" value="${E(t?.title)}" required>
      <div class="rij"><div><label>Dienst</label><select name="dienst">${App.dienstOptions(t ? t.dienst : (App.can('*') ? '' : me.dienst))}</select></div>
      <div><label>Certificaat bij slagen (optioneel)</label><input type="text" name="certificate" value="${E(t?.certificate)}"></div></div>
      <label>Specialisatie bij slagen (optioneel)</label><select name="specialisatie" data-spec-voor="dienst"></select>
      <div class="rij3"><div><label>Datum en tijd</label><input type="datetime-local" name="starts_at" value="${t ? toDatetimeLocal(t.starts_at) : ''}" required></div>
      <div><label>Duur (min)</label><input type="number" name="duration_min" value="${t?.duration_min || 60}" min="15"></div>
      <div><label>Max. deelnemers</label><input type="number" name="capacity" value="${t?.capacity || 10}" min="1"></div></div>
      <label>Locatie (in-game)</label><input type="text" name="location" value="${E(t?.location)}">
      <label>Omschrijving</label><textarea name="description">${E(t?.description)}</textarea>
      <div class="modal-acties">${t ? '<button type="button" class="btn btn-rood" id="del">Verwijderen</button>' : ''}<button class="btn">Opslaan</button></div></form>`);
    const f = m.el.querySelector('form');
    koppelSpecSelect(f, t?.specialisatie);
    f.onsubmit = async e => { e.preventDefault();
      const data = App.formData(f); data.starts_at = new Date(data.starts_at).toISOString(); if (t) data.id = t.id;
      try { await App.api('/trainingen', { body: data }); m.close(); App.toast('Training opgeslagen.', 'ok'); trainingen(); } catch (err) { fout(err); } };
    m.el.querySelector('#del')?.addEventListener('click', async () => {
      if (!confirm('Training verwijderen? Alle aanmeldingen vervallen.')) return;
      try { await App.api('/trainingen/' + t.id, { method: 'DELETE' }); m.close(); trainingen(); } catch (err) { fout(err); } });
  }
  async function deelnemers(t) {
    const lijst = await App.api(`/trainingen/${t.id}/deelnemers`);
    const opties = ['aangemeld', 'aanwezig', 'geslaagd', 'niet geslaagd', 'afwezig'];
    const m = App.modal(`<h2>Deelnemers — ${E(t.title)}</h2><p class="hint">${App.fmtDateTime(t.starts_at)} · ${lijst.length}/${t.capacity}${t.certificate ? ` · Bij “geslaagd” krijgt de deelnemer het certificaat <b>${E(t.certificate)}</b>.` : ''}${t.specialisatie ? ` En de specialisatie <b>${E(t.specialisatie)}</b>.` : ''}</p>
      ${lijst.length ? `<table class="tabel"><thead><tr><th>Naam</th><th>Dienst</th><th>Rang</th><th>Resultaat</th></tr></thead><tbody>${lijst.map(d => `<tr>
        <td>${E(d.display_name)}</td><td>${E(App.dienstNaam(d.dienst))}</td><td>${E(d.rang || '—')}</td>
        <td><select data-uid="${d.user_id}">${opties.map(o => `<option ${o === d.status ? 'selected' : ''}>${o}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table>` : '<div class="leeg">Nog geen aanmeldingen.</div>'}`, { wide: true });
    m.el.querySelectorAll('select[data-uid]').forEach(s => s.onchange = async () => {
      try { await App.api(`/trainingen/${t.id}/deelnemers/${s.dataset.uid}`, { body: { status: s.value } }); App.toast('Opgeslagen.', 'ok'); } catch (e) { fout(e); } });
  }

  // ---------------- vacatures ----------------
  async function vacatures() {
    const lijst = await App.api('/vacatures');
    main.innerHTML = kop('Vacatures', me.dienst ? `Interne vacatures van ${E(App.dienstNaam(me.dienst))}.` : 'Solliciteer bij een van de hulpdiensten of de meldkamer.',
      App.can('vacatures.beheer') ? `<button class="btn" id="nieuwe-vac">+ Vacature</button>` : '') +
      `<div class="raster">${lijst.length ? lijst.map(v => `<div class="kaart" style="border-top:4px solid ${App.dienstKleur(v.dienst)};display:flex;flex-direction:column">
        <div class="meta" style="margin-bottom:6px">${dienstBadge(v.dienst)}${v.intern ? `<span class="badge badge-spec">Intern · ${E(v.specialisatie)}</span>` : '<span class="badge">Instroom</span>'}${v.open ? '' : '<span class="badge badge-rood">Gesloten</span>'}
          ${v.openSollicitaties ? `<span class="badge badge-oranje">${v.openSollicitaties} open sollicitatie(s)</span>` : ''}</div>
        <h3>${E(v.title)}</h3>${v.intern ? `<p class="hint" style="margin:0 0 6px">${v.spec_moment === 'training' ? `Na aanname volg je de training; bij het behalen krijg je de specialisatie <b>${E(v.specialisatie)}</b>.` : `Bij aanname krijg je de specialisatie <b>${E(v.specialisatie)}</b>.`}</p>` : ''}<div class="prose" style="flex:1">${App.md(v.description)}${v.requirements ? `<h4>Wat vragen we?</h4>${App.md(v.requirements)}` : ''}</div>
        <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap;align-items:center">
          ${v.mijnStatus ? `<span class="badge badge-blauw">Jouw sollicitatie: ${E(v.mijnStatus)}</span>` : ''}
          ${v.magSolliciteren && (!v.mijnStatus || ['aangenomen', 'afgewezen'].includes(v.mijnStatus)) ? `<button class="btn btn-oranje" data-sol="${v.id}">Solliciteren</button>` : ''}
          ${v.magBeheren ? `<button class="btn btn-licht btn-klein" data-edit="${v.id}">Bewerken</button>` : ''}
        </div></div>`).join('') : '<div class="kaart leeg">Er zijn op dit moment geen vacatures.</div>'}</div>`;
    main.querySelectorAll('[data-sol]').forEach(b => b.onclick = () => solliciteer(lijst.find(v => v.id == b.dataset.sol)));
    main.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => vacatureForm(lijst.find(v => v.id == b.dataset.edit)));
    $('#nieuwe-vac')?.addEventListener('click', () => vacatureForm(null));
  }
  function solliciteer(v) {
    const m = App.modal(`<h2>Solliciteren: ${E(v.title)}</h2><p class="hint">${E(App.dienstNaam(v.dienst))}</p><form>
      <div class="rij"><div><label>IC-naam</label><input type="text" name="ic_name" value="${E(me.displayName)}" required></div>
      <div><label>OOC-leeftijd</label><input type="number" name="ooc_age" min="12" max="99"></div></div>
      <div class="rij"><div><label>Discord-naam</label><input type="text" name="discord"></div>
      <div><label>Beschikbaarheid</label><input type="text" name="availability" placeholder="Bijv. doordeweeks na 19:00"></div></div>
      <label>Ervaring (RP en/of bij andere servers)</label><textarea name="experience" style="min-height:80px"></textarea>
      <label>Motivatie (min. 50 tekens)</label><textarea name="motivation" required minlength="50"></textarea>
      <div class="modal-acties"><button class="btn btn-oranje">Sollicitatie versturen</button></div></form>`, { wide: true });
    m.el.querySelector('form').onsubmit = async e => { e.preventDefault();
      try { await App.api(`/vacatures/${v.id}/solliciteer`, { body: App.formData(e.target) }); m.close(); App.toast('Sollicitatie verstuurd! Je ziet de status bij Mijn profiel.', 'ok'); vacatures(); } catch (err) { fout(err); } };
  }
  function vacatureForm(v) {
    const m = App.modal(`<h2>${v ? 'Vacature bewerken' : 'Nieuwe vacature'}</h2><form>
      <label>Functie</label><input type="text" name="title" value="${E(v?.title)}" required>
      <div class="rij"><div><label>Dienst (eenheid)</label><select name="dienst">${App.dienstOptions(v ? v.dienst : me.dienst, { algemeen: false, alleen: App.can('*') ? null : me.dienst })}</select></div>
      <div><label>Specialisatie (leeg = instroomvacature)</label><select name="specialisatie" data-spec-voor="dienst"></select></div></div>
      <label>Specialisatie toekennen</label><select name="spec_moment">
        <option value="aanname" ${v?.spec_moment !== 'training' ? 'selected' : ''}>Direct bij aanname</option>
        <option value="training" ${v?.spec_moment === 'training' ? 'selected' : ''}>Na het behalen van de training met dezelfde specialisatie</option></select>
      <p class="hint">Instroomvacatures zijn zichtbaar voor sollicitanten zonder dienst. Vacatures met een specialisatie zijn intern: alleen zichtbaar voor medewerkers van deze dienst.</p>
      <label>Omschrijving</label><textarea name="description">${E(v?.description)}</textarea>
      <label>Eisen (markdown-lijst)</label><textarea name="requirements" style="min-height:80px">${E(v?.requirements)}</textarea>
      <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="open" ${!v || v.open ? 'checked' : ''}> Vacature staat open</label>
      <div class="modal-acties">${v && App.can('*') ? '<button type="button" class="btn btn-rood" id="vac-del">Verwijderen</button>' : ''}<button class="btn">Opslaan</button></div>
      ${v && !App.can('*') ? '<p class="hint">Een vacature verwijderen kan alleen de beheerder. Zet hem op gesloten door het vinkje uit te zetten.</p>' : ''}</form>`, { wide: true });
    koppelSpecSelect(m.el.querySelector('form'), v?.specialisatie);
    m.el.querySelector('#vac-del')?.addEventListener('click', async () => {
      if (!confirm(`Vacature "${v.title}" definitief verwijderen? Alle sollicitaties op deze vacature worden ook verwijderd.`)) return;
      try { await App.api('/vacatures/' + v.id, { method: 'DELETE' }); m.close(); App.toast('Vacature verwijderd.', 'ok'); vacatures(); } catch (err) { fout(err); }
    });
    m.el.querySelector('form').onsubmit = async e => { e.preventDefault();
      const d = App.formData(e.target); if (v) d.id = v.id;
      try { await App.api('/vacatures', { body: d }); m.close(); vacatures(); } catch (err) { fout(err); } };
  }

  // ---------------- sollicitaties (beheer) ----------------
  async function sollicitaties() {
    const lijst = await App.api('/sollicitaties');
    const kleur = s => ({ ingediend: 'badge-oranje', 'in behandeling': 'badge-blauw', uitgenodigd: 'badge-blauw', aangenomen: 'badge-groen', afgewezen: 'badge-rood' }[s] || '');
    main.innerHTML = kop('Sollicitaties', 'Bij “aangenomen” wordt de kandidaat aan de dienst gekoppeld met de laagste rang, of krijgt de specialisatie van de interne vacature.') +
      `<div class="kaart">${lijst.length ? `<table class="tabel"><thead><tr><th>Kandidaat</th><th>Functie</th><th>Ingediend</th><th>Status</th><th></th></tr></thead><tbody>
      ${lijst.map(a => `<tr><td><b>${E(a.ic_name)}</b><br><span class="hint">${E(a.username)}</span></td><td>${E(a.vacature)}<br>${dienstBadge(a.dienst)}${a.specialisatie ? ` <span class="badge badge-spec">${E(a.specialisatie)}</span>` : ''}</td>
        <td>${App.fmtDateTime(a.created_at)}</td><td><span class="badge ${kleur(a.status)}">${E(a.status)}</span>${a.reviewer ? `<br><span class="hint">${E(a.reviewer)}</span>` : ''}</td>
        <td><button class="btn btn-licht btn-klein" data-open="${a.id}">Bekijken</button></td></tr>`).join('')}</tbody></table>` : '<div class="leeg">Geen sollicitaties.</div>'}</div>`;
    main.querySelectorAll('[data-open]').forEach(b => b.onclick = () => {
      const a = lijst.find(x => x.id == b.dataset.open);
      const m = App.modal(`<h2>${E(a.ic_name)} — ${E(a.vacature)}</h2>
        <div class="meta">${dienstBadge(a.dienst)}<span>Account: ${E(a.username)}</span>${a.ooc_age ? `<span>OOC ${a.ooc_age} jaar</span>` : ''}${a.discord ? `<span>Discord: ${E(a.discord)}</span>` : ''}</div>
        <h4 style="margin-top:14px">Motivatie</h4><p style="white-space:pre-wrap">${E(a.motivation)}</p>
        ${a.experience ? `<h4>Ervaring</h4><p style="white-space:pre-wrap">${E(a.experience)}</p>` : ''}
        ${a.availability ? `<h4>Beschikbaarheid</h4><p>${E(a.availability)}</p>` : ''}
        <form><label>Status</label><select name="status">${['ingediend', 'in behandeling', 'uitgenodigd', 'aangenomen', 'afgewezen'].map(s => `<option ${s === a.status ? 'selected' : ''}>${s}</option>`).join('')}</select>
        <label>Notitie voor kandidaat</label><textarea name="notes" style="min-height:70px" placeholder="Bijv. uitnodiging voor gesprek zaterdag 20:00">${E(a.reviewer_notes)}</textarea>
        <div class="modal-acties"><button class="btn">Opslaan</button></div></form>`, { wide: true });
      m.el.querySelector('form').onsubmit = async e => { e.preventDefault();
        try { await App.api('/sollicitaties/' + a.id, { body: App.formData(e.target) }); m.close(); App.toast('Sollicitatie bijgewerkt.', 'ok'); sollicitaties(); } catch (err) { fout(err); } };
    });
  }

  // ---------------- handboeken ----------------
  async function handboeken(id, q = '') {
    const lijst = await App.api('/handboeken' + (q ? `?q=${encodeURIComponent(q)}` : ''));
    let artikel = null;
    if (id) artikel = await App.api('/handboeken/' + id).catch(() => null);
    const perCat = {};
    for (const h of lijst) (perCat[h.category] ||= []).push(h);
    const markeer = (t) => q ? E(t).replace(new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), m => `<mark>${m}</mark>`) : E(t);
    main.innerHTML = kop('Handboeken', 'Procedures en werkinstructies, doorzoekbaar.', App.can('handboeken.beheer') ? `<button class="btn" id="nieuw-hb">+ Handboek</button>` : '') +
      `<div class="handboek"><div class="kaart hb-lijst" style="padding:12px">
        <input type="search" id="hb-zoek" placeholder="Zoek in handboeken…" value="${E(q)}">
        ${Object.entries(perCat).map(([c, hs]) => `<div class="cat">${E(c)}</div>${hs.map(h => `<a href="#handboeken/${h.id}" class="${artikel?.id === h.id ? 'actief' : ''}">${markeer(h.title)}
          <span class="badge badge-dienst" style="--k:${App.dienstKleur(h.dienst)};font-size:10px;padding:0 6px">${E(h.dienst ? App.dienstNaam(h.dienst).split(' ')[0] : 'Alg.')}</span>
          ${h.fragment ? `<div class="hint">…${markeer(h.fragment)}…</div>` : ''}</a>`).join('')}`).join('') || '<div class="leeg">Niets gevonden.</div>'}
      </div><div class="kaart prose" id="hb-artikel">${artikel ? `
        <div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start"><div class="meta">${dienstBadge(artikel.dienst)}<span>${E(artikel.category)}</span>
        <span>Bijgewerkt ${App.fmtDateTime(artikel.updated_at)}${artikel.bewerktDoor ? ` door ${E(artikel.bewerktDoor)}` : ''}</span></div>
        ${artikel.magBeheren ? `<button class="btn btn-licht btn-klein" id="hb-edit">Bewerken</button>` : ''}</div>
        <h2 style="margin-top:12px">${E(artikel.title)}</h2>${App.md(artikel.body)}` : '<div class="leeg">Kies een handboek uit de lijst.</div>'}</div></div>`;
    const zoek = $('#hb-zoek');
    let tmr;
    zoek.oninput = () => { clearTimeout(tmr); tmr = setTimeout(() => handboeken(artikel?.id, zoek.value.trim()).then(() => { const z = $('#hb-zoek'); z.focus(); z.setSelectionRange(z.value.length, z.value.length); }), 300); };
    $('#hb-edit')?.addEventListener('click', () => handboekForm(artikel));
    $('#nieuw-hb')?.addEventListener('click', () => handboekForm(null));
  }
  function handboekForm(h) {
    const m = App.modal(`<h2>${h ? 'Handboek bewerken' : 'Nieuw handboek'}</h2><form>
      <label>Titel</label><input type="text" name="title" value="${E(h?.title)}" required>
      <div class="rij"><div><label>Categorie</label><input type="text" name="category" value="${E(h?.category || 'Procedures')}"></div>
      <div><label>Dienst</label><select name="dienst">${App.dienstOptions(h ? h.dienst : (App.can('*') ? '' : me.dienst))}</select></div></div>
      <div class="rij"><div><label>Inhoud (markdown: # kop, **vet**, - lijst, | tabel |)</label><textarea name="body" style="min-height:340px;font-family:Consolas,monospace;font-size:13px">${E(h?.body)}</textarea></div>
      <div><label>Voorbeeld</label><div class="prose kaart" id="voorbeeld" style="min-height:340px;max-height:340px;overflow:auto;padding:12px"></div></div></div>
      <div class="modal-acties">${h ? '<button type="button" class="btn btn-rood" id="del">Verwijderen</button>' : ''}<button class="btn">Opslaan</button></div></form>`, { wide: true });
    const ta = m.el.querySelector('textarea'), vb = m.el.querySelector('#voorbeeld');
    const upd = () => { vb.innerHTML = App.md(ta.value); };
    ta.oninput = upd; upd();
    m.el.querySelector('form').onsubmit = async e => { e.preventDefault();
      const d = App.formData(e.target); if (h) d.id = h.id;
      try { const r = await App.api('/handboeken', { body: d }); m.close(); location.hash = 'handboeken/' + r.id; route(); } catch (err) { fout(err); } };
    m.el.querySelector('#del')?.addEventListener('click', async () => {
      if (!confirm('Handboek verwijderen?')) return;
      try { await App.api('/handboeken/' + h.id, { method: 'DELETE' }); m.close(); location.hash = 'handboeken'; } catch (err) { fout(err); } });
  }

  // ---------------- personeel ----------------
  let personeelTab = 'medewerkers';
  async function personeel() {
    const { personeel: lijst, toegestaneRangen, certificaten: alleCerts } = await App.api('/personeel');
    const groepen = {};
    for (const u of lijst) (groepen[u.dienst || ''] ||= []).push(u);
    const volgorde = [...Object.keys(App.meta.diensten), ''];
    const tabs = `<div class="filters">${[['medewerkers', 'Medewerkers'], ['certificaten', 'Certificaten']].map(([k, t]) =>
      `<button class="chip ${personeelTab === k ? 'actief' : ''}" data-ptab="${k}">${t}</button>`).join('')}</div>`;
    let inhoud;
    if (personeelTab === 'certificaten') {
      const medewerkers = lijst.filter(u => u.dienst);
      inhoud = `<div class="kaart" style="overflow:auto">${alleCerts.length ? `<table class="tabel cert-matrix"><thead><tr><th>Medewerker</th>${alleCerts.map(c => `<th title="${E(c)}">${E(c)}</th>`).join('')}<th>Totaal</th></tr></thead><tbody>
        ${medewerkers.map(u => { const heeft = new Map(u.certificaten.map(c => [c.naam, c.datum]));
          return `<tr><td><span class="dienst-streep-i" style="--k:${App.dienstKleur(u.dienst)}"></span><b>${E(u.display_name)}</b><br><span class="hint">${E(u.rang || '')}</span></td>
          ${alleCerts.map(c => heeft.has(c) ? `<td class="cert-ja" title="Behaald op ${App.fmtDate(heeft.get(c))}">✓<small>${new Date(heeft.get(c)).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })}</small></td>` : '<td class="cert-nee">—</td>').join('')}
          <td><b>${u.certificaten.length}</b></td></tr>`; }).join('')}</tbody></table>` : '<div class="leeg">Er zijn nog geen trainingen met een certificaat.</div>'}</div>
        <p class="hint">Een certificaat wordt toegekend als een instructeur de deelnemer bij een training op “geslaagd” zet.</p>`;
    } else {
      inhoud = volgorde.filter(d => groepen[d]).map(d => { const us = groepen[d]; return `
      <div class="kaart" style="margin-bottom:16px;border-left:5px solid ${d ? App.dienstKleur(d) : '#aab3c0'}"><h3>${E(d ? App.dienstNaam(d) : 'Sollicitanten (nog geen dienst)')} <span class="hint">(${us.length})</span></h3>
      <table class="tabel"><thead><tr><th>Naam</th><th>Rang</th><th>Specialisaties</th><th>Certificaten</th><th>Rol</th><th>FiveM</th><th></th></tr></thead><tbody>
      ${us.map(u => `<tr><td><b>${E(u.display_name)}</b><br><span class="hint">${E(u.username)}</span></td>
        <td>${u.rang ? `<span class="rang">${E(u.rang)}</span>` : '—'}</td><td>${specBadges(u.specialisaties) || '<span class="hint">—</span>'}</td>
        <td>${u.certificaten.length ? u.certificaten.map(c => `<span class="badge badge-groen" title="${E(c.training)} — ${App.fmtDate(c.datum)}">🎓 ${E(c.naam)}</span>`).join(' ') : '<span class="hint">—</span>'}</td>
        <td>${E(App.meta.rollen[u.role] || u.role)}</td><td>${u.gekoppeld ? '<span class="badge badge-groen">gekoppeld</span>' : '<span class="badge">nee</span>'}</td>
        <td>${u.magBeheren ? `<button class="btn btn-licht btn-klein" data-u="${u.id}">Beheren</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`; }).join('') ||
        '<div class="kaart leeg">Geen medewerkers gevonden.</div>';
    }
    main.innerHTML = kop('Personeel', App.can('*') ? 'Alle medewerkers per dienst, op rang.' : `Medewerkers van ${E(App.dienstNaam(me.dienst))}, op rang.`) + tabs + inhoud;
    main.querySelectorAll('[data-ptab]').forEach(b => b.onclick = () => { personeelTab = b.dataset.ptab; personeel(); });
    main.querySelectorAll('[data-u]').forEach(b => b.onclick = () => {
      const u = lijst.find(x => x.id == b.dataset.u);
      const admin = App.can('*');
      const rollen = Object.entries(App.meta.rollen).filter(([k]) => admin || !['admin', 'leiding'].includes(k) || k === u.role);
      const diensten = Object.entries(App.meta.diensten).filter(([k]) => admin || k === me.dienst || k === u.dienst);
      const m = App.modal(`<h2>${E(u.display_name)}</h2><form>
        <div class="rij"><div><label>Dienst</label><select name="dienst">${admin || !u.dienst ? '<option value="">Geen dienst (sollicitant)</option>' : ''}${diensten.map(([k, v]) => `<option value="${k}" ${k === u.dienst ? 'selected' : ''}>${E(v.naam)}</option>`).join('')}</select></div>
        <div><label>Rol (rechten intranet)</label><select name="role">${rollen.map(([k, v]) => `<option value="${k}" ${k === u.role ? 'selected' : ''}>${E(v)}</option>`).join('')}</select></div></div>
        <label>Rang</label><select name="rang"></select>
        <p class="hint" id="rang-hint"></p>
        <label>Specialisaties</label><div id="specs" class="spec-grid"></div>
        <p class="hint">Rollen: Medewerker = intranet · Instructeur = trainingen beheren · Leidinggevende = eigen dienst beheren. Het GMS is alleen voor de dienst Meldkamer.</p>
        <div class="modal-acties"><button class="btn">Opslaan</button></div></form>
        <div class="account-beheer">
          <h3>Account</h3>
          <div class="rij" style="align-items:end"><div><label>Nieuw wachtwoord (min. 8 tekens)</label><input type="password" id="nieuw-pw" autocomplete="new-password"></div>
            <div><button class="btn btn-licht" id="pw-reset" type="button">Wachtwoord instellen</button></div></div>
          <p class="hint">De gebruiker wordt overal uitgelogd en logt daarna in met het nieuwe wachtwoord.</p>
          ${admin ? `<button class="btn btn-rood" id="acc-del" type="button" style="margin-top:6px">Account verwijderen</button>` : ''}
        </div>`, { wide: true });
      const f = m.el.querySelector('form');
      const vulDienst = () => {
        const d = f.dienst.value;
        const alle = d ? App.meta.diensten[d].rangen : [];
        const mag = toegestaneRangen[d] || [];
        const huidig = d === u.dienst ? u.rang : alle[0];
        f.rang.innerHTML = d ? alle.map((r, i) => `<option value="${E(r)}" ${r === huidig ? 'selected' : ''} ${mag.includes(r) || r === huidig ? '' : 'disabled'}>${i + 1}. ${E(r)}</option>`).join('') : '<option value="">—</option>';
        f.rang.disabled = !d;
        $('#rang-hint').textContent = d && !admin ? `Je kunt rangen tot en met ${mag[mag.length - 1] || '—'} toekennen (lager dan je eigen rang).` : '';
        const specs = d ? App.meta.diensten[d].specialisaties : [];
        const heeft = d === u.dienst ? u.specialisaties : [];
        $('#specs').innerHTML = specs.length ? specs.map(sp => `<label class="spec-check"><input type="checkbox" value="${E(sp)}" ${heeft.includes(sp) ? 'checked' : ''}> ${E(sp)}</label>`).join('') : '<span class="hint">Kies eerst een dienst.</span>';
      };
      f.dienst.onchange = vulDienst; vulDienst();
      m.el.querySelector('#pw-reset').onclick = async () => {
        const pw = m.el.querySelector('#nieuw-pw').value;
        try { await App.api(`/personeel/${u.id}/wachtwoord`, { body: { wachtwoord: pw } }); m.el.querySelector('#nieuw-pw').value = ''; App.toast(`Wachtwoord van ${u.display_name} is gewijzigd.`, 'ok'); } catch (err) { fout(err); }
      };
      m.el.querySelector('#acc-del')?.addEventListener('click', async () => {
        if (!confirm(`Account van ${u.display_name} (${u.username}) definitief verwijderen? Sollicitaties, trainingsresultaten en diensten van dit account worden ook verwijderd.`)) return;
        try { await App.api('/personeel/' + u.id, { method: 'DELETE' }); m.close(); App.toast('Account verwijderd.', 'ok'); personeel(); } catch (err) { fout(err); }
      });
      f.onsubmit = async e => { e.preventDefault();
        const data = { dienst: f.dienst.value, role: f.role.value, rang: f.rang.value,
          specialisaties: [...f.querySelectorAll('#specs input:checked')].map(i => i.value) };
        try { await App.api('/personeel/' + u.id, { body: data }); m.close(); App.toast('Opgeslagen.', 'ok'); personeel(); } catch (err) { fout(err); } };
    });
  }

  // ---------------- specialisaties beheren ----------------
  async function specialisaties() {
    const lijst = await App.api('/specialisaties');
    const diensten = Object.keys(App.meta.diensten).filter(d => App.can('*') || d === me.dienst);
    main.innerHTML = kop('Specialisaties', 'Voeg specialisaties toe, wijzig de naam of verwijder ze. Wijzigingen gelden direct bij medewerkers, trainingen en vacatures.') +
      diensten.map(d => { const sp = lijst.filter(x => x.dienst === d); return `
      <div class="kaart" style="margin-bottom:16px;border-left:5px solid ${App.dienstKleur(d)}">
        <h3>${E(App.dienstNaam(d))} <span class="hint">(${sp.length})</span></h3>
        <table class="tabel"><thead><tr><th>Specialisatie</th><th>Omschrijving</th><th>Medewerkers</th><th>Gekoppeld aan</th><th></th></tr></thead><tbody>
        ${sp.map(x => `<tr><td><span class="badge badge-spec">${E(x.naam)}</span></td><td>${E(x.omschrijving || '')}</td>
          <td>${x.houders.length ? `<span title="${E(x.houders.join(', '))}">${x.houders.length} — ${E(x.houders.slice(0, 3).join(', '))}${x.houders.length > 3 ? '…' : ''}</span>` : '<span class="hint">niemand</span>'}</td>
          <td class="hint">${x.trainingen} training(en), ${x.vacatures} vacature(s)</td>
          <td style="white-space:nowrap">${x.magBeheren ? `<button class="btn btn-licht btn-klein" data-spedit="${x.id}">Wijzigen</button> <button class="btn btn-licht btn-klein" data-spdel="${x.id}" style="color:var(--rood)">Verwijderen</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="hint">Nog geen specialisaties.</td></tr>'}</tbody></table>
        <form class="spec-nieuw" data-dienst="${d}"><input type="text" name="naam" placeholder="Nieuwe specialisatie, bijv. Drone-operator" required maxlength="60">
          <input type="text" name="omschrijving" placeholder="Omschrijving (optioneel)" maxlength="300"><button class="btn btn-klein">+ Toevoegen</button></form></div>`; }).join('');
    main.querySelectorAll('.spec-nieuw').forEach(f => f.onsubmit = async e => { e.preventDefault();
      try { await App.api('/specialisaties', { body: { dienst: f.dataset.dienst, ...App.formData(f) } }); await App.loadMeta(); App.toast('Specialisatie toegevoegd.', 'ok'); specialisaties(); } catch (err) { fout(err); } });
    main.querySelectorAll('[data-spedit]').forEach(b => b.onclick = () => {
      const x = lijst.find(y => y.id == b.dataset.spedit);
      const m = App.modal(`<h2>Specialisatie wijzigen</h2><form><label>Naam</label><input type="text" name="naam" value="${E(x.naam)}" required maxlength="60">
        <label>Omschrijving</label><input type="text" name="omschrijving" value="${E(x.omschrijving)}" maxlength="300">
        <p class="hint">Een nieuwe naam wordt ook bijgewerkt bij ${x.houders.length} medewerker(s), ${x.trainingen} training(en) en ${x.vacatures} vacature(s).</p>
        <div class="modal-acties"><button class="btn">Opslaan</button></div></form>`);
      m.el.querySelector('form').onsubmit = async e => { e.preventDefault();
        try { await App.api('/specialisaties/' + x.id, { body: App.formData(e.target) }); await App.loadMeta(); m.close(); App.toast('Opgeslagen.', 'ok'); specialisaties(); } catch (err) { fout(err); } };
    });
    main.querySelectorAll('[data-spdel]').forEach(b => b.onclick = async () => {
      const x = lijst.find(y => y.id == b.dataset.spdel);
      if (!confirm(`Specialisatie "${x.naam}" verwijderen? Deze wordt ook weggehaald bij ${x.houders.length} medewerker(s) en losgekoppeld van trainingen en vacatures.`)) return;
      try { await App.api('/specialisaties/' + x.id, { method: 'DELETE' }); await App.loadMeta(); App.toast('Verwijderd.', 'ok'); specialisaties(); } catch (err) { fout(err); }
    });
  }

  // Specialisatie-keuzelijst die meeschakelt met de gekozen dienst in hetzelfde formulier
  function koppelSpecSelect(form, huidig) {
    const sel = form.querySelector('[data-spec-voor]');
    const bron = form.elements[sel.dataset.specVoor];
    const vul = () => {
      const specs = App.meta.diensten[bron.value]?.specialisaties || [];
      sel.innerHTML = '<option value="">— geen —</option>' + specs.map(sp => `<option ${sp === huidig ? 'selected' : ''}>${E(sp)}</option>`).join('');
      sel.disabled = !specs.length;
    };
    bron.addEventListener('change', vul); vul();
  }

  // ---------------- profiel ----------------
  async function profiel() {
    const p = await App.api('/profiel');
    const u = p.user;
    main.innerHTML = kop('Mijn profiel', `${E(u.rolNaam)}${u.dienst ? ' · ' + E(App.dienstNaam(u.dienst)) : ''}`) + `
      <div class="raster-2"><div style="display:grid;gap:16px">
        <div class="kaart"><h3>FiveM-account koppelen</h3>
          ${u.gekoppeld ? `<p><span class="badge badge-groen">Gekoppeld</span> Meld je bij aanvang van je dienst in via <a href="/citygis">CityGIS</a>. Zodra de meldkamer je een roepnummer geeft, log je in-game in met <code>/inloggen &lt;roepnummer&gt;</code>.</p>
            <button class="btn btn-licht btn-klein" id="ontkoppel">Ontkoppelen</button>` : `
            <p>Koppel je account om in dienst te kunnen gaan en op de kaart als eenheid te verschijnen.</p>
            <ol><li>Klik op <b>Code aanmaken</b>.</li><li>Typ in-game <code>/koppel CODE</code>.</li><li>Ververs deze pagina.</li></ol>
            <div id="code-vak">${p.koppelcode ? `<div class="koppelcode">${E(p.koppelcode)}</div>` : ''}</div>
            <button class="btn btn-oranje" id="maak-code" style="margin-top:10px">Code aanmaken</button><p class="hint">Een code is 10 minuten geldig.</p>`}
        </div>
        <div class="kaart"><h3>Mijn sollicitaties</h3>${p.sollicitaties.length ? p.sollicitaties.map(a => `<div class="lijst-item"><b>${E(a.title)}</b> <span class="badge">${E(a.status)}</span>
          <div class="meta">${App.fmtDateTime(a.created_at)}</div>${a.reviewer_notes ? `<p style="margin:6px 0 0" class="hint">💬 ${E(a.reviewer_notes)}</p>` : ''}</div>`).join('') : '<p class="hint">Nog geen sollicitaties. <a href="#vacatures">Bekijk vacatures</a></p>'}</div>
      </div><div style="display:grid;gap:16px;align-content:start">
        <div class="kaart"><h3>Gegevens</h3><form id="f-naam"><label>Weergavenaam</label><input type="text" name="displayName" value="${E(u.displayName)}">
          <button class="btn btn-klein" style="margin-top:10px">Opslaan</button></form>
          <p class="hint" style="margin-top:12px">Gebruikersnaam: ${E(u.username)}</p>
          ${u.dienst ? `<p style="margin:6px 0 0">${dienstBadge(u.dienst)} <span class="rang">${E(u.rang || '')}</span></p><div style="margin-top:6px">${specBadges(u.specialisaties)}</div>` : ''}</div>
        <div class="kaart"><h3>Certificaten</h3>${p.certificaten.length ? p.certificaten.map(c => `<div class="lijst-item">🎓 <b>${E(c.certificate || c.title)}</b><div class="meta">${E(c.title)} · ${App.fmtDate(c.starts_at)}</div></div>`).join('') : '<p class="hint">Nog geen certificaten.</p>'}</div>
        <div class="kaart"><h3>Wachtwoord wijzigen</h3><form id="f-pw"><label>Huidig wachtwoord</label><input type="password" name="current" required>
          <label>Nieuw wachtwoord</label><input type="password" name="next" minlength="8" required><button class="btn btn-klein" style="margin-top:10px">Wijzigen</button></form></div>
      </div></div>`;
    $('#maak-code')?.addEventListener('click', async () => {
      const r = await App.api('/profiel/koppelcode', { body: {} });
      $('#code-vak').innerHTML = `<div class="koppelcode">${E(r.code)}</div><p>Typ in-game: <code>/koppel ${E(r.code)}</code></p>`;
    });
    $('#ontkoppel')?.addEventListener('click', async () => {
      if (!confirm('FiveM-account ontkoppelen?')) return;
      await App.api('/profiel/ontkoppel', { body: {} }); await App.loadMeta(); Object.assign(me, App.meta.user); profiel();
    });
    $('#f-naam').onsubmit = async e => { e.preventDefault(); try { await App.api('/profiel', { body: App.formData(e.target) }); App.toast('Opgeslagen.', 'ok'); } catch (err) { fout(err); } };
    $('#f-pw').onsubmit = async e => { e.preventDefault(); try { await App.api('/auth/password', { body: App.formData(e.target) }); e.target.reset(); App.toast('Wachtwoord gewijzigd.', 'ok'); } catch (err) { fout(err); } };
  }

  // ---------------- router ----------------
  async function route() {
    const [pagina, arg] = (location.hash.slice(1) || (intranet ? 'dashboard' : 'vacatures')).split('/');
    const item = navItems.find(n => n[0] === pagina && n[3]);
    const p = item ? pagina : (intranet ? 'dashboard' : 'vacatures');
    renderNav(p);
    try {
      ({ dashboard, trainingen, vacatures, handboeken: () => handboeken(arg), personeel, specialisaties, sollicitaties, profiel })[p]();
      if (p !== 'dashboard') laadMeldingen();
    } catch (e) { fout(e); }
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', route);
  window.addEventListener('unhandledrejection', e => { if (e.reason?.message) fout(e.reason); });
  route();
})();
