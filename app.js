'use strict';
{
const $ = id => document.getElementById(id);
const CATS = {
  fleurs:  {add: 'Ajouter une fleur', one: 'fleur'},
  oiseaux: {add: 'Ajouter un oiseau', one: 'oiseau'},
  arbres:  {add: 'Ajouter un arbre',  one: 'arbre'},
};
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const norm = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f\u064b-\u0652]/g, '').replace(/œ/g, 'oe').replace(/[أإآ]/g, 'ا');

/* ---------- Mot de passe ----------
   Simple verrou côté navigateur : le mot de passe n'est pas écrit en clair,
   mais ce n'est pas une protection forte (le site est statique). */
const PASS = 'cec2756a4d2f94a8';
const hash = s => {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let r = 0; r < 5000; r++) for (const c of s + r) {
    const k = c.charCodeAt(0);
    a = Math.imul(a ^ k, 2654435761); b = Math.imul(b ^ k, 1597334677);
    a ^= b >>> 13; b ^= a >>> 16;
  }
  return (a >>> 0).toString(16) + (b >>> 0).toString(16);
};
const okPass = v => hash(v.trim().toLowerCase()) === PASS;
const mem = {
  get(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { sessionStorage.setItem(k, v); } catch {} },
  clear() { try { sessionStorage.clear(); } catch {} },
};

/* ---------- Données ----------
   ITEMS (data.js) = la base livrée avec le site.
   edits = ce que l'admin a changé : id -> fiche modifiée/ajoutée, ou {deleted:true}. */
