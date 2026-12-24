/* PrintDock – Suche über alles (Seitenleiste oder Strg/⌘ + K): Seiten, Drucker, Aufträge, Dateien, Spulen. */

function findItems(q) {
  const out = [];
  const add = (kind, label, sub, run) => out.push({ kind, label, sub, run });
  for (const g of navGroups()) {
    for (const v of g.v.filter((x) => !x[5])) {
      const label = t(v[1]);
      add(t('Seite'), g.v.length > 1 && label !== t(g.l) ? `${t(g.l)} · ${label}` : label, '', () => setView(v[0]));
    }
  }
  for (const p of S.printers || []) add(t('Drucker'), p.name, [p.settings?.model, pView(p).lamp].filter(Boolean).join(' · '), () => { S.boardSel = p.id; try { localStorage.setItem('pd-board-sel', p.id); } catch { /* privat */ } setView('board'); });
  if (on('orders')) for (const o of S.orders || []) add(t('Auftrag'), `${o.nr} ${o.title || ''}`, o.customer || '', () => orderDialog(o));
  for (const it of (S.eg?.items || []).filter((x) => x.src !== 'pd')) add(t('Bestellung'), `${it.number} ${it.customer || ''}`, it.items || '', () => egOpen(it.key));
  if (on('files')) for (const f of S.files || []) add(t('Datei'), f.name, f.meta?.printerModel || '', () => setView('files'));
  if (on('filament')) for (const s of S.fil?.spools || []) if (!s.archived) add(t('Spule'), `${s.nr} ${s.material} ${t(s.colorName || '')}`, `${Math.round(s.remaining)} g`, () => setView('spools'));
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return out.filter((x) => x.kind === t('Seite')).slice(0, 12);
  return out.filter((x) => { const h = `${x.label} ${x.sub} ${x.kind}`.toLowerCase(); return words.every((w) => h.includes(w)); }).slice(0, 30);
}

function findOpen() {
  if (document.querySelector('dialog.find-dlg')) return;
  const d = openDialog(`<div class="find"><input class="find-in" type="search" placeholder="${esc(t('Seiten, Drucker, Aufträge, Dateien, Spulen …'))}" aria-label="${esc(t('Suchen'))}" autocomplete="off"><div class="find-list" role="listbox"></div><div class="find-foot">${t('↑ ↓ wählen · Enter öffnen · Esc schließen')}</div></div>`, { cls: 'find-dlg' });
  const inp = $('.find-in', d), list = $('.find-list', d);
  let items = [], sel = 0;
  const draw = () => {
    items = findItems(inp.value);
    sel = Math.min(sel, Math.max(0, items.length - 1));
    list.innerHTML = items.length ? items.map((x, i) => `<button class="find-it" role="option" aria-selected="${i === sel}" data-i="${i}"><span class="find-k">${esc(x.kind)}</span><b>${esc(x.label)}</b>${x.sub ? `<small>${esc(x.sub)}</small>` : ''}</button>`).join('') : `<div class="find-none">${t('Nichts gefunden')}</div>`;
    list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  };
  const go = (i) => { const x = items[i]; if (!x) return; d.close(); x.run(); };
  inp.addEventListener('input', () => { sel = 0; draw(); });
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(items.length - 1, sel + 1); draw(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); draw(); }
    else if (e.key === 'Enter') { e.preventDefault(); go(sel); }
  });
  list.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) go(Number(b.dataset.i)); });
  draw();
  inp.focus();
}

document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); findOpen(); }
});
document.addEventListener('click', (e) => { if (e.target.closest('[data-find]')) findOpen(); });

// Tastenkürzel passend zum System anzeigen
{ const k = document.querySelector('[data-findkey]'); if (k) k.textContent = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘K' : 'Strg K'; }
{
  const base = renderHead;
  renderHead = function () {
    base();
    const s = $('.side-find span');
    if (s) s.textContent = t('Suchen');
    $('.side-find')?.setAttribute('aria-label', t('Suchen'));
  };
}
