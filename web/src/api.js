'use strict';
// API voor accounts, intranet en beheer
const express = require('express');
const crypto = require('node:crypto');
const { db, laadSpecialisaties } = require('./db');
const config = require('./config');
const A = require('./auth');

const r = express.Router();
const now = () => Date.now();
const str = (v, max = 200) => (v == null ? '' : String(v).trim().slice(0, max));
const dienstOrNull = v => (v && config.diensten[v] ? v : null);
const isAdmin = u => A.can(u, '*') && config.rollen[u.role]?.rechten.includes('*');
function canManage(user, recht, dienst) {
  if (!A.can(user, recht)) return false;
  return isAdmin(user) || !dienst || user.dienst === dienst;
}
// Zichtbaarheid per dienst: algemeen + eigen dienst. De meldkamer ziet handboeken en nieuws van alle diensten.
function ziet(user, dienst, meldkamerAlles = false) {
  return !dienst || isAdmin(user) || user.dienst === dienst || (meldkamerAlles && user.dienst === 'meldkamer');
}
const specOk = (dienst, spec) => !!spec && !!config.diensten[dienst]?.specialisaties.includes(spec);
function voegSpecToe(userId, spec) {
  const u = db.prepare('SELECT specialisaties FROM users WHERE id = ?').get(userId);
  const lijst = A.specs(u);
  if (!lijst.includes(spec)) lijst.push(spec);
  db.prepare('UPDATE users SET specialisaties = ? WHERE id = ?').run(JSON.stringify(lijst), userId);
}
// Een vacature is zichtbaar voor: beheerder; medewerkers van die dienst; sollicitanten zonder dienst (alleen instroomvacatures)
function vacatureZichtbaar(user, v) {
  if (isAdmin(user)) return true;
  if (user.dienst) return v.dienst === user.dienst;
  return !v.specialisatie;
}
const wrap = fn => (req, res) => {
  try { fn(req, res); } catch (e) { console.error(e); res.status(500).json({ error: 'Er ging iets mis op de server.' }); }
};

// ---------- algemeen ----------
r.get('/meta', (req, res) => {
  res.json({
    serverName: config.serverName, connect: config.connect, diensten: config.diensten,
    statussen: config.statussen, classificaties: config.classificaties,
    prioSchalen: config.prioSchalen, grip: config.grip, portofoon: config.portofoon,
    rollen: Object.fromEntries(Object.entries(config.rollen).map(([k, v]) => [k, v.naam])),
    user: A.publicUser(req.user)
  });
});

// ---------- accounts ----------
r.post('/auth/register', wrap((req, res) => {
  const username = str(req.body.username, 32);
  const password = String(req.body.password || '');
  const displayName = str(req.body.displayName, 48) || username;
  if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(username)) return res.status(400).json({ error: 'Gebruikersnaam: 3–32 tekens, alleen letters, cijfers, _ . -' });
  if (password.length < 8) return res.status(400).json({ error: 'Wachtwoord moet minimaal 8 tekens zijn.' });
  if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) return res.status(400).json({ error: 'Deze gebruikersnaam is al in gebruik.' });
  const first = db.prepare('SELECT COUNT(*) c FROM users').get().c === 0;
  const info = db.prepare('INSERT INTO users(username, password_hash, display_name, role, created_at) VALUES(?,?,?,?,?)')
    .run(username, A.hashPassword(password), displayName, first ? 'admin' : 'gebruiker', now());
  const token = A.createSession(Number(info.lastInsertRowid));
  A.setSessionCookie(res, token);
  res.json({ ok: true, eersteGebruiker: first });
}));

r.post('/auth/login', wrap((req, res) => {
  const username = str(req.body.username, 32);
  if (A.loginRateLimited(req.ip + '|' + username.toLowerCase())) return res.status(429).json({ error: 'Te veel pogingen. Probeer het over 10 minuten opnieuw.' });
  const u = db.prepare('SELECT id, password_hash FROM users WHERE username = ?').get(username);
  if (!u || !A.verifyPassword(String(req.body.password || ''), u.password_hash)) return res.status(401).json({ error: 'Onjuiste gebruikersnaam of wachtwoord.' });
  A.setSessionCookie(res, A.createSession(u.id));
  res.json({ ok: true });
}));

r.post('/auth/logout', (req, res) => {
  if (req.sessionToken) A.destroySession(req.sessionToken);
  A.clearSessionCookie(res);
  res.json({ ok: true });
});

r.post('/auth/password', A.requireLogin, wrap((req, res) => {
  const u = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
  if (!A.verifyPassword(String(req.body.current || ''), u.password_hash)) return res.status(400).json({ error: 'Huidig wachtwoord klopt niet.' });
  if (String(req.body.next || '').length < 8) return res.status(400).json({ error: 'Nieuw wachtwoord moet minimaal 8 tekens zijn.' });
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(A.hashPassword(String(req.body.next)), req.user.id);
  res.json({ ok: true });
}));