let db = null, edits = new Map(), items = [];
const req = r => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
async function openDb() {
  try {
    const r = indexedDB.open('fleurs-oiseaux-arbres', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('edits', {keyPath: 'id'});
    db = await req(r);
    for (const e of await req(db.transaction('edits').objectStore('edits').getAll())) edits.set(e.id, e);
  } catch { db = null; }
  if (!db) $('saveNote').textContent = 'Attention : ce navigateur ne garde pas les modifications après fermeture.';
}
async function save(list) {
  if (db) await new Promise((ok, ko) => {
    const t = db.transaction('edits', 'readwrite');
    for (const [id, e] of list) e ? t.objectStore('edits').put(e) : t.objectStore('edits').delete(id);
    t.oncomplete = ok; t.onerror = t.onabort = () => ko(t.error);
  });
  for (const [id, e] of list) e ? edits.set(id, e) : edits.delete(id);
  merge(); render();
}
function merge() {
  const base = new Set(ITEMS.map(i => i.id));
  const added = [...edits.values()].filter(e => !base.has(e.id)).sort((a, b) => b.created - a.created);
  items = [...added, ...ITEMS.map(i => edits.get(i.id) || i)].filter(i => !i.deleted);
}
const urls = new WeakMap();
const src = p => {
  if (!p.blob) return p.src;
  if (!urls.has(p.blob)) urls.set(p.blob, URL.createObjectURL(p.blob));
  return urls.get(p.blob);
};

/* ---------- Affichage ---------- */
let cat = 'fleurs', admin = false;
let sel = new Set(JSON.parse(mem.get('sel') || '[]'));
const shown = () => {
  const q = norm($('q').value.trim());
  return items.filter(i => i.cat === cat && (!q || norm(i.fr).includes(q) || norm(i.ar).includes(q)));
};
function render() {
  document.body.dataset.cat = cat;
  for (const a of $('tabs').children) a.hash === '#' + cat ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  $('adminBar').hidden = !admin;
  $('adminBtn').hidden = admin;
  $('addBtn').textContent = CATS[cat].add;
  const list = shown();
  $('grid').innerHTML = list.map(i => `
    <li class="card ${sel.has(i.id) ? 'on' : ''}" data-id="${esc(i.id)}">
      <div class="frame"><button class="mosaic n${Math.min(i.photos.length, 3)}" aria-label="Voir les photos : ${esc(i.fr)}">${
        i.photos.slice(0, 3).map(p => `<img src="${esc(src(p))}" alt="" loading="lazy">`).join('') || 'Pas de photo'}</button>
      <label class="pick"><input type="checkbox" ${sel.has(i.id) ? 'checked' : ''} aria-label="Sélectionner ${esc(i.fr)}">Choisir</label></div>
      <div class="names"><h3>${esc(i.fr)}</h3><p lang="ar" dir="rtl">${esc(i.ar)}</p></div>
      ${admin ? '<button class="btn line ed">Modifier</button>' : ''}
    </li>`).join('');
  $('empty').hidden = list.length > 0;
  $('empty').textContent = $('q').value.trim() ? 'Aucun nom ne correspond à cette recherche.' : 'Cette catégorie est vide. Ajoutez une fiche depuis l’espace admin.';
  renderSel();
}
function renderSel() {
  const ids = new Set(items.map(i => i.id));
  for (const id of sel) if (!ids.has(id)) sel.delete(id);
  mem.set('sel', JSON.stringify([...sel]));
  for (const li of $('grid').children) {
    const on = sel.has(li.dataset.id);
    li.classList.toggle('on', on); li.querySelector('.pick input').checked = on;
  }
  $('bar').hidden = !sel.size;
  $('count').textContent = `${sel.size} sélectionné${sel.size > 1 ? 's' : ''}`;
  const l = shown();
  $('selAll').textContent = l.length && l.every(i => sel.has(i.id)) ? 'Tout désélectionner' : 'Tout sélectionner';
}
function route() {
  const h = location.hash.slice(1);
  if (CATS[h]) cat = h;
  $('q').value = '';
  render();
}
addEventListener('hashchange', route);
$('q').addEventListener('input', render);
$('grid').addEventListener('change', e => {
  const id = e.target.closest('.card').dataset.id;
  e.target.checked ? sel.add(id) : sel.delete(id);
  renderSel();
});
$('grid').addEventListener('click', e => {
  const li = e.target.closest('.card'); if (!li) return;
  const it = items.find(i => i.id === li.dataset.id);
  if (e.target.closest('.ed')) openEdit(it);
  else if (e.target.closest('.mosaic') && it.photos.length) openView(it);
});
$('selAll').onclick = () => {
  const l = shown(), all = l.length && l.every(i => sel.has(i.id));
  for (const i of l) all ? sel.delete(i.id) : sel.add(i.id);
  renderSel();
};
$('clearSel').onclick = () => { sel.clear(); renderSel(); };
document.addEventListener('click', e => { if (e.target.closest('[data-close]')) e.target.closest('dialog').close(); });

let toastT;
function toast(msg, undo) {
  const t = $('toast'), b = t.querySelector('button');
  t.firstElementChild.textContent = msg; b.hidden = !undo; t.hidden = false;
  b.onclick = () => { t.hidden = true; undo(); };
  clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, undo ? 9000 : 4000);
}

/* ---------- Visionneuse ---------- */
let viewing;
const slide = () => Math.round($('slides').scrollLeft / ($('slides').clientWidth || 1));
function caption() { $('vCr').textContent = `Photo ${slide() + 1} sur ${viewing.photos.length}` + (viewing.photos[slide()]?.credit ? `, ${viewing.photos[slide()].credit}` : ''); }
function openView(it) {
  viewing = it;
  $('vFr').textContent = it.fr; $('vAr').textContent = it.ar;
  $('slides').innerHTML = it.photos.map((p, n) => `<img src="${esc(src(p))}" alt="${esc(it.fr)}, photo ${n + 1}">`).join('');
  $('prev').hidden = $('next').hidden = it.photos.length < 2;
  $('view').showModal(); $('slides').scrollLeft = 0; caption();
}
const go = d => { const n = viewing.photos.length; $('slides').scrollLeft = ((slide() + d + n) % n) * $('slides').clientWidth; };
$('prev').onclick = () => go(-1);
$('next').onclick = () => go(1);
$('slides').addEventListener('scroll', caption);
$('view').addEventListener('keydown', e => {
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); go(e.key === 'ArrowLeft' ? -1 : 1); }
});

