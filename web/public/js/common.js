// Gedeelde hulpfuncties voor alle pagina's
const App = {
  meta: null,

  async api(path, opts = {}) {
    const init = { method: opts.method || (opts.body ? 'POST' : 'GET'), headers: {}, credentials: 'same-origin' };
    if (opts.body !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
    const res = await fetch('/api' + path, init);
    let data = null;
    try { data = await res.json(); } catch { /* leeg */ }
    if (!res.ok) {
      const err = new Error(data?.error || `Fout ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return data;
  },

  async loadMeta() {
    this.meta = await this.api('/meta');
    return this.meta;
  },

  can(recht) {
    const r = this.meta?.user?.rechten || [];
    return r.includes('*') || r.includes(recht);
  },

  esc(v) {
    return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  },

  // Kleine, veilige markdown-renderer (koppen, vet, cursief, lijsten, tabellen, citaten, links, code)
  md(src) {
    const esc = this.esc;
    const inline = t => esc(t)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    const lines = String(src || '').replace(/\r/g, '').split('\n');
    let html = '', list = null, i = 0;
    const closeList = () => { if (list) { html += `</${list}>`; list = null; } };
    while (i < lines.length) {
      const l = lines[i];
      let m;
      if (/^\s*\|.*\|\s*$/.test(l) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] || '')) {
        closeList();
        const cells = row => row.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
        html += '<table class="md-table"><thead><tr>' + cells(l).map(c => `<th>${inline(c)}</th>`).join('') + '</tr></thead><tbody>';
        i += 2;
        while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
          html += '<tr>' + cells(lines[i]).map(c => `<td>${inline(c)}</td>`).join('') + '</tr>';
          i++;
        }
        html += '</tbody></table>';
        continue;
      }
      if ((m = l.match(/^!\[([^\]]*)\]\((\/img\/handboek\/[\w\-\/]+\.(?:svg|png|jpg))\)\s*$/))) {
        closeList();
        html += `<figure class="md-fig"><img src="${m[2]}" alt="${esc(m[1])}" loading="lazy"><figcaption>${esc(m[1])}</figcaption></figure>`;
      }
      else if ((m = l.match(/^(#{1,4})\s+(.*)$/))) { closeList(); const n = m[1].length + 1; html += `<h${n}>${inline(m[2])}</h${n}>`; }
      else if ((m = l.match(/^\s*[-*]\s+(.*)$/))) { if (list !== 'ul') { closeList(); html += '<ul>'; list = 'ul'; } html += `<li>${inline(m[1])}</li>`; }
      else if ((m = l.match(/^\s*\d+[.)]\s+(.*)$/))) { if (list !== 'ol') { closeList(); html += '<ol>'; list = 'ol'; } html += `<li>${inline(m[1])}</li>`; }
      else if ((m = l.match(/^>\s?(.*)$/))) { closeList(); html += `<blockquote>${inline(m[1])}</blockquote>`; }
      else if (!l.trim()) closeList();
      else { closeList(); html += `<p>${inline(l)}</p>`; }
      i++;
    }
    closeList();
    return html;
  },

  fmtDate(ts) {
    return new Date(ts).toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  },
  fmtDateTime(ts) {
    return new Date(ts).toLocaleString('nl-NL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  },
  fmtTime(ts, sec = false) {
    return new Date(ts).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', ...(sec ? { second: '2-digit' } : {}) });
  },
  dienstNaam(d) { return d ? (this.meta?.diensten?.[d]?.naam || d) : 'Algemeen'; },
  dienstKleur(d) { return this.meta?.diensten?.[d]?.kleur || '#7a8594'; },
  dienstOptions(selected, { algemeen = true, alleen = null } = {}) {
    const ds = this.meta.diensten;
    return (algemeen ? `<option value="">Algemeen (alle diensten)</option>` : '') +
      Object.entries(ds).filter(([k]) => !alleen || k === alleen).map(([k, v]) => `<option value="${k}" ${k === selected ? 'selected' : ''}>${this.esc(v.naam)}</option>`).join('');
  },

  toast(msg, type = 'info') {
    let box = document.getElementById('toasts');
    if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.appendChild(box); }
    const t = document.createElement('div');
    t.className = `toast toast-${type}`;
    t.textContent = msg;
    box.appendChild(t);
    setTimeout(() => t.classList.add('weg'), 3800);
    setTimeout(() => t.remove(), 4300);
  },

  modal(html, { wide = false } = {}) {
    const wrap = document.createElement('div');
    wrap.className = 'modal-bg';
    wrap.innerHTML = `<div class="modal ${wide ? 'modal-wide' : ''}" role="dialog" aria-modal="true"><button class="modal-x" aria-label="Sluiten">×</button>${html}</div>`;
    const close = () => wrap.remove();
    wrap.addEventListener('mousedown', e => { if (e.target === wrap) close(); });
    wrap.querySelector('.modal-x').onclick = close;
    document.addEventListener('keydown', function k(e) { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', k); } });
    document.body.appendChild(wrap);
    const first = wrap.querySelector('input, textarea, select');
    if (first) setTimeout(() => first.focus(), 30);
    return { el: wrap.querySelector('.modal'), close };
  },

  formData(form) {
    const out = {};
    for (const el of form.elements) {
      if (!el.name) continue;
      if (el.type === 'checkbox') out[el.name] = el.checked;
      else out[el.name] = el.value;
    }
    return out;
  },

  async logout() {
    await this.api('/auth/logout', { method: 'POST', body: {} });
    location.href = '/';
  },

  // Piepje voor nieuwe meldingen
  beep(freq = 880, dur = 0.15, times = 2) {
    try {
      const ctx = this._ctx || (this._ctx = new (window.AudioContext || window.webkitAudioContext)());
      for (let i = 0; i < times; i++) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = freq; o.type = 'square'; g.gain.value = 0.05;
        o.connect(g); g.connect(ctx.destination);
        const t = ctx.currentTime + i * (dur + 0.08);
        o.start(t); o.stop(t + dur);
      }
    } catch { /* geen audio */ }
  }
};

// Browsers staan geluid pas toe na een klik: audio alvast ontgrendelen
document.addEventListener('pointerdown', () => {
  try { App._ctx ? App._ctx.resume() : (App._ctx = new (window.AudioContext || window.webkitAudioContext)()); } catch { /* geen audio */ }
}, { once: true });