// ---------- profiel & FiveM-koppeling ----------
r.get('/profiel', A.requireLogin, wrap((req, res) => {
  const certs = db.prepare(`SELECT t.title, t.certificate, t.starts_at FROM training_signups s JOIN trainings t ON t.id = s.training_id
    WHERE s.user_id = ? AND s.status = 'geslaagd' ORDER BY t.starts_at DESC`).all(req.user.id);
  const sollicitaties = db.prepare(`SELECT a.id, a.status, a.created_at, a.reviewer_notes, v.title FROM applications a
    JOIN vacancies v ON v.id = a.vacancy_id WHERE a.user_id = ? ORDER BY a.created_at DESC`).all(req.user.id);
  const u = db.prepare('SELECT link_code, link_code_expires FROM users WHERE id = ?').get(req.user.id);
  res.json({ user: A.publicUser(req.user), certificaten: certs, sollicitaties,
    koppelcode: u.link_code && u.link_code_expires > now() ? u.link_code : null, koppelcodeVerloopt: u.link_code_expires });
}));

r.post('/profiel/koppelcode', A.requireLogin, wrap((req, res) => {
  const code = crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 6);
  db.prepare('UPDATE users SET link_code = ?, link_code_expires = ? WHERE id = ?').run(code, now() + 10 * 60000, req.user.id);
  res.json({ code, verloopt: now() + 10 * 60000 });
}));

r.post('/profiel/ontkoppel', A.requireLogin, wrap((req, res) => {
  db.prepare('UPDATE users SET fivem_license = NULL WHERE id = ?').run(req.user.id);
  res.json({ ok: true });
}));

r.post('/profiel', A.requireLogin, wrap((req, res) => {
  const name = str(req.body.displayName, 48);
  if (name) db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(name, req.user.id);
  res.json({ ok: true });
}));