/* ---------- Impression ---------- */
const picked = () => Object.keys(CATS).flatMap(c => items.filter(i => i.cat === c && sel.has(i.id)));
const opt = n => $('printForm').elements[n].value;
function pages() {
  const n = Math.ceil(sel.size / +opt('size'));
  $('pages').textContent = `${sel.size} fiche${sel.size > 1 ? 's' : ''}, ${n} page${n > 1 ? 's' : ''} A4.`;
}
$('printForm').addEventListener('change', pages);
$('printBtn').onclick = () => { pages(); $('printDlg').showModal(); };
$('printForm').addEventListener('submit', async e => {
  e.preventDefault();
  const per = +opt('size'), all = opt('ph') === 'all', list = picked(), b = $('goPrint');
  b.disabled = true; b.textContent = 'Préparation…';
  let html = '';
  for (let i = 0; i < list.length; i += per) html += `<div class="sheet s${per}">${list.slice(i, i + per).map(it => {
    const ph = it.photos.slice(0, all ? 6 : 1), cr = [...new Set(ph.map(p => p.credit).filter(Boolean))].join(' ; ');
    return `<div class="fiche"><div class="ph ${ph.length > 1 ? 'many' : ''}">${ph.map(p => `<img src="${esc(src(p))}" alt="">`).join('')}</div><h3>${esc(it.fr)}</h3><p lang="ar" dir="rtl">${esc(it.ar)}</p><small>${esc(cr)}</small></div>`;
  }).join('')}</div>`;
  $('print').innerHTML = html;
  await Promise.all([...$('print').querySelectorAll('img')].map(i => i.decode().catch(() => {})));
  await Promise.all(['400 20px "Young Serif"', '400 20px Amiri'].map(f => document.fonts.load(f, f.includes('Amiri') ? 'ا' : 'a').catch(() => {})));
  b.disabled = false; b.textContent = 'Imprimer';
  $('printDlg').close();
  print();
});

/* ---------- Admin ---------- */
$('adminBtn').onclick = () => { $('loginForm').reset(); $('loginErr').textContent = ''; $('login').showModal(); };
$('loginForm').addEventListener('submit', e => {
  e.preventDefault();
  if (!okPass($('adminPw').value)) return void ($('loginErr').textContent = 'Mot de passe incorrect.');
  $('login').close(); admin = true; mem.set('admin', '1'); render(); scrollTo(0, 0);
});
$('quitAdmin').onclick = () => { admin = false; mem.set('admin', ''); render(); };

