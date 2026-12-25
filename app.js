'use strict';
{
const $ = id => document.getElementById(id);
const CATS = {
  fleurs:  {fr: 'Fleurs',  ar: 'زهور',  add: 'Ajouter une fleur', per: 'Floraison'},
  oiseaux: {fr: 'Oiseaux', ar: 'طيور',  add: 'Ajouter un oiseau', per: 'Période'},
  arbres:  {fr: 'Arbres',  ar: 'أشجار', add: 'Ajouter un arbre',  per: 'Saison'},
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
   TEXTES (textes.js) = description, utilité, etc. de chaque fiche.
   edits = ce que l'admin a changé : id -> fiche modifiée/ajoutée, ou {deleted:true}.
   Les ordres choisis sont aussi dans edits : 'ordre:fleurs'... et 'ordre:categories' -> {ordre: [ids]}. */
const BASE = ITEMS.map(i => ({...i, ...TEXTES[i.id]}));
const CATKEY = 'ordre:categories';
let db = null, edits = new Map(), items = [], cats = Object.keys(CATS);
const req = r => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
/* Trois rangements possibles :
   - publié sur Claude (CLOUD) : base partagée, les visiteurs voient les changements ;
   - GitHub Pages (GH) : brouillon dans IndexedDB, puis « Mettre en ligne » l'écrit dans modifs.json du dépôt ;
   - fichier local : IndexedDB, sur cet appareil seulement. */
const CLOUD = typeof window.claude?.use === 'function';
const GH = !CLOUD && /^[\w-]+\.github\.io$/.test(location.hostname) && location.pathname.split('/')[1]
  ? {owner: location.hostname.split('.')[0], repo: location.pathname.split('/')[1], branch: 'gh-pages'} : null;
// GH : ce qui est en ligne (remote) et ce qui attend sur cet appareil (local). edits = les deux réunis.
let remote = new Map(), local = new Map();
const KEY = 'cle-github';
const key = {
  get() { try { return localStorage.getItem(KEY); } catch { return this.v; } },
  set(v) { this.v = v; try { localStorage.setItem(KEY, v); } catch {} },
  drop() { this.v = null; try { localStorage.removeItem(KEY); } catch {} },
};
const combine = () => {
  edits = new Map(remote);
  for (const [id, e] of local) e.reset ? edits.delete(id) : edits.set(id, e);
};
async function api(path, body) {
  const res = await fetch(`https://api.github.com/repos/${GH.owner}/${GH.repo}/contents/${path}${body ? '' : `?ref=${GH.branch}`}`, {
    method: body ? 'PUT' : 'GET', cache: 'no-store',
    headers: {Accept: 'application/vnd.github+json', Authorization: `Bearer ${key.get()}`},
    body: body && JSON.stringify({...body, branch: GH.branch}),
  });
  if (!res.ok) throw Object.assign(new Error(`GitHub ${res.status}`), {status: res.status});
  return res.json();
}
const b64 = async blob => (await toData(blob)).split(',')[1];
async function readOnline() {
  const f = await api('modifs.json');
  const text = new TextDecoder().decode(Uint8Array.from(atob(f.content.replace(/\s/g, '')), c => c.charCodeAt(0)));
  return {sha: f.sha, map: new Map(readEdits(JSON.parse(text).edits))};
}
async function loadGh() {
  try {
    // Avec la clé on lit directement le dépôt ; sinon le fichier publié, à jour après une ou deux minutes.
    remote = key.get() ? (await readOnline()).map : await loadPublished();
  } catch { remote = await loadPublished().catch(() => new Map()); }
}
const loadPublished = async () => new Map(readEdits((await (await fetch('modifs.json', {cache: 'no-cache'})).json()).edits));
async function publish() {
  const todo = new Map(local);
  for (const [id, e] of todo) {
    if (!e.photos?.some(p => p.blob)) continue;
    const photos = [];
    for (const p of e.photos) {
      if (!p.blob) { photos.push(p); continue; }
      const name = `ajouts/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.jpg`;
      await api(name, {message: 'Photo ajoutée depuis l’admin', content: await b64(p.blob)});
      photos.push({src: name});
    }
    // Gardé tout de suite : si la suite échoue, la photo ne sera pas renvoyée.
    const sent = {...e, photos};
    if (local.get(id) === e) { await idb([[id, sent]]); local.set(id, sent); }
    todo.set(id, sent);
  }
  for (let n = 0; ; n++) {
    const {sha, map} = await readOnline();
    for (const [id, e] of todo) e.reset ? map.delete(id) : map.set(id, e);
    const text = JSON.stringify({version: 1, edits: [...map.values()]}, null, 1);
    try {
      await api('modifs.json', {message: 'Modifications depuis l’admin', sha, content: await b64(new Blob([text]))});
      remote = map; break;
    } catch (e) { if (e.status !== 409 || n > 3) throw e; } // modifié entre-temps ailleurs : on relit et on recommence
  }
  const done = [...todo].filter(([id, e]) => local.get(id) === e).map(([id]) => [id, null]);
  await idb(done); for (const [id] of done) local.delete(id);
  combine(); merge(); render();
}
function renderGh() {
  if (!GH) return;
  const n = local.size;
  $('pubBtn').hidden = false; $('pubBtn').disabled = !n;
  $('pubBtn').textContent = n ? `Mettre en ligne (${n})` : 'Tout est en ligne';
  $('keyDrop').hidden = !key.get();
  $('saveNote').textContent = n ? 'Vos modifications sont encore seulement sur cet appareil. Appuyez sur « Mettre en ligne » pour les montrer à tous.'
    : 'Les modifications mises en ligne sont visibles sur tous les appareils.';
}
const col = {ref: null, assets: null, ready: false};
const docId = id => id.replace(':', '_');
async function openCloud() {
  const note = t => $('saveNote').textContent = t;
  note('Chargement des modifications…');
  const late = setTimeout(() => note('Les modifications enregistrées ne se chargent pas. Rechargez la page avant de modifier.'), 10000);
  const cdb = await claude.use('db');
  if (!cdb) { clearTimeout(late); return note('Connectez-vous à Claude pour voir et enregistrer les modifications.'); }
  col.assets = await claude.use('assets');
  col.ref = cdb.collection('fiches');
  col.ref.onSnapshot(snap => {
    if (snap.metadata?.fromCache && !snap.docs.length) return;
    clearTimeout(late);
    if (!snap.metadata?.fromCache) col.ready = true;
    note('Les modifications sont partagées avec toutes les personnes qui ont accès au site.');
    const next = new Map(snap.docs.map(d => d.data()).filter(e => typeof e?.id === 'string').map(e => [e.id, e]));
    const flat = m => JSON.stringify([...m].sort((a, b) => a[0] < b[0] ? -1 : 1));
    if (flat(next) === flat(edits)) return;
    edits = next; merge(); render();
  }, () => { clearTimeout(late); note('Les modifications enregistrées ne se chargent pas. Rechargez la page.'); });
}
async function saveCloud(list) {
  if (!col.ready) throw new Error('Les modifications ne sont pas encore chargées. Réessayez dans un instant.');
  const out = [];
  for (const [id, e] of list) {
    if (!e) { await col.ref.doc(docId(id)).delete(); out.push([id, null]); continue; }
    const c = {...e};
    if (e.photos) {
      c.photos = [];
      for (const p of e.photos) {
        if (!p.blob) { c.photos.push({...p}); continue; }
        if (!col.assets) throw new Error('Seul le propriétaire du site peut ajouter des photos.');
        // On garde l'adresse sur l'objet : un second essai ne renvoie pas la même photo.
        p.asset ??= (await col.assets.upload(p.blob)).id;
        c.photos.push({asset: p.asset});
      }
    }
    await col.ref.doc(docId(id)).set(JSON.parse(JSON.stringify(c)));
    out.push([id, c]);
  }
  return out;
}
async function openDb() {
  if (CLOUD) { openCloud().catch(() => $('saveNote').textContent = 'Les modifications ne peuvent pas être enregistrées ici.'); return; }
  try {
    const r = indexedDB.open('fleurs-oiseaux-arbres', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('edits', {keyPath: 'id'});
    db = await req(r);
    for (const e of await req(db.transaction('edits').objectStore('edits').getAll())) (GH ? local : edits).set(e.id, e);
  } catch { db = null; }
  if (GH) { await loadGh(); combine(); }
  else if (!db) $('saveNote').textContent = 'Attention : ce navigateur ne garde pas les modifications après fermeture.';
}
async function save(list) {
  if (CLOUD) list = await saveCloud(list);
  // Retirer une fiche déjà en ligne : il faut le noter, sinon elle reviendrait.
  if (GH) list = list.map(([id, e]) => [id, e || (remote.has(id) ? {id, reset: true} : null)]);
  await idb(list);
  for (const [id, e] of list) { const m = GH ? local : edits; e ? m.set(id, e) : m.delete(id); }
  if (GH) combine();
  merge(); render();
}
async function idb(list) {
  if (db) await new Promise((ok, ko) => {
    const t = db.transaction('edits', 'readwrite');
    for (const [id, e] of list) e ? t.objectStore('edits').put(e) : t.objectStore('edits').delete(id);
    t.oncomplete = ok; t.onerror = t.onabort = () => ko(t.error);
  });
}
const sortBy = (list, key, idOf) => {
  const rank = new Map((edits.get(key)?.ordre || []).map((id, n) => [id, n]));
  // Ce qui n'est pas encore classé (nouvelle fiche) reste devant.
  return list.map((x, n) => [rank.get(idOf(x)) ?? -1, n, x]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
};
function merge() {
  const base = new Set(BASE.map(i => i.id));
  const added = [...edits.values()].filter(e => !e.ordre && !base.has(e.id)).sort((a, b) => b.created - a.created);
  const all = [...added, ...BASE.map(i => ({...i, ...edits.get(i.id)}))].filter(i => !i.deleted);
  cats = sortBy(Object.keys(CATS), CATKEY, c => c);
  items = cats.flatMap(c => sortBy(all.filter(i => i.cat === c), 'ordre:' + c, i => i.id));
}
const urls = new WeakMap();
const src = p => {
  if (p.asset) return '/_blob/' + encodeURIComponent(p.asset);
  // Une photo ajoutée est lisible tout de suite dans le dépôt, avant la fin de la mise en ligne.
  if (!p.blob) return GH && p.src.startsWith('ajouts/') ? `https://raw.githubusercontent.com/${GH.owner}/${GH.repo}/${GH.branch}/${p.src}` : p.src;
  if (!urls.has(p.blob)) urls.set(p.blob, URL.createObjectURL(p.blob));
  return urls.get(p.blob);
};

/* ---------- Affichage ---------- */
let cat = 'fleurs', admin = false, page = null;
let sel = new Set(JSON.parse(mem.get('sel') || '[]'));
const inCat = () => items.filter(i => i.cat === cat);
const shown = () => {
  const q = norm($('q').value.trim());
  return inCat().filter(i => !q || norm(i.fr).includes(q) || norm(i.ar).includes(q));
};
// Teinte de la fiche (1 à 5) : suit la place dans la liste, donc deux voisines diffèrent.
const tint = i => 't' + (items.filter(x => x.cat === i.cat).indexOf(i) % 5 + 1);
function render() {
  document.body.dataset.cat = cat;
  $('tabs').innerHTML = cats.map(c => `<a href="#${c}" ${c === cat ? 'aria-current="page"' : ''}>${CATS[c].fr}</a>`).join('');
  $('adminBar').hidden = !admin;
  $('adminBtn').hidden = admin;
  renderGh();
  $('addBtn').textContent = CATS[cat].add;
  $('catOrder').innerHTML = '<b>Ordre des catégories</b>' + cats.map((c, n) => `<span class="chip">
    <button data-cat="${c}" data-d="-1" ${n ? '' : 'disabled'} aria-label="Mettre ${CATS[c].fr} avant">‹</button>${CATS[c].fr}
    <button data-cat="${c}" data-d="1" ${n < cats.length - 1 ? '' : 'disabled'} aria-label="Mettre ${CATS[c].fr} après">›</button></span>`).join('');
  const it = page && items.find(i => i.id === page);
  $('fiche').hidden = !it; $('list').hidden = !!it;
  document.title = it ? `${it.fr} · Fleurs, oiseaux et arbres` : 'Fleurs, oiseaux et arbres';
  if (it) renderFiche(it); else renderList();
  renderSel();
}
function renderList() {
  const list = shown(), all = inCat();
  $('hFr').textContent = CATS[cat].fr; $('hAr').textContent = CATS[cat].ar;
  $('heroPics').innerHTML = all.filter(i => i.photos.length).slice(0, 3).map(i => `<img src="${esc(src(i.photos[0]))}" alt="">`).join('');
  $('grid').innerHTML = list.map(i => {
    const n = all.indexOf(i);
    return `<li class="card ${tint(i)}" data-id="${esc(i.id)}" ${admin ? 'draggable="true"' : ''}>
      <a class="photo" href="#${esc(i.id)}" draggable="false" tabindex="-1" aria-hidden="true">${i.photos[0] ? `<img src="${esc(src(i.photos[0]))}" alt="" loading="lazy" draggable="false">` : 'Pas de photo'}</a>
      <label class="pick"><input type="checkbox" aria-label="Sélectionner ${esc(i.fr)}">Choisir</label>
      <a class="names" href="#${esc(i.id)}" draggable="false"><h3>${esc(i.fr)}</h3><p lang="ar" dir="rtl">${esc(i.ar)}</p></a>
      ${admin ? `<div class="place">
        <button data-move="-1" ${n ? '' : 'disabled'} aria-label="Avancer ${esc(i.fr)}">‹</button>
        <input type="number" inputmode="numeric" min="1" max="${all.length}" value="${n + 1}" aria-label="Position de ${esc(i.fr)}">
        <button data-move="1" ${n < all.length - 1 ? '' : 'disabled'} aria-label="Reculer ${esc(i.fr)}">›</button>
        <button class="btn ed">Modifier</button></div>` : ''}
    </li>`;
  }).join('');
  $('empty').hidden = list.length > 0;
  $('empty').textContent = $('q').value.trim() ? 'Aucun nom ne correspond à cette recherche.' : 'Cette catégorie est vide. Ajoutez une fiche depuis l’espace admin.';
}

/* ---------- Fiche détaillée ---------- */
function renderFiche(i) {
  const all = inCat(), n = all.indexOf(i), prev = all[(n - 1 + all.length) % all.length], next = all[(n + 1) % all.length];
  const facts = [['Taille', i.taille], [CATS[cat].per, i.periode], ['Où le trouver', i.lieu]].filter(f => f[1]);
  $('fiche').className = tint(i);
  $('fiche').innerHTML = `<div class="top"><div class="wrap">
    <a class="back" href="#${cat}">‹ ${CATS[cat].fr}</a>
    <div class="gal">
      <button class="big" data-photo="0" aria-label="Agrandir la photo">${i.photos[0] ? `<img src="${esc(src(i.photos[0]))}" alt="${esc(i.fr)}">` : 'Pas de photo'}</button>
      ${i.photos.length > 1 ? `<div class="thumbs">${i.photos.map((p, k) => `<button data-thumb="${k}" aria-label="Photo ${k + 1}" ${k ? '' : 'aria-current="true"'}><img src="${esc(src(p))}" alt=""></button>`).join('')}</div>` : ''}
    </div>
    <div class="info">
      <h1>${esc(i.fr)}</h1><p class="ar" lang="ar" dir="rtl">${esc(i.ar)}</p>
      ${i.sci ? `<p class="sci" lang="la">${esc(i.sci)}</p>` : ''}
      ${i.desc ? `<p class="desc">${esc(i.desc)}</p>` : '<p class="desc">Pas encore de description.</p>'}
      <div class="row"><button class="btn" id="fSel"></button><button class="btn line" id="fPrint">Imprimer cette fiche</button>${admin ? '<button class="btn line" id="fEdit">Modifier</button>' : ''}</div>
    </div></div></div>
    <div class="wrap more">
      ${i.util?.length ? `<section class="util"><h2>Utilité</h2><ul>${i.util.map(u => `<li>${esc(u)}</li>`).join('')}</ul></section>` : ''}
      ${facts.length || i.attention ? `<section class="facts"><h2>En bref</h2><dl>${facts.map(f => `<div><dt>${f[0]}</dt><dd>${esc(f[1])}</dd></div>`).join('')}</dl>${i.attention ? `<p class="warn"><b>Attention.</b> ${esc(i.attention)}</p>` : ''}</section>` : ''}
    </div>
    ${all.length > 1 ? `<nav class="wrap pn" aria-label="Autres fiches"><a href="#${esc(prev.id)}">‹ ${esc(prev.fr)}</a><a href="#${esc(next.id)}">${esc(next.fr)} ›</a></nav>` : ''}`;
}
$('fiche').addEventListener('click', e => {
  const it = items.find(i => i.id === page), b = e.target.closest('button'); if (!b || !it) return;
  if (b.dataset.thumb) {
    const k = +b.dataset.thumb, big = $('fiche').querySelector('.big');
    big.firstElementChild.src = src(it.photos[k]); big.dataset.photo = k;
    for (const t of b.parentElement.children) t === b ? t.setAttribute('aria-current', 'true') : t.removeAttribute('aria-current');
  } else if (b.dataset.photo) { if (it.photos.length) openView(it, +b.dataset.photo); }
  else if (b.id === 'fSel') { sel.has(it.id) ? sel.delete(it.id) : sel.add(it.id); renderSel(); }
  else if (b.id === 'fPrint') openPrint([it], true);
  else if (b.id === 'fEdit') openEdit(it);
});

/* ---------- Ordre (admin) ---------- */
async function place(id, to) {
  const ids = inCat().map(i => i.id), from = ids.indexOf(id);
  to = Math.max(0, Math.min(ids.length - 1, to));
  if (from < 0 || !Number.isFinite(to)) return render();
  ids.splice(to, 0, ...ids.splice(from, 1));
  const key = 'ordre:' + cat;
  await store([[key, {id: key, ordre: ids}]]);
}
const cardOf = id => [...$('grid').children].find(c => c.dataset.id === id);
$('grid').addEventListener('click', async e => {
  const b = e.target.closest('[data-move]'); if (!b) return;
  const id = b.closest('.card').dataset.id, d = +b.dataset.move;
  await place(id, inCat().findIndex(i => i.id === id) + d);
  const c = cardOf(id), again = c?.querySelector(`[data-move="${d}"]`);
  c?.scrollIntoView({block: 'nearest'}); (again?.disabled ? c.querySelector('.place input') : again)?.focus({preventScroll: true});
});
let drag = null;
$('grid').addEventListener('dragstart', e => {
  const c = e.target.closest?.('.card'); if (!c || !admin) return;
  drag = c.dataset.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', drag); c.classList.add('drag');
});
$('grid').addEventListener('dragover', e => {
  const c = e.target.closest('.card'); if (!drag) return;
  e.preventDefault();
  for (const x of $('grid').children) x.classList.toggle('over', x === c && c.dataset.id !== drag);
});
$('grid').addEventListener('drop', e => {
  const c = e.target.closest('.card'); if (!drag) return;
  e.preventDefault();
  const id = drag; drag = null;
  if (c && c.dataset.id !== id) place(id, inCat().findIndex(i => i.id === c.dataset.id));
});
$('grid').addEventListener('dragend', () => { drag = null; for (const x of $('grid').children) x.classList.remove('drag', 'over'); });
$('catOrder').addEventListener('click', async e => {
  const b = e.target.closest('[data-cat]'); if (!b) return;
  const l = [...cats], n = l.indexOf(b.dataset.cat), c = l.splice(n, 1)[0];
  l.splice(n + +b.dataset.d, 0, c);
  await store([[CATKEY, {id: CATKEY, ordre: l}]]);
});

function renderSel() {
  const ids = new Set(items.map(i => i.id));
  for (const id of sel) if (!ids.has(id)) sel.delete(id);
  mem.set('sel', JSON.stringify([...sel]));
  for (const li of $('grid').children) {
    const on = sel.has(li.dataset.id);
    li.classList.toggle('on', on); li.querySelector('.pick input').checked = on;
  }
  if ($('fSel')) $('fSel').textContent = sel.has(page) ? 'Retirer de la sélection' : 'Ajouter à la sélection';
  $('bar').hidden = !sel.size;
  $('count').textContent = `${sel.size} sélectionné${sel.size > 1 ? 's' : ''}`;
  const l = shown();
  $('selAll').textContent = l.length && l.every(i => sel.has(i.id)) ? 'Tout désélectionner' : 'Tout sélectionner';
}
function route() {
  const h = location.hash.slice(1), it = items.find(i => i.id === h), was = page;
  if (it) { cat = it.cat; page = it.id; if (!was) back = scrollY; }
  else {
    const c = CATS[h] ? h : cats[0];
    if (c !== cat) { $('q').value = ''; back = 0; }
    cat = c; page = null;
  }
  render();
  scrollTo({top: page || !was ? 0 : back, behavior: 'instant'});
}
let back = 0;
addEventListener('hashchange', route);
$('q').addEventListener('input', () => { renderList(); renderSel(); });
$('grid').addEventListener('change', e => {
  const id = e.target.closest('.card').dataset.id;
  if (e.target.type === 'number') return void place(id, Math.round(e.target.valueAsNumber) - 1);
  e.target.checked ? sel.add(id) : sel.delete(id);
  renderSel();
});
$('grid').addEventListener('click', e => {
  if (e.target.closest('.ed')) openEdit(items.find(i => i.id === e.target.closest('.card').dataset.id));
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
function openView(it, n = 0) {
  viewing = it;
  $('vFr').textContent = it.fr; $('vAr').textContent = it.ar;
  $('slides').innerHTML = it.photos.map((p, n) => `<img src="${esc(src(p))}" alt="${esc(it.fr)}, photo ${n + 1}">`).join('');
  $('prev').hidden = $('next').hidden = it.photos.length < 2;
  $('view').showModal(); $('slides').scrollTo({left: n * $('slides').clientWidth, behavior: 'instant'}); caption();
}
const go = d => { const n = viewing.photos.length; $('slides').scrollLeft = ((slide() + d + n) % n) * $('slides').clientWidth; };
$('prev').onclick = () => go(-1);
$('next').onclick = () => go(1);
$('slides').addEventListener('scroll', caption);
$('view').addEventListener('keydown', e => {
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); go(e.key === 'ArrowLeft' ? -1 : 1); }
});

/* ---------- Impression ---------- */
const PRINT = CLOUD ? 'Créer le PDF à imprimer' : 'Imprimer';
$('goPrint').textContent = PRINT;
let toPrint = [];
const opt = n => $('printForm').elements[n].value;
function pages() {
  // 9 par page : trop petit pour y mettre du texte.
  const tx = $('printForm').elements.tx;
  tx[1].disabled = opt('size') === '9'; if (tx[1].disabled) tx[0].checked = true;
  const k = toPrint.length, n = Math.ceil(k / +opt('size'));
  $('pages').textContent = `${k} fiche${k > 1 ? 's' : ''}, ${n} page${n > 1 ? 's' : ''} A4.`;
}
$('printForm').addEventListener('change', pages);
function openPrint(list, full) {
  toPrint = list; $('printForm').reset();
  if (full) { const f = $('printForm').elements; f.size.value = '1'; f.ph.value = 'all'; f.tx.value = '1'; }
  $('printT').textContent = full ? 'Imprimer cette fiche' : 'Imprimer la sélection';
  pages(); $('printDlg').showModal();
}
$('printBtn').onclick = () => openPrint(items.filter(i => sel.has(i.id)));
$('printForm').addEventListener('submit', async e => {
  e.preventDefault();
  const per = +opt('size'), all = opt('ph') === 'all', list = toPrint, tx = opt('tx') === '1', b = $('goPrint');
  b.disabled = true; b.textContent = 'Préparation…';
  if (CLOUD) {
    try { await savePdf(list, per, all, tx); $('printDlg').close(); }
    catch (e) { $('pages').textContent = e?.message?.startsWith('Le PDF') ? e.message : 'Le PDF n’a pas été enregistré. Réessayez.'; }
    b.disabled = false; b.textContent = PRINT;
    return;
  }
  let html = '';
  for (let i = 0; i < list.length; i += per) html += `<div class="sheet s${per}">${list.slice(i, i + per).map(it => {
    const ph = it.photos.slice(0, all ? 6 : 1), cr = [...new Set(ph.map(p => p.credit).filter(Boolean))].join(' ; ');
    return `<div class="fiche"><div class="ph ${ph.length > 1 ? 'many' : ''}">${ph.map(p => `<img src="${esc(src(p))}" alt="">`).join('')}</div><h3>${esc(it.fr)}</h3><p lang="ar" dir="rtl">${esc(it.ar)}</p>${tx ? `<div class="tx">${it.desc ? `<p>${esc(it.desc)}</p>` : ''}${it.util?.length ? `<p><b>Utilité :</b> ${esc(it.util.join(' ; '))}.</p>` : ''}${it.attention ? `<p><b>Attention :</b> ${esc(it.attention)}</p>` : ''}</div>` : ''}<small>${esc(cr)}</small></div>`;
  }).join('')}</div>`;
  $('print').innerHTML = html;
  await Promise.all([...$('print').querySelectorAll('img')].map(i => i.decode().catch(() => {})));
  await Promise.all(['a', 'ا'].map(t => document.fonts.load('600 20px Alexandria', t).catch(() => {})));
  b.disabled = false; b.textContent = PRINT;
  $('printDlg').close();
  print();
});

/* Sur Claude, la page n'a pas le droit d'ouvrir la fenêtre d'impression :
   on dessine les pages A4 et on propose un PDF. */
async function savePdf(list, per, all, tx) {
  const dl = await claude.use('downloads');
  if (!dl) throw new Error('Le PDF n’est pas disponible ici. Ouvrez le site connecté à Claude.');
  await Promise.all(['a', 'ا'].map(t => document.fonts.load('600 20px Alexandria', t)).concat(document.fonts.load('400 20px Figtree', 'a')));
  const sheets = [];
  for (let i = 0; i < list.length; i += per) sheets.push(await drawSheet(list.slice(i, i + per), per, all, tx));
  await dl.save({filename: list.length === 1 ? `${norm(list[0].fr).replace(/[^a-z0-9]+/g, '-')}.pdf` : 'fleurs-oiseaux-arbres.pdf', data: jpegPdf(sheets)});
}
const loadImg = u => new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = u; });
async function drawSheet(list, per, all, tx) {
  const W = 1654, H = 2339, mm = W / 210, M = 10 * mm, G = 6 * mm, k = Math.sqrt(per); // A4 à 200 ppp
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
  const cw = (W - 2 * M - (k - 1) * G) / k, ch = (H - 2 * M - (k - 1) * G) / k;
  const [fr, ar, txt, cr] = {1: [96, 88, 37, 22], 4: [46, 46, 25, 16], 9: [33, 35, 0, 13]}[per];
  const wrap = (t, font, w) => {
    x.font = font; const out = ['']; 
    for (const word of t.split(/\s+/)) { const l = out[out.length - 1], n = l ? l + ' ' + word : word; x.measureText(n).width > w && l ? out.push(word) : out[out.length - 1] = n; }
    return out;
  };
  for (const [n, it] of list.entries()) {
    const X = M + (n % k) * (cw + G), Y = M + Math.floor(n / k) * (ch + G), P = 3 * mm, w = cw - 2 * P;
    x.strokeStyle = '#999'; x.lineWidth = 3; x.beginPath(); x.roundRect(X, Y, cw, ch, 3 * mm); x.stroke();
    const ph = it.photos.slice(0, all ? 6 : 1), rows = [];
    const add = (t, font, size, lh, align = 'center') => { for (const l of wrap(t, font, w)) rows.push({l, font, h: size * lh, align}); };
    add(it.fr, `650 ${fr}px Alexandria`, fr, 1.25);
    add(it.ar, `500 ${ar}px Alexandria`, ar, 1.5);
    if (tx && txt) for (const t of [it.desc, it.util?.length && `Utilité : ${it.util.join(' ; ')}.`, it.attention && `Attention : ${it.attention}`]) if (t) { rows.push({l: '', h: txt * .4}); add(t, `400 ${txt}px Figtree`, txt, 1.4, 'left'); }
    const cred = [...new Set(ph.map(p => p.credit).filter(Boolean))].join(' ; ');
    if (cred) { rows.push({l: '', h: cr * .4}); add(cred, `400 ${cr}px Figtree`, cr, 1.3); }
    const th = rows.reduce((s, q) => s + q.h, 0), ih = ch - 2 * P - th - 2 * mm;
    const cols = ph.length > 1 ? 2 : 1, odd = ph.length > 1 && ph.length % 2, nr = Math.ceil((ph.length + (odd ? 1 : 0)) / cols), g = 2 * mm;
    for (const [j, p] of ph.entries()) {
      const im = await loadImg(src(p)); if (!im) continue;
      const cell = odd && j ? j + 1 : j, iw = odd && !j ? w : (w - (cols - 1) * g) / cols, h = (ih - (nr - 1) * g) / nr;
      const ix = X + P + (cell % cols) * (iw + g), iy = Y + P + Math.floor(cell / cols) * (h + g);
      const z = Math.max(iw / im.naturalWidth, h / im.naturalHeight), sw = iw / z, sh = h / z;
      x.save(); x.beginPath(); x.roundRect(ix, iy, iw, h, 1.5 * mm); x.clip();
      x.drawImage(im, (im.naturalWidth - sw) / 2, (im.naturalHeight - sh) * .3, sw, sh, ix, iy, iw, h); x.restore();
    }
    let y = Y + P + ih + 2 * mm; x.fillStyle = '#1d1a1c'; x.textBaseline = 'middle';
    for (const q of rows) {
      if (q.l) { x.font = q.font; x.textAlign = q.align; x.direction = /[\u0600-\u06ff]/.test(q.l) ? 'rtl' : 'ltr'; x.fillText(q.l, q.align === 'left' ? X + P : X + cw / 2, y + q.h / 2); }
      y += q.h;
    }
  }
  const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', .88));
  return {w: W, h: H, bytes: new Uint8Array(await blob.arrayBuffer())};
}
// PDF minimal : une image JPEG pleine page A4 par feuille.
function jpegPdf(sheets) {
  const enc = new TextEncoder(), parts = [], off = []; let pos = 0;
  const put = d => { const b = typeof d === 'string' ? enc.encode(d) : d; parts.push(b); pos += b.length; };
  const obj = (n, ...body) => { off[n] = pos; put(`${n} 0 obj\n`); body.forEach(put); put('\nendobj\n'); };
  put('%PDF-1.4\n');
  obj(1, '<</Type/Catalog/Pages 2 0 R>>');
  obj(2, `<</Type/Pages/Count ${sheets.length}/Kids[${sheets.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`);
  sheets.forEach((s, i) => {
    const n = 3 + i * 3, draw = 'q 595.28 0 0 841.89 0 0 cm /I Do Q';
    obj(n, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 595.28 841.89]/Resources<</XObject<</I ${n + 1} 0 R>>>>/Contents ${n + 2} 0 R>>`);
    obj(n + 1, `<</Type/XObject/Subtype/Image/Width ${s.w}/Height ${s.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${s.bytes.length}>>\nstream\n`, s.bytes, '\nendstream');
    obj(n + 2, `<</Length ${draw.length}>>\nstream\n${draw}\nendstream`);
  });
  const x = pos;
  put(`xref\n0 ${off.length}\n0000000000 65535 f \n${off.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size ${off.length}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`);
  return new Blob(parts, {type: 'application/pdf'});
}

/* ---------- Admin ---------- */
// Sauvegarde par fichier : inutile sur Claude, où tout est déjà partagé.
if (CLOUD) $('exportBtn').hidden = $('importBtn').hidden = true;
$('adminBtn').onclick = () => { $('loginForm').reset(); $('loginErr').textContent = ''; $('login').showModal(); };
$('loginForm').addEventListener('submit', e => {
  e.preventDefault();
  if (!okPass($('adminPw').value)) return void ($('loginErr').textContent = 'Mot de passe incorrect.');
  $('login').close(); admin = true; mem.set('admin', '1'); render(); scrollTo(0, 0);
});
$('quitAdmin').onclick = () => { admin = false; mem.set('admin', ''); render(); };

const FIELDS = [['desc', 'eDesc'], ['sci', 'eSci'], ['taille', 'eTaille'], ['periode', 'ePeriode'], ['lieu', 'eLieu'], ['attention', 'eAttention']];
const lines = t => t.split('\n').map(x => x.trim()).filter(Boolean);
let cur, draft;
function openEdit(it) {
  cur = it; draft = it ? [...it.photos] : [];
  $('editT').textContent = it ? 'Modifier la fiche' : CATS[cat].add;
  $('eFr').value = it?.fr || ''; $('eAr').value = it?.ar || '';
  for (const [k, f] of FIELDS) $(f).value = it?.[k] || '';
  $('eUtil').value = (it?.util || []).join('\n');
  $('ePerL').textContent = CATS[it?.cat || cat].per;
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
  const files = [...e.target.files], mine = draft, bad = [], ok = $('editForm').querySelector('button.btn:not([type])');
  e.target.value = ''; $('editErr').textContent = ''; ok.disabled = true;
  for (const f of files) try { mine.push({blob: await shrink(f)}); } catch { bad.push(f.name); }
  ok.disabled = false;
  if (mine !== draft) return;
  drawPhotos();
  if (bad.length) $('editErr').textContent = `Photo illisible : ${bad.join(', ')}. Essayez en JPG ou PNG.`;
});
const store = async (list) => {
  try { await save(list); return true; }
  catch (e) {
    toast(CLOUD ? (/^(Les|Seul)/.test(e?.message) ? e.message : 'Enregistrement refusé. Seuls le propriétaire et les éditeurs du site peuvent modifier.')
      : 'Enregistrement impossible : l’espace de stockage est peut-être plein.');
    return false;
  }
};
$('editForm').addEventListener('submit', async e => {
  e.preventDefault();
  const fr = $('eFr').value.trim(), ar = $('eAr').value.trim();
  if (!fr || !ar) return void ($('editErr').textContent = 'Indiquez le nom en français et en arabe.');
  const it = {id: cur?.id || `n${Date.now()}`, cat: cur?.cat || cat, fr, ar, photos: draft, created: cur?.created || Date.now(), util: lines($('eUtil').value)};
  for (const [k, f] of FIELDS) it[k] = $(f).value.trim();
  const ok = $('editForm').querySelector('button.btn:not([type])');
  ok.disabled = true; ok.textContent = 'Enregistrement…';
  const saved = await store([[it.id, it]]);
  ok.disabled = false; ok.textContent = 'Enregistrer';
  if (saved) { $('edit').close(); toast('Enregistré.'); if (!cur) { $('q').value = ''; page ? location.hash = cat : render(); } }
  else $('editErr').textContent = $('toast').firstElementChild.textContent;
});
$('eDel').onclick = async () => {
  if (!$('eDel').classList.contains('sure')) { $('eDel').classList.add('sure'); $('eDel').textContent = 'Confirmer la suppression'; return; }
  const it = cur, wasPage = page, before = edits.get(it.id), base = BASE.some(i => i.id === it.id);
  if (await store([[it.id, base ? {id: it.id, deleted: true} : null]])) {
    $('edit').close(); if (wasPage) location.hash = cat;
    toast(`Fiche supprimée : ${it.fr}.`, () => store([[it.id, before || null]]));
  }
};
$('addBtn').onclick = () => openEdit(null);

/* Sauvegarde / restauration */
// Les anciennes sauvegardes n'ont pas ces champs : on garde alors le texte d'origine.
const texts = x => {
  const o = {};
  for (const [k] of FIELDS) if (k in x) o[k] = String(x[k]);
  if (Array.isArray(x.util)) o.util = x.util.map(String);
  return o;
};
const photo = p => p.data ? {blob: toBlob(p.data)} : BASEPHOTOS.get(p.src) || (/^ajouts\/[\w-]+\.jpg$/.test(p.src) ? {src: p.src} : null);
const BASEPHOTOS = new Map(ITEMS.flatMap(i => i.photos.map(p => [p.src, p])));
// Lit et contrôle une liste de modifications (fichier de sauvegarde ou modifs.json).
const readEdits = list => list.map(x => {
  if (typeof x.id !== 'string') throw 0;
  if (x.id.startsWith('ordre:')) return [x.id, {id: x.id, ordre: x.ordre.map(String)}];
  if (x.deleted) return [x.id, {id: x.id, deleted: true}];
  if (!CATS[x.cat] || !x.fr || !x.ar) throw 0;
  return [x.id, {id: x.id, cat: x.cat, fr: String(x.fr), ar: String(x.ar), photos: x.photos.map(photo).filter(Boolean), created: +x.created || 0, ...texts(x)}];
});
const toData = b => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = ko; r.readAsDataURL(b); });
const toBlob = d => { const b = atob(d.split(',')[1]), a = Uint8Array.from(b, c => c.charCodeAt(0)); return new Blob([a], {type: 'image/jpeg'}); };
$('exportBtn').onclick = async () => {
  const out = [];
  for (const e of edits.values()) out.push(e.deleted || e.ordre ? e : {...e, photos: await Promise.all(e.photos.map(async p => p.blob ? {data: await toData(p.blob)} : p))});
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
  try { list = readEdits(JSON.parse(await f.text()).edits);
  } catch { return toast('Ce fichier n’est pas une sauvegarde de ce site.'); }
  const old = new Map(edits), next = new Map(list);
  const all = m => [...new Set([...old.keys(), ...next.keys()])].map(id => [id, m.get(id) || null]);
  if (await store(all(next))) toast('Sauvegarde restaurée.', () => store(all(old)));
});

/* Mettre en ligne (GitHub Pages) */
async function goOnline() {
  if (!key.get()) { $('keyForm').reset(); $('keyErr').textContent = ''; $('keyDlg').showModal(); return; }
  const b = $('pubBtn'); b.disabled = true; b.textContent = 'Mise en ligne…';
  try { await publish(); toast('C’est en ligne. Les autres appareils le verront dans quelques minutes.'); }
  catch (e) {
    if ([401, 403, 404].includes(e.status)) {
      key.drop(); $('keyForm').reset(); $('keyDlg').showModal();
      $('keyErr').textContent = 'GitHub refuse cette clé. Vérifiez qu’elle vise ce dépôt, avec « Contents : Read and write », et qu’elle n’a pas expiré.';
    } else toast('Mise en ligne impossible. Vérifiez votre connexion et réessayez : rien n’est perdu.');
    render();
  }
}
$('pubBtn').onclick = goOnline;
$('keyDrop').onclick = () => { key.drop(); render(); toast('Clé oubliée sur cet appareil.'); };
if (GH) $('keyLink').href = `https://github.com/settings/personal-access-tokens/new?name=${GH.repo}&target_name=${GH.owner}&expires_in=366&contents=write`;
if (GH) $('keyRepo').textContent = GH.repo;
$('keyForm').addEventListener('submit', e => {
  e.preventDefault();
  const v = $('ghKey').value.trim();
  if (!/^(github_pat_|ghp_)\w+$/.test(v)) return void ($('keyErr').textContent = 'Une clé GitHub commence par « github_pat_ ».');
  key.set(v); $('keyForm').reset(); $('keyDlg').close(); goOnline();
});

/* ---------- Crédits et entrée ---------- */
$('creditsBtn').onclick = () => {
  $('crList').innerHTML = ITEMS.map(i => `<li><b>${esc(i.fr)}</b> : ${esc(i.photos.map(p => p.credit).join(' ; '))}</li>`).join('');
  $('credits').showModal();
};
$('logout').onclick = () => {
  mem.clear(); sel.clear(); admin = false;
  $('app').hidden = true; $('gate').hidden = false; $('gateForm').reset(); $('gateErr').textContent = ''; $('gatePw').focus();
};
let opened;
async function enter() {
  mem.set('in', '1'); admin = mem.get('admin') === '1';
  await (opened ??= openDb()); merge();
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