// ---------- nieuws ----------
r.get('/nieuws', A.requireRight('intranet'), wrap((req, res) => {
  const rows = db.prepare(`SELECT n.*, u.display_name author FROM news n LEFT JOIN users u ON u.id = n.author_id
    ORDER BY n.created_at DESC LIMIT 60`).all();
  res.json(rows.filter(n => ziet(req.user, n.dienst, true)).slice(0, 30));
}));
r.post('/nieuws', A.requireRight('nieuws.beheer'), wrap((req, res) => {
  const dienst = dienstOrNull(req.body.dienst);
  if (!canManage(req.user, 'nieuws.beheer', dienst)) return res.status(403).json({ error: 'Alleen voor je eigen dienst.' });
  const title = str(req.body.title, 120), body = str(req.body.body, 10000);
  if (!title || !body) return res.status(400).json({ error: 'Titel en tekst zijn verplicht.' });
  db.prepare('INSERT INTO news(title, body, dienst, author_id, created_at) VALUES(?,?,?,?,?)').run(title, body, dienst, req.user.id, now());
  res.json({ ok: true });
}));
r.delete('/nieuws/:id', A.requireRight('nieuws.beheer'), wrap((req, res) => {
  const n = db.prepare('SELECT dienst FROM news WHERE id = ?').get(req.params.id);
  if (!n || !canManage(req.user, 'nieuws.beheer', n.dienst)) return res.status(403).json({ error: 'Niet toegestaan.' });
  db.prepare('DELETE FROM news WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
}));

// ---------- trainingen ----------
r.get('/trainingen', A.requireRight('intranet'), wrap((req, res) => {
  const rows = db.prepare(`SELECT t.*, u.display_name instructeur,
      (SELECT COUNT(*) FROM training_signups s WHERE s.training_id = t.id) aanmeldingen,
      (SELECT status FROM training_signups s WHERE s.training_id = t.id AND s.user_id = ?) mijnStatus
    FROM trainings t LEFT JOIN users u ON u.id = t.instructor_id
    WHERE t.starts_at > ? ORDER BY t.starts_at`).all(req.user.id, now() - 30 * 86400000);
  res.json(rows.filter(t => ziet(req.user, t.dienst)).map(t => ({ ...t, magBeheren: canManage(req.user, 'trainingen.beheer', t.dienst),
    magAanmelden: !t.dienst || t.dienst === req.user.dienst || isAdmin(req.user) })));
}));
r.post('/trainingen', A.requireRight('trainingen.beheer'), wrap((req, res) => {
  const b = req.body, dienst = dienstOrNull(b.dienst);
  if (!canManage(req.user, 'trainingen.beheer', dienst)) return res.status(403).json({ error: 'Alleen voor je eigen dienst.' });
  const start = Date.parse(b.starts_at);
  if (!str(b.title) || !Number.isFinite(start)) return res.status(400).json({ error: 'Titel en datum/tijd zijn verplicht.' });
  const spec = dienst && specOk(dienst, b.specialisatie) ? b.specialisatie : null;
  const vals = [str(b.title, 120), str(b.description, 5000), dienst, start, Math.max(15, Number(b.duration_min) || 60),
    str(b.location, 120), Math.max(1, Number(b.capacity) || 10), str(b.certificate, 80) || null, spec];
  if (b.id) {
    const t = db.prepare('SELECT dienst FROM trainings WHERE id = ?').get(b.id);
    if (!t || !canManage(req.user, 'trainingen.beheer', t.dienst)) return res.status(403).json({ error: 'Niet toegestaan.' });
    db.prepare('UPDATE trainings SET title=?, description=?, dienst=?, starts_at=?, duration_min=?, location=?, capacity=?, certificate=?, specialisatie=? WHERE id=?').run(...vals, b.id);
  } else {
    db.prepare('INSERT INTO trainings(title, description, dienst, starts_at, duration_min, location, capacity, certificate, specialisatie, instructor_id, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
      .run(...vals, req.user.id, now());
  }
  res.json({ ok: true });
}));
r.delete('/trainingen/:id', A.requireRight('trainingen.beheer'), wrap((req, res) => {
  const t = db.prepare('SELECT dienst FROM trainings WHERE id = ?').get(req.params.id);
  if (!t || !canManage(req.user, 'trainingen.beheer', t.dienst)) return res.status(403).json({ error: 'Niet toegestaan.' });
  db.prepare('DELETE FROM trainings WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
}));
r.post('/trainingen/:id/aanmelden', A.requireRight('intranet'), wrap((req, res) => {
  const t = db.prepare('SELECT * FROM trainings WHERE id = ?').get(req.params.id);
  if (!t) return res.status(404).json({ error: 'Training niet gevonden.' });
  if (t.starts_at < now()) return res.status(400).json({ error: 'Deze training is al begonnen.' });
  if (t.dienst && t.dienst !== req.user.dienst && !isAdmin(req.user)) return res.status(403).json({ error: `Deze training is alleen voor ${config.diensten[t.dienst].naam}.` });
  const count = db.prepare('SELECT COUNT(*) c FROM training_signups WHERE training_id = ?').get(t.id).c;
  if (count >= t.capacity) return res.status(400).json({ error: 'Deze training is vol.' });
  db.prepare('INSERT OR IGNORE INTO training_signups(training_id, user_id, created_at) VALUES(?,?,?)').run(t.id, req.user.id, now());
  res.json({ ok: true });
}));
r.post('/trainingen/:id/afmelden', A.requireRight('intranet'), wrap((req, res) => {
  db.prepare(`DELETE FROM training_signups WHERE training_id = ? AND user_id = ? AND status = 'aangemeld'`).run(req.params.id, req.user.id);
  res.json({ ok: true });
}));
r.get('/trainingen/:id/deelnemers', A.requireRight('trainingen.beheer'), wrap((req, res) => {
  const t = db.prepare('SELECT dienst FROM trainings WHERE id = ?').get(req.params.id);
  if (!t || !canManage(req.user, 'trainingen.beheer', t.dienst)) return res.status(403).json({ error: 'Niet toegestaan.' });
  res.json(db.prepare(`SELECT s.user_id, s.status, s.created_at, u.display_name, u.rang, u.dienst FROM training_signups s
    JOIN users u ON u.id = s.user_id WHERE s.training_id = ? ORDER BY s.created_at`).all(req.params.id));
}));
r.post('/trainingen/:id/deelnemers/:uid', A.requireRight('trainingen.beheer'), wrap((req, res) => {
  const t = db.prepare('SELECT dienst, specialisatie FROM trainings WHERE id = ?').get(req.params.id);
  if (!t || !canManage(req.user, 'trainingen.beheer', t.dienst)) return res.status(403).json({ error: 'Niet toegestaan.' });
  const status = ['aangemeld', 'aanwezig', 'geslaagd', 'niet geslaagd', 'afwezig'].includes(req.body.status) ? req.body.status : 'aangemeld';
  db.prepare('UPDATE training_signups SET status = ? WHERE training_id = ? AND user_id = ?').run(status, req.params.id, req.params.uid);
  // Geslaagd voor een specialisatietraining: specialisatie toekennen
  if (status === 'geslaagd' && t.specialisatie) {
    const u = db.prepare('SELECT dienst FROM users WHERE id = ?').get(req.params.uid);
    if (u?.dienst === t.dienst) voegSpecToe(Number(req.params.uid), t.specialisatie);
  }
  res.json({ ok: true });
}));

// ---------- vacatures & sollicitaties ----------
r.get('/vacatures', A.requireLogin, wrap((req, res) => {
  const rows = db.prepare(`SELECT v.*, (SELECT COUNT(*) FROM applications a WHERE a.vacancy_id = v.id AND a.status IN ('ingediend','in behandeling','uitgenodigd')) openSollicitaties,
      (SELECT status FROM applications a WHERE a.vacancy_id = v.id AND a.user_id = ? ORDER BY a.created_at DESC LIMIT 1) mijnStatus
    FROM vacancies v ORDER BY v.open DESC, v.created_at DESC`).all(req.user.id);
  res.json(rows.filter(v => {
    const beheer = canManage(req.user, 'vacatures.beheer', v.dienst) && (isAdmin(req.user) || v.dienst === req.user.dienst);
    return beheer || (v.open && vacatureZichtbaar(req.user, v));
  }).map(v => {
    const beheer = canManage(req.user, 'vacatures.beheer', v.dienst) && (isAdmin(req.user) || v.dienst === req.user.dienst);
    return { ...v, magBeheren: beheer, openSollicitaties: beheer ? v.openSollicitaties : undefined,
      intern: !!v.specialisatie, magSolliciteren: !!v.open && vacatureZichtbaar(req.user, v) && !(req.user.dienst === v.dienst && !v.specialisatie) };
  }));
}));
r.post('/vacatures', A.requireRight('vacatures.beheer'), wrap((req, res) => {
  const b = req.body, dienst = dienstOrNull(b.dienst);
  if (!dienst) return res.status(400).json({ error: 'Koppel de vacature aan een dienst.' });
  if (!canManage(req.user, 'vacatures.beheer', dienst) || (!isAdmin(req.user) && dienst !== req.user.dienst)) return res.status(403).json({ error: 'Alleen voor je eigen dienst.' });
  if (!str(b.title)) return res.status(400).json({ error: 'Titel is verplicht.' });
  const spec = specOk(dienst, b.specialisatie) ? b.specialisatie : null;
  const moment = b.spec_moment === 'training' ? 'training' : 'aanname';
  const vals = [str(b.title, 120), dienst, str(b.description, 5000), str(b.requirements, 3000), spec, moment, b.open === false || b.open === 0 ? 0 : 1];
  if (b.id) {
    const v = db.prepare('SELECT dienst FROM vacancies WHERE id = ?').get(b.id);
    if (!v || (!isAdmin(req.user) && v.dienst !== req.user.dienst)) return res.status(403).json({ error: 'Niet toegestaan.' });
    db.prepare('UPDATE vacancies SET title=?, dienst=?, description=?, requirements=?, specialisatie=?, spec_moment=?, open=? WHERE id=?').run(...vals, b.id);
  } else db.prepare('INSERT INTO vacancies(title, dienst, description, requirements, specialisatie, spec_moment, open, created_at) VALUES(?,?,?,?,?,?,?,?)').run(...vals, now());
  res.json({ ok: true });
}));
// Verwijderen kan alleen de beheerder; leidinggevenden zetten een vacature op "gesloten"
r.delete('/vacatures/:id', A.requireRight('*'), wrap((req, res) => {
  const v = db.prepare('SELECT id FROM vacancies WHERE id = ?').get(req.params.id);
  if (!v) return res.status(404).json({ error: 'Vacature niet gevonden.' });
  db.prepare('DELETE FROM vacancies WHERE id = ?').run(v.id);
  res.json({ ok: true });
}));
r.post('/vacatures/:id/solliciteer', A.requireLogin, wrap((req, res) => {
  const v = db.prepare('SELECT * FROM vacancies WHERE id = ? AND open = 1').get(req.params.id);
  if (!v || !vacatureZichtbaar(req.user, v)) return res.status(404).json({ error: 'Vacature niet gevonden of gesloten.' });
  if (req.user.dienst === v.dienst && !v.specialisatie) return res.status(400).json({ error: 'Je werkt al bij deze dienst.' });
  const lopend = db.prepare(`SELECT 1 FROM applications WHERE vacancy_id = ? AND user_id = ? AND status IN ('ingediend','in behandeling','uitgenodigd')`).get(v.id, req.user.id);
  if (lopend) return res.status(400).json({ error: 'Je hebt al een lopende sollicitatie voor deze functie.' });
  const b = req.body;
  if (!str(b.ic_name) || str(b.motivation, 5000).length < 50) return res.status(400).json({ error: 'Vul je IC-naam in en schrijf een motivatie van minimaal 50 tekens.' });
  db.prepare(`INSERT INTO applications(vacancy_id, user_id, ic_name, ooc_age, discord, experience, motivation, availability, created_at, updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?)`).run(v.id, req.user.id, str(b.ic_name, 60), Number(b.ooc_age) || null, str(b.discord, 60),
    str(b.experience, 3000), str(b.motivation, 5000), str(b.availability, 500), now(), now());
  res.json({ ok: true });
}));
r.get('/sollicitaties', A.requireRight('vacatures.beheer'), wrap((req, res) => {
  const rows = db.prepare(`SELECT a.*, v.title vacature, v.dienst, v.specialisatie, u.display_name, u.username, u.rang, r.display_name reviewer
    FROM applications a JOIN vacancies v ON v.id = a.vacancy_id JOIN users u ON u.id = a.user_id
    LEFT JOIN users r ON r.id = a.reviewer_id ORDER BY CASE a.status WHEN 'ingediend' THEN 0 WHEN 'in behandeling' THEN 1 WHEN 'uitgenodigd' THEN 2 ELSE 3 END, a.created_at DESC`).all();
  res.json(rows.filter(a => isAdmin(req.user) || a.dienst === req.user.dienst));
}));
r.post('/sollicitaties/:id', A.requireRight('vacatures.beheer'), wrap((req, res) => {
  const a = db.prepare('SELECT a.*, v.dienst, v.specialisatie, v.spec_moment FROM applications a JOIN vacancies v ON v.id = a.vacancy_id WHERE a.id = ?').get(req.params.id);
  if (!a || (!isAdmin(req.user) && a.dienst !== req.user.dienst)) return res.status(403).json({ error: 'Niet toegestaan.' });
  const statussen = ['ingediend', 'in behandeling', 'uitgenodigd', 'aangenomen', 'afgewezen'];
  const status = statussen.includes(req.body.status) ? req.body.status : a.status;
  db.prepare('UPDATE applications SET status = ?, reviewer_notes = ?, reviewer_id = ?, updated_at = ? WHERE id = ?')
    .run(status, str(req.body.notes, 3000), req.user.id, now(), a.id);
  if (status === 'aangenomen' && a.status !== 'aangenomen') {
    const u = db.prepare('SELECT role, dienst FROM users WHERE id = ?').get(a.user_id);
    if (u.dienst !== a.dienst) {
      // Instroom: aan de dienst koppelen met de laagste rang
      const role = u.role === 'gebruiker' ? 'medewerker' : u.role;
      db.prepare(`UPDATE users SET dienst = ?, role = ?, rang = ?, specialisaties = '[]' WHERE id = ?`)
        .run(a.dienst, role, config.diensten[a.dienst].rangen[0], a.user_id);
    }
    // Specialisatie direct bij aanname, of pas na het behalen van de bijbehorende training
    if (a.specialisatie && a.spec_moment !== 'training') voegSpecToe(a.user_id, a.specialisatie);
  }
  res.json({ ok: true });
}));

// ---------- handboeken ----------
r.get('/handboeken', A.requireRight('intranet'), wrap((req, res) => {
  const q = str(req.query.q, 100);
  let rows;
  if (q) {
    const like = `%${q.replace(/[%_]/g, '')}%`;
    rows = db.prepare(`SELECT id, title, category, dienst, updated_at, body FROM handbooks WHERE title LIKE ? OR body LIKE ? OR category LIKE ? ORDER BY category, title`).all(like, like, like);
    rows = rows.map(h => {
      const i = h.body.toLowerCase().indexOf(q.toLowerCase());
      return { ...h, fragment: i >= 0 ? h.body.slice(Math.max(0, i - 60), i + 120) : '', body: undefined };
    });
  } else rows = db.prepare('SELECT id, title, category, dienst, updated_at FROM handbooks ORDER BY category, title').all();
  res.json(rows.filter(h => ziet(req.user, h.dienst, true)).map(h => ({ ...h, magBeheren: canManage(req.user, 'handboeken.beheer', h.dienst) })));
}));
r.get('/handboeken/:id', A.requireRight('intranet'), wrap((req, res) => {
  const h = db.prepare(`SELECT h.*, u.display_name bewerktDoor FROM handbooks h LEFT JOIN users u ON u.id = h.updated_by WHERE h.id = ?`).get(req.params.id);
  if (!h || !ziet(req.user, h.dienst, true)) return res.status(404).json({ error: 'Niet gevonden.' });
  res.json({ ...h, magBeheren: canManage(req.user, 'handboeken.beheer', h.dienst) });
}));
r.post('/handboeken', A.requireRight('handboeken.beheer'), wrap((req, res) => {
  const b = req.body, dienst = dienstOrNull(b.dienst);
  if (!canManage(req.user, 'handboeken.beheer', dienst)) return res.status(403).json({ error: 'Alleen voor je eigen dienst.' });
  if (!str(b.title)) return res.status(400).json({ error: 'Titel is verplicht.' });
  const vals = [str(b.title, 120), str(b.category, 60) || 'Algemeen', dienst, str(b.body, 50000), req.user.id, now()];
  let id = b.id;
  if (id) {
    const h = db.prepare('SELECT dienst FROM handbooks WHERE id = ?').get(id);
    if (!h || !canManage(req.user, 'handboeken.beheer', h.dienst)) return res.status(403).json({ error: 'Niet toegestaan.' });
    db.prepare('UPDATE handbooks SET title=?, category=?, dienst=?, body=?, updated_by=?, updated_at=? WHERE id=?').run(...vals, id);
  } else id = Number(db.prepare('INSERT INTO handbooks(title, category, dienst, body, updated_by, updated_at) VALUES(?,?,?,?,?,?)').run(...vals).lastInsertRowid);
  res.json({ ok: true, id });
}));
r.delete('/handboeken/:id', A.requireRight('handboeken.beheer'), wrap((req, res) => {
  const h = db.prepare('SELECT dienst FROM handbooks WHERE id = ?').get(req.params.id);
  if (!h || !canManage(req.user, 'handboeken.beheer', h.dienst)) return res.status(403).json({ error: 'Niet toegestaan.' });
  db.prepare('DELETE FROM handbooks WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
}));

// ---------- personeel: dienst, rang, specialisaties en rol ----------
// Een leidinggevende beheert collega's van de eigen dienst met een lagere rang,
// en kan alleen rangen toekennen die lager zijn dan de eigen rang.
function magBeheren(me, u) {
  if (isAdmin(me)) return true;
  if (!A.can(me, 'gebruikers.dienst') || !me.dienst || u.id === me.id || u.role === 'admin') return false;
  if (!u.dienst) return true; // nog niet aangesteld: mag aan eigen dienst toevoegen
  if (u.dienst !== me.dienst) return false;
  return config.rangIndex(u.dienst, u.rang) < config.rangIndex(me.dienst, me.rang);
}
function toegestaneRangen(me, dienst) {
  const rangen = config.diensten[dienst]?.rangen || [];
  if (isAdmin(me)) return rangen;
  if (dienst !== me.dienst) return [];
  return rangen.slice(0, Math.max(0, config.rangIndex(me.dienst, me.rang)));
}
// Inzien: leidinggevenden en instructeurs (eigen dienst), beheerder (alles).
// Leidinggevenden zien ook sollicitanten zonder dienst, zodat ze die kunnen aanstellen.
r.get('/personeel', A.requireRight('personeel.inzien'), wrap((req, res) => {
  const admin = isAdmin(req.user);
  const rows = db.prepare(`SELECT id, username, display_name, role, dienst, rang, specialisaties, fivem_license IS NOT NULL gekoppeld, created_at FROM users`).all()
    .filter(u => admin || u.dienst === req.user.dienst || (!u.dienst && A.can(req.user, 'gebruikers.dienst')));
  rows.sort((a, b) => (a.dienst || 'zzz').localeCompare(b.dienst || 'zzz') ||
    config.rangIndex(b.dienst, b.rang) - config.rangIndex(a.dienst, a.rang) || a.display_name.localeCompare(b.display_name));
  const certs = db.prepare(`SELECT s.user_id, t.title, t.certificate, t.specialisatie, t.starts_at, t.dienst FROM training_signups s
    JOIN trainings t ON t.id = s.training_id WHERE s.status = 'geslaagd' ORDER BY t.starts_at`).all();
  const perUser = {};
  for (const c of certs) (perUser[c.user_id] ||= []).push({ naam: c.certificate || c.title, training: c.title, datum: c.starts_at, dienst: c.dienst });
  res.json({
    personeel: rows.map(u => ({ ...u, specialisaties: A.specs(u), certificaten: perUser[u.id] || [], magBeheren: magBeheren(req.user, u) })),
    toegestaneRangen: Object.fromEntries(Object.keys(config.diensten).map(d => [d, toegestaneRangen(req.user, d)])),
    // Alle certificaten die binnen bereik behaald kunnen worden (voor het certificatenoverzicht)
    certificaten: [...new Set(db.prepare('SELECT title, certificate, dienst FROM trainings').all()
      .filter(t => admin || !t.dienst || t.dienst === req.user.dienst).map(t => t.certificate || t.title))].sort()
  });
}));
r.post('/personeel/:id', A.requireRight('gebruikers.dienst'), wrap((req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'Gebruiker niet gevonden.' });
  if (!magBeheren(req.user, u)) return res.status(403).json({ error: 'Je kunt alleen collega’s van je eigen dienst met een lagere rang beheren.' });
  const admin = isAdmin(req.user), b = req.body;
  const dienst = 'dienst' in b ? dienstOrNull(b.dienst) : u.dienst;
  if (!admin && dienst && dienst !== req.user.dienst) return res.status(403).json({ error: 'Je kunt alleen aan je eigen dienst toevoegen.' });
  if (!admin && !dienst && u.dienst) return res.status(403).json({ error: 'Alleen een beheerder kan iemand uit een dienst halen.' });
  let role = config.rollen[b.role] ? b.role : u.role;
  if (!admin && ['admin', 'leiding'].includes(role) && role !== u.role) return res.status(403).json({ error: 'Alleen een beheerder kan deze rol toekennen.' });
  if (dienst && role === 'gebruiker') role = 'medewerker';
  if (!dienst && role !== 'admin') role = 'gebruiker';
  let rang = null, specialisaties = [];
  if (dienst) {
    rang = b.rang || u.rang;
    if (dienst !== u.dienst && !b.rang) rang = config.diensten[dienst].rangen[0];
    if (!config.diensten[dienst].rangen.includes(rang)) return res.status(400).json({ error: 'Kies een rang uit de lijst.' });
    if (rang !== u.rang && !toegestaneRangen(req.user, dienst).includes(rang)) return res.status(403).json({ error: 'Je kunt alleen rangen onder je eigen rang toekennen.' });
    specialisaties = (Array.isArray(b.specialisaties) ? b.specialisaties : dienst === u.dienst ? A.specs(u) : []).filter(s => specOk(dienst, s));
  }
  db.prepare('UPDATE users SET role = ?, dienst = ?, rang = ?, specialisaties = ? WHERE id = ?')
    .run(role, dienst, rang, JSON.stringify([...new Set(specialisaties)]), u.id);
  res.json({ ok: true });
}));

// ---------- accounts: wachtwoord resetten en verwijderen ----------
// Wachtwoord resetten: beheerder, of leidinggevende voor collega's met een lagere rang in de eigen dienst.
r.post('/personeel/:id/wachtwoord', A.requireRight('gebruikers.dienst'), wrap((req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'Gebruiker niet gevonden.' });
  if (!magBeheren(req.user, u) || u.id === req.user.id) return res.status(403).json({ error: 'Je mag het wachtwoord van dit account niet wijzigen. Gebruik voor je eigen wachtwoord Mijn profiel.' });
  const pw = String(req.body.wachtwoord || '');
  if (pw.length < 8) return res.status(400).json({ error: 'Het nieuwe wachtwoord moet minimaal 8 tekens zijn.' });
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(A.hashPassword(pw), u.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id); // overal uitloggen
  res.json({ ok: true });
}));
// Account verwijderen: alleen de beheerder
r.delete('/personeel/:id', A.requireRight('*'), wrap((req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'Gebruiker niet gevonden.' });
  if (u.id === req.user.id) return res.status(400).json({ error: 'Je kunt je eigen account niet verwijderen.' });
  if (u.role === 'admin' && db.prepare(`SELECT COUNT(*) c FROM users WHERE role = 'admin'`).get().c <= 1) return res.status(400).json({ error: 'Dit is de laatste beheerder.' });
  db.prepare('DELETE FROM users WHERE id = ?').run(u.id);
  res.json({ ok: true });
}));

