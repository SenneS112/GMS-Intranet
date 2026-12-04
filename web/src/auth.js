'use strict';
const crypto = require('node:crypto');
const { db } = require('./db');
const config = require('./config');

const SESSION_DAYS = 14;
const COOKIE = 'gms_sessie';

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}
function verifyPassword(pw, stored) {
  const [alg, saltHex, hashHex] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const hash = crypto.scryptSync(pw, Buffer.from(saltHex, 'hex'), 64);
  const expected = Buffer.from(hashHex, 'hex');
  return expected.length === hash.length && crypto.timingSafeEqual(hash, expected);
}

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions(token, user_id, expires) VALUES(?,?,?)')
    .run(token, userId, Date.now() + SESSION_DAYS * 86400000);
  return token;
}
function destroySession(token) {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

const userCols = 'id, username, display_name, role, dienst, rang, specialisaties, fivem_license, created_at';
function userFromToken(token) {
  if (!token) return null;
  const s = db.prepare('SELECT user_id, expires FROM sessions WHERE token = ?').get(token);
  if (!s) return null;
  if (s.expires < Date.now()) { destroySession(token); return null; }
  return db.prepare(`SELECT ${userCols} FROM users WHERE id = ?`).get(s.user_id) || null;
}
function getUserById(id) {
  return db.prepare(`SELECT ${userCols} FROM users WHERE id = ?`).get(id) || null;
}

function can(user, recht) {
  if (!user) return false;
  const rol = config.rollen[user.role];
  if (!rol) return false;
  const admin = rol.rechten.includes('*');
  // Het GMS is alleen voor de meldkamer (en de beheerder)
  if (recht === 'gms') return admin || (user.dienst === 'meldkamer' && rol.rechten.includes('intranet'));
  // CityGIS is voor de hulpdiensten op straat
  if (recht === 'citygis') return !!user.dienst && user.dienst !== 'meldkamer' && (admin || rol.rechten.includes('intranet'));
  return admin || rol.rechten.includes(recht);
}

function specs(u) {
  try { const a = JSON.parse(u.specialisaties || '[]'); return Array.isArray(a) ? a : []; } catch { return []; }
}

function publicUser(u) {
  if (!u) return null;
  const rechten = [...(config.rollen[u.role]?.rechten || [])];
  for (const r of ['gms', 'citygis']) if (can(u, r)) rechten.push(r);
  return {
    id: u.id, username: u.username, displayName: u.display_name, role: u.role,
    rolNaam: config.rollen[u.role]?.naam || u.role,
    dienst: u.dienst, rang: u.rang, specialisaties: specs(u),
    gekoppeld: !!u.fivem_license, rechten
  };
}

function setSessionCookie(res, token) {
  const parts = [`${COOKIE}=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${SESSION_DAYS * 86400}`];
  if (config.secureCookies) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}
function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

// Express-middleware
function loadUser(req, _res, next) {
  const cookies = parseCookies(req.headers.cookie);
  req.sessionToken = cookies[COOKIE];
  req.user = userFromToken(req.sessionToken);
  next();
}
function requireLogin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Je bent niet ingelogd.' });
  next();
}
function requireRight(recht) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Je bent niet ingelogd.' });
    if (!can(req.user, recht)) return res.status(403).json({ error: 'Je hebt hier geen rechten voor.' });
    next();
  };
}

// Eenvoudige rate limit voor inloggen
const attempts = new Map();
function loginRateLimited(key) {
  const now = Date.now();
  const a = (attempts.get(key) || []).filter(t => now - t < 10 * 60000);
  a.push(now);
  attempts.set(key, a);
  return a.length > 10;
}

setInterval(() => db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now()), 3600000).unref();

module.exports = {
  COOKIE, hashPassword, verifyPassword, createSession, destroySession, parseCookies,
  userFromToken, getUserById, can, specs, publicUser, setSessionCookie, clearSessionCookie,
  loadUser, requireLogin, requireRight, loginRateLimited
};