let cur, draft;
function openEdit(it) {
  cur = it; draft = it ? [...it.photos] : [];
  $('editT').textContent = it ? 'Modifier la fiche' : CATS[cat].add;
  $('eFr').value = it?.fr || ''; $('eAr').value = it?.ar || '';
  $('eDel').hidden = !it; resetDel(); $('editErr').textContent = '';
  drawPhotos(); $('edit').showModal();
}
const resetDel = () => { $('eDel').classList.remove('sure'); $('eDel').textContent = 'Supprimer'; };
function drawPhotos() {
  $('ePhotos').innerHTML = draft.map((p, n) => `<li><img src="${esc(src(p))}" alt="Photo ${n + 1}"><div>${
    n ? `<button type="button" class="link" data-first="${n}">Mettre en 1er</button>` : '<b>Principale</b>'}<button type="button" class="link" data-rm="${n}">Retirer</button></div></li>`).join('');
}
$('ePhotos').addEventListener('click', e => {
  const {first, rm} = e.target.dataset;
  if (first) draft.unshift(...draft.splice(+first, 1));
  if (rm) draft.splice(+rm, 1);
  if (first || rm) drawPhotos();
});
async function shrink(file) {
  const u = URL.createObjectURL(file);
  try {
    const im = new Image(); im.src = u; await im.decode();
    const k = Math.min(1, 1400 / Math.max(im.naturalWidth, im.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', .85));
    if (!blob) throw 0;
    return blob;
  } finally { URL.revokeObjectURL(u); }
}
$('eFile').addEventListener('change', async e => {
  const files = [...e.target.files], mine = draft, bad = [], ok = $('editForm').querySelector('.btn:not([type])');
  e.target.value = ''; $('editErr').textContent = ''; ok.disabled = true;
  for (const f of files) try { mine.push({blob: await shrink(f)}); } catch { bad.push(f.name); }
  ok.disabled = false;
  if (mine !== draft) return;
  drawPhotos();
  if (bad.length) $('editErr').textContent = `Photo illisible : ${bad.join(', ')}. Essayez en JPG ou PNG.`;
});
const store = async (list) => {
  try { await save(list); return true; }
  catch { toast('Enregistrement impossible : l’espace de stockage est peut-être plein.'); return false; }
};
$('editForm').addEventListener('submit', async e => {
  e.preventDefault();
  const fr = $('eFr').value.trim(), ar = $('eAr').value.trim();
  if (!fr || !ar) return void ($('editErr').textContent = 'Indiquez le nom en français et en arabe.');
  const it = {id: cur?.id || `n${Date.now()}`, cat: cur?.cat || cat, fr, ar, photos: draft, created: cur?.created || Date.now()};
  if (!cur) $('q').value = '';
  if (await store([[it.id, it]])) { $('edit').close(); toast('Enregistré.'); }
  else $('editErr').textContent = 'Enregistrement impossible.';
});
$('eDel').onclick = async () => {
  if (!$('eDel').classList.contains('sure')) { $('eDel').classList.add('sure'); $('eDel').textContent = 'Confirmer la suppression'; return; }
  const it = cur, before = edits.get(it.id), base = ITEMS.some(i => i.id === it.id);
  if (await store([[it.id, base ? {id: it.id, deleted: true} : null]])) {
    $('edit').close(); toast(`Fiche supprimée : ${it.fr}.`, () => store([[it.id, before || null]]));
  }
};
$('addBtn').onclick = () => openEdit(null);

/* Sauvegarde / restauration */
const toData = b => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = ko; r.readAsDataURL(b); });
const toBlob = d => { const b = atob(d.split(',')[1]), a = Uint8Array.from(b, c => c.charCodeAt(0)); return new Blob([a], {type: 'image/jpeg'}); };
$('exportBtn').onclick = async () => {
  const out = [];
  for (const e of edits.values()) out.push(e.deleted ? e : {...e, photos: await Promise.all(e.photos.map(async p => p.blob ? {data: await toData(p.blob)} : p))});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({version: 1, edits: out})], {type: 'application/json'}));
  a.download = 'sauvegarde-fleurs-oiseaux-arbres.json'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
};
$('importBtn').onclick = () => $('importFile').click();
$('importFile').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  let list;
  try {
    const base = new Map(ITEMS.flatMap(i => i.photos.map(p => [p.src, p])));
    list = JSON.parse(await f.text()).edits.map(x => {
      if (typeof x.id !== 'string') throw 0;
      if (x.deleted) return [x.id, {id: x.id, deleted: true}];
      if (!CATS[x.cat] || !x.fr || !x.ar) throw 0;
      const photos = x.photos.map(p => p.data ? {blob: toBlob(p.data)} : base.get(p.src)).filter(Boolean);
      return [x.id, {id: x.id, cat: x.cat, fr: String(x.fr), ar: String(x.ar), photos, created: +x.created || 0}];
    });
  } catch { return toast('Ce fichier n’est pas une sauvegarde de ce site.'); }
  const old = new Map(edits), next = new Map(list);
  const all = m => [...new Set([...old.keys(), ...next.keys()])].map(id => [id, m.get(id) || null]);
  if (await store(all(next))) toast('Sauvegarde restaurée.', () => store(all(old)));
});

/* ---------- Crédits et entrée ---------- */
$('creditsBtn').onclick = () => {
  $('crList').innerHTML = ITEMS.map(i => `<li><b>${esc(i.fr)}</b> : ${esc(i.photos.map(p => p.credit).join(' ; '))}</li>`).join('');
  $('credits').showModal();
};
$('logout').onclick = () => { mem.clear(); location.reload(); };
async function enter() {
  mem.set('in', '1'); admin = mem.get('admin') === '1';
  await openDb(); merge();
  $('gate').hidden = true; $('app').hidden = false; route();
}
$('gate').style.backgroundImage = `url("${GATE}")`;
$('gateForm').addEventListener('submit', e => {
  e.preventDefault();
  if (okPass($('gatePw').value)) enter();
  else { $('gateErr').textContent = 'Mot de passe incorrect.'; $('gatePw').select(); }
});
mem.get('in') === '1' ? enter() : $('gatePw').focus();
}