// ---------- specialisaties beheren ----------
const magSpecBeheren = (me, dienst) => isAdmin(me) || (A.can(me, 'gebruikers.dienst') && me.dienst === dienst);
r.get('/specialisaties', A.requireRight('intranet'), wrap((req, res) => {
  const users = db.prepare('SELECT id, display_name, dienst, specialisaties FROM users WHERE dienst IS NOT NULL').all();
  const rows = db.prepare('SELECT * FROM specialisaties ORDER BY dienst, naam COLLATE NOCASE').all()
    .filter(sp => isAdmin(req.user) || sp.dienst === req.user.dienst);
  res.json(rows.map(sp => ({ ...sp, magBeheren: magSpecBeheren(req.user, sp.dienst),
    houders: users.filter(u => u.dienst === sp.dienst && A.specs(u).includes(sp.naam)).map(u => u.display_name),
    trainingen: db.prepare('SELECT COUNT(*) c FROM trainings WHERE specialisatie = ? AND dienst = ?').get(sp.naam, sp.dienst).c,
    vacatures: db.prepare('SELECT COUNT(*) c FROM vacancies WHERE specialisatie = ? AND dienst = ?').get(sp.naam, sp.dienst).c })));
}));
r.post('/specialisaties', A.requireRight('gebruikers.dienst'), wrap((req, res) => {
  const dienst = dienstOrNull(req.body.dienst), naam = str(req.body.naam, 60);
  if (!dienst || !naam) return res.status(400).json({ error: 'Kies een dienst en vul een naam in.' });
  if (!magSpecBeheren(req.user, dienst)) return res.status(403).json({ error: 'Alleen voor je eigen dienst.' });
  if (db.prepare('SELECT 1 FROM specialisaties WHERE dienst = ? AND naam = ?').get(dienst, naam)) return res.status(400).json({ error: 'Deze specialisatie bestaat al.' });
  db.prepare('INSERT INTO specialisaties(dienst, naam, omschrijving, created_at) VALUES(?,?,?,?)').run(dienst, naam, str(req.body.omschrijving, 300), now());
  laadSpecialisaties();
  res.json({ ok: true });
}));
r.post('/specialisaties/:id', A.requireRight('gebruikers.dienst'), wrap((req, res) => {
  const sp = db.prepare('SELECT * FROM specialisaties WHERE id = ?').get(req.params.id);
  if (!sp || !magSpecBeheren(req.user, sp.dienst)) return res.status(403).json({ error: 'Niet toegestaan.' });
  const naam = str(req.body.naam, 60) || sp.naam;
  if (naam !== sp.naam && db.prepare('SELECT 1 FROM specialisaties WHERE dienst = ? AND naam = ?').get(sp.dienst, naam)) return res.status(400).json({ error: 'Deze naam bestaat al.' });
  db.prepare('UPDATE specialisaties SET naam = ?, omschrijving = ? WHERE id = ?').run(naam, str(req.body.omschrijving ?? sp.omschrijving, 300), sp.id);
  if (naam !== sp.naam) hernoemSpec(sp.dienst, sp.naam, naam);
  laadSpecialisaties();
  res.json({ ok: true });
}));
r.delete('/specialisaties/:id', A.requireRight('gebruikers.dienst'), wrap((req, res) => {
  const sp = db.prepare('SELECT * FROM specialisaties WHERE id = ?').get(req.params.id);
  if (!sp || !magSpecBeheren(req.user, sp.dienst)) return res.status(403).json({ error: 'Niet toegestaan.' });
  db.prepare('DELETE FROM specialisaties WHERE id = ?').run(sp.id);
  hernoemSpec(sp.dienst, sp.naam, null);
  laadSpecialisaties();
  res.json({ ok: true });
}));
// Naam van een specialisatie overal bijwerken (of verwijderen als nieuw = null)
function hernoemSpec(dienst, oud, nieuw) {
  for (const u of db.prepare('SELECT id, specialisaties FROM users WHERE dienst = ?').all(dienst)) {
    const lijst = A.specs(u);
    if (!lijst.includes(oud)) continue;
    const bij = nieuw ? lijst.map(x => (x === oud ? nieuw : x)) : lijst.filter(x => x !== oud);
    db.prepare('UPDATE users SET specialisaties = ? WHERE id = ?').run(JSON.stringify([...new Set(bij)]), u.id);
  }
  db.prepare('UPDATE trainings SET specialisatie = ? WHERE dienst = ? AND specialisatie = ?').run(nieuw, dienst, oud);
  db.prepare('UPDATE vacancies SET specialisatie = ? WHERE dienst = ? AND specialisatie = ?').run(nieuw, dienst, oud);
}

// ---------- meldingen op het dashboard ----------
function behaald(user) {
  const rows = db.prepare(`SELECT t.title, t.certificate FROM training_signups s JOIN trainings t ON t.id = s.training_id
    WHERE s.user_id = ? AND s.status = 'geslaagd'`).all(user.id);
  return new Set(rows.flatMap(r => [r.title, r.certificate].filter(Boolean)));
}
function meldingenVoor(user) {
  const gelezen = new Set(db.prepare('SELECT sleutel FROM meldingen_gelezen WHERE user_id = ?').all(user.id).map(r => r.sleutel));
  const uit = [];
  // Open sollicitaties voor wie ze mag beoordelen
  if (A.can(user, 'vacatures.beheer')) {
    const open = db.prepare(`SELECT a.status, v.dienst, v.title FROM applications a JOIN vacancies v ON v.id = a.vacancy_id
      WHERE a.status IN ('ingediend', 'in behandeling')`).all().filter(a => isAdmin(user) || a.dienst === user.dienst);
    const nieuw = open.filter(a => a.status === 'ingediend').length;
    if (open.length) uit.push({ sleutel: 'sollicitaties', soort: 'sollicitaties', vast: true, aantal: open.length,
      titel: `${open.length} sollicitatie${open.length === 1 ? '' : 's'} wacht${open.length === 1 ? '' : 'en'} op beoordeling`,
      tekst: `${nieuw} nieuw, ${open.length - nieuw} in behandeling.`, link: '#sollicitaties' });
  }
  if (user.dienst || isAdmin(user)) {
    const mijnSpecs = A.specs(user), gehaald = behaald(user);
    // Nieuwe trainingen die je nog niet hebt behaald en waarvoor je je nog niet hebt aangemeld
    const tr = db.prepare(`SELECT t.*, (SELECT status FROM training_signups s WHERE s.training_id = t.id AND s.user_id = ?) mijn
      FROM trainings t WHERE t.starts_at > ? ORDER BY t.starts_at`).all(user.id, now());
    for (const t of tr) {
      if (t.mijn || (t.dienst && t.dienst !== user.dienst)) continue;
      if ((t.specialisatie && mijnSpecs.includes(t.specialisatie)) || gehaald.has(t.certificate || t.title)) continue;
      const sleutel = 'training:' + t.id;
      if (gelezen.has(sleutel)) continue;
      uit.push({ sleutel, soort: 'training', titel: `Nieuwe training: ${t.title}`,
        tekst: `${new Date(t.starts_at).toLocaleString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })} · ${t.location || 'locatie volgt'}${t.specialisatie ? ` · levert specialisatie ${t.specialisatie} op` : ''}`,
        link: '#trainingen', dienst: t.dienst });
    }
  }
  // Nieuwe vacatures waar je op kunt solliciteren
  const vac = db.prepare(`SELECT v.*, (SELECT 1 FROM applications a WHERE a.vacancy_id = v.id AND a.user_id = ?) gesolliciteerd
    FROM vacancies v WHERE v.open = 1 AND v.created_at > ? ORDER BY v.created_at DESC`).all(user.id, now() - 30 * 86400000);
  for (const v of vac) {
    if (v.gesolliciteerd || !vacatureZichtbaar(user, v) || (v.specialisatie && A.specs(user).includes(v.specialisatie))) continue;
    if (user.dienst === v.dienst && !v.specialisatie) continue; // instroomvacature van je eigen dienst
    if (isAdmin(user) && user.dienst && v.dienst !== user.dienst) continue;
    const sleutel = 'vacature:' + v.id;
    if (gelezen.has(sleutel)) continue;
    uit.push({ sleutel, soort: 'vacature', titel: `Nieuwe vacature: ${v.title}`, tekst: `${config.diensten[v.dienst]?.naam || ''}${v.specialisatie ? ` · interne vacature (${v.specialisatie})` : ''}`, link: '#vacatures', dienst: v.dienst });
  }
  return uit;
}
r.get('/meldingen', A.requireLogin, wrap((req, res) => {
  const lijst = meldingenVoor(req.user);
  res.json({ meldingen: lijst, tellers: {
    sollicitaties: lijst.find(m => m.soort === 'sollicitaties')?.aantal || 0,
    trainingen: lijst.filter(m => m.soort === 'training').length,
    vacatures: lijst.filter(m => m.soort === 'vacature').length } });
}));
r.post('/meldingen/gelezen', A.requireLogin, wrap((req, res) => {
  const sleutels = (Array.isArray(req.body.sleutels) ? req.body.sleutels : [req.body.sleutel]).map(k => str(k, 60)).filter(Boolean);
  const ins = db.prepare('INSERT OR IGNORE INTO meldingen_gelezen(user_id, sleutel, ts) VALUES(?,?,?)');
  for (const k of sleutels) ins.run(req.user.id, k, now());
  res.json({ ok: true });
}));

module.exports = r;
