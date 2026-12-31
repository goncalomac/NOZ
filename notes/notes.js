{
const KEY = 'project-notes-v1';
const COLOURS = [['Blue', '#0f5fd6'], ['Tomato', '#c2321f'], ['Teal', '#0b7a75'], ['Pink', '#b8256e'], ['Violet', '#5b3fc4'], ['Copper', '#a34a00'], ['Slate', '#3d4854']];
const KINDS = { todo: 'To do', note: 'Note', idea: 'Idea' };
const STATUS = { active: 'Working on it', paused: 'Paused', finished: 'Finished' };
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const day = t => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const options = (o, now) => Object.entries(o).map(([v, l]) => `<option value="${esc(v)}"${v === now ? ' selected' : ''}>${esc(l)}</option>`).join('');

function sample() {
  const p = (name, about, colour, status, items) => ({ id: uid(), name, about, colour, status,
    items: items.map(([kind, text, done]) => ({ id: uid(), kind, text, done: !!done, at: Date.now() })) });
  return { sample: true, view: null, drafts: {}, projects: [
    p('Portfolio website', 'A simple site that shows my work', COLOURS[0][1], 'active', [
      ['todo', 'Make the menu work on phones'], ['todo', 'Write the About page'], ['todo', 'Shrink the photos so pages load faster'], ['todo', 'Choose a domain name', 1],
      ['note', 'Pages: Home, Work, About, Contact.\nKeep each project to three photos and a short text.'], ['note', 'The contact form still needs somewhere to send messages.'],
      ['idea', 'Show before and after photos with a slider'], ['idea', 'Dark theme that follows the computer']]),
    p('Weather station', 'Temperature and rain on the balcony', COLOURS[1][1], 'active', [
      ['todo', 'Solder the rain sensor'], ['todo', 'Find a waterproof box'], ['note', 'The sensor reads about 1 degree too warm when it is in direct sun.'], ['idea', 'Send a message before it rains']]),
    p('Oak bookshelf', 'For the living room wall', COLOURS[2][1], 'paused', [
      ['todo', 'Measure the wall again'], ['note', 'Five shelves, 30 cm deep.']]),
  ] };
}

// Accept only the shape we know, so a damaged backup cannot break the app.
function clean(d) {
  if (!d || !Array.isArray(d.projects)) return null;
  const projects = d.projects.filter(p => p && typeof p === 'object').map(p => ({
    id: String(p.id || uid()), name: String(p.name || 'Untitled'), about: String(p.about || ''),
    colour: COLOURS.some(c => c[1] === p.colour) ? p.colour : COLOURS[0][1],
    status: Object.hasOwn(STATUS, p.status) ? p.status : 'active',
    items: (Array.isArray(p.items) ? p.items : []).filter(i => i && i.text).map(i => ({
      id: String(i.id || uid()), kind: Object.hasOwn(KINDS, i.kind) ? i.kind : 'note', text: String(i.text), done: !!i.done, at: Number(i.at) || Date.now() })),
  }));
  return { sample: !!d.sample, view: d.view || null, drafts: d.drafts && typeof d.drafts === 'object' ? d.drafts : {}, projects };
}

let storageWorks = true;
function load() {
  let raw = null;
  try { raw = localStorage.getItem(KEY); } catch { storageWorks = false; }
  if (!raw) return null;
  try { const d = clean(JSON.parse(raw)); if (d) return d; } catch {}
  try { localStorage.setItem(KEY + '-damaged-' + Date.now(), raw); } catch {}
  return null;
}
let data = load() || sample(), editing = null, kind = 'todo', query = '', parsed = [];

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(data)); storageWorks = true; }
  catch { if (storageWorks) toast('This browser is not saving your notes. Copy a backup before you close it.'); storageWorks = false; }
}
const project = () => data.projects.find(p => p.id === data.view);
const open = p => p.items.filter(i => i.kind === 'todo' && !i.done);
const find = id => { for (const p of data.projects) { const i = p.items.find(i => i.id === id); if (i) return [p, i]; } return []; };

function drawNav() {
  const order = Object.keys(STATUS);
  const list = [...data.projects].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
  $('nav').innerHTML = `<button data-view=""${!data.view && !query ? ' aria-current="page"' : ''}><span>All projects</span></button>` +
    list.map(p => `<button data-view="${esc(p.id)}" class="${p.status}" style="--c:${p.colour}"${p.id === data.view && !query ? ' aria-current="page"' : ''}><i></i><span>${esc(p.name)}</span><small>${open(p).length || ''}</small></button>`).join('') +
    `<button data-new><span>+ New project</span></button>`;
}

function itemHtml(i) {
  if (i.id === editing) return `<div class="edit"><textarea id="edit-text" aria-label="Edit">${esc(i.text)}</textarea>
    <div><select id="edit-kind" aria-label="Kind">${options(KINDS, i.kind)}</select>
    <select id="edit-project" aria-label="Project">${options(Object.fromEntries(data.projects.map(p => [p.id, p.name])), data.view)}</select></div>
    <div><button data-delete="${esc(i.id)}">Delete</button><button class="go" data-stop>Done</button></div></div>`;
  const text = `<button class="text" data-edit="${esc(i.id)}">${esc(i.text)}${i.kind === 'todo' ? '' : `<small>${day(i.at)}</small>`}</button>`;
  return i.kind === 'todo'
    ? `<div class="todo${i.done ? ' done' : ''}"><button class="tick" role="checkbox" aria-checked="${i.done}" aria-label="${esc(i.text)}" data-tick="${esc(i.id)}"></button>${text}</div>`
    : `<div class="${i.kind}">${text}</div>`;
}

function drawProject(p) {
  const of = k => p.items.filter(i => i.kind === k);
  const todo = open(p), done = of('todo').filter(i => i.done), notes = of('note'), ideas = of('idea');
  const col = (title, list, empty, more = '') => `<section><h3>${title} <small>${list.length || ''}</small></h3>${list.map(itemHtml).join('') || `<p class="empty">${empty}</p>`}${more}</section>`;
  return `<div style="--c:${p.colour}">
    <header class="band"><textarea class="name" id="p-name" rows="1" maxlength="80" aria-label="Project name">${esc(p.name)}</textarea>
      <textarea class="about" id="p-about" rows="1" maxlength="160" aria-label="What this project is" placeholder="What is this project, in one line?">${esc(p.about)}</textarea>
      <div class="meta"><select id="p-status" aria-label="Status">${options(STATUS, p.status)}</select>
      <details class="opts"><summary>Colour and delete</summary><div class="sw">${COLOURS.map(([n, c]) => `<button data-colour="${c}" style="--s:${c}" aria-label="${n}" title="${n}" aria-pressed="${c === p.colour}"></button>`).join('')}</div>
      <button class="del" data-remove>Delete project</button></details></div></header>
    <form class="add" id="add-form"><textarea id="add-text" rows="1" aria-label="Write something new" placeholder="Write something, then press Enter">${esc(data.drafts[p.id] || '')}</textarea>
      <div role="group" aria-label="What kind is it?">${Object.entries(KINDS).map(([k, l]) => `<label><input type="radio" name="kind" id="kind-${k}" value="${k}"${k === kind ? ' checked' : ''}><span>${l}</span></label>`).join('')}<button class="go">Add</button></div></form>
    <div class="cols">${col('To do', todo, 'Nothing left to do here.', done.length ? `<details id="done"${$('done')?.open || done.some(i => i.id === editing) ? ' open' : ''}><summary>Finished (${done.length})</summary>${done.map(itemHtml).join('')}</details>` : '')}
    ${col('Notes', notes, 'Things worth remembering go here.')}${col('Ideas', ideas, 'Things you might do one day go here.')}</div></div>`;
}

function drawAll() {
  if (!data.projects.length) return `<header class="band plain"><h2>Start your first project</h2></header><div class="list"><p>Each project gets its own page for to-dos, notes and ideas.</p><div class="row" style="justify-content:start"><button class="go" data-new>New project</button><button data-import>Bring in a notes file</button></div></div>`;
  return `<header class="band plain"><h2>All projects</h2></header><div class="list">${data.projects.map(p => {
    const t = open(p), n = t.length;
    return `<button class="card${p.status === 'active' ? '' : ' off'}" data-view="${esc(p.id)}" style="--c:${p.colour}"><b>${esc(p.name)}</b><span>${p.status !== 'active' ? STATUS[p.status] : n ? 'Next: ' + esc(t[0].text) : 'Nothing left to do'}</span><span>${n} to do</span></button>`; }).join('')}</div>`;
}

function drawSearch() {
  const q = query.toLowerCase(), hits = [];
  for (const p of data.projects) {
    if ((p.name + ' ' + p.about).toLowerCase().includes(q)) hits.push([p, null]);
    for (const i of p.items) if (i.text.toLowerCase().includes(q)) hits.push([p, i]);
  }
  const lit = s => { const at = s.toLowerCase().indexOf(q); return at < 0 ? esc(s) : esc(s.slice(0, at)) + `<mark>${esc(s.slice(at, at + q.length))}</mark>` + esc(s.slice(at + q.length)); };
  return `<header class="band plain"><h2>${hits.length ? `${hits.length} found` : 'Nothing found'}</h2></header><div class="list">${hits.map(([p, i]) =>
    `<button class="hit" data-view="${esc(p.id)}" data-item="${i ? esc(i.id) : ''}" style="--c:${p.colour}">${lit(i ? i.text : p.name)}<small><i></i>${i ? `${esc(p.name)}, ${KINDS[i.kind].toLowerCase()}${i.done ? ', finished' : ''}` : 'Project'}</small></button>`).join('') || '<p class="empty">Try a shorter word.</p>'}</div>`;
}

function draw() {
  const p = project();
  if (!p) data.view = null;
  drawNav();
  $('main').innerHTML = (data.sample ? '<div class="sample">These are example projects.<button data-clear>Start mine</button></div>' : '') +
    (query ? drawSearch() : p ? drawProject(p) : drawAll());
}
const change = () => { save(); draw(); };

let timer;
function toast(text, undo) {
  clearTimeout(timer);
  $('toast').textContent = text;
  $('toast').hidden = false;
  if (undo) {
    const b = document.createElement('button');
    b.textContent = 'Undo';
    b.onclick = () => { undo(); $('toast').hidden = true; change(); };
    $('toast').append(b);
  } else $('toast').append(' ');
  timer = setTimeout(() => $('toast').hidden = true, 8000);
}

function removeItem(p, i) {
  const at = p.items.indexOf(i);
  p.items.splice(at, 1);
  toast('Deleted.', () => p.items.splice(at, 0, i));
}
function stopEditing() {
  const [p, i] = find(editing);
  editing = null;
  if (i && !i.text.trim()) { i.text = i.before || '(empty)'; removeItem(p, i); }
  if (i) delete i.before;
}
function go(view, item) {
  stopEditing();
  query = $('search').value = '';
  data.view = view || null;
  editing = item || null;
  change();
  $('main').scrollTop = 0;
  if (item) { $('edit-text').scrollIntoView({ block: 'center' }); $('edit-text').focus(); }
}
function newProject(name, about = '') {
  const used = data.projects.map(p => p.colour);
  const colour = (COLOURS.find(c => !used.includes(c[1])) || COLOURS[data.projects.length % COLOURS.length])[1];
  const p = { id: uid(), name, about, colour, status: 'active', items: [] };
  data.projects.push(p);
  return p;
}
function openImport() {
  $('import-1').hidden = false; $('import-2').hidden = true; $('import-error').textContent = '';
  $('import-dialog').showModal();
}

document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset, p = project();
  if ('close' in d) b.closest('dialog').close();
  else if ('new' in d) { $('new-form').reset(); $('new-dialog').showModal(); }
  else if ('import' in d) openImport();
  else if ('view' in d) go(d.view, d.item);
  else if ('clear' in d) { const old = data; data = { sample: false, view: null, drafts: {}, projects: [] }; editing = null; change(); toast('Examples removed.', () => data = old); }
  else if (d.tick) { const i = find(d.tick)[1]; i.done = !i.done; change(); document.querySelector(`[data-tick="${CSS.escape(i.id)}"]`)?.focus(); }
  else if (d.edit) { stopEditing(); editing = d.edit; const i = find(editing)[1]; i.before = i.text; draw(); const t = $('edit-text'); t.focus(); t.setSelectionRange(t.value.length, t.value.length); }
  else if ('stop' in d) { stopEditing(); change(); }
  else if (d.delete) { const [q, i] = find(d.delete); editing = null; delete i.before; removeItem(q, i); change(); }
  else if (d.colour) { p.colour = d.colour; change(); }
  else if ('remove' in d) { const at = data.projects.indexOf(p); data.projects.splice(at, 1); data.view = null; editing = null; change(); toast(`Deleted ${p.name}.`, () => { data.projects.splice(at, 0, p); data.view = p.id; }); }
});

document.addEventListener('input', e => {
  const t = e.target, p = project();
  if (t.id === 'search') { stopEditing(); query = t.value.trim(); draw(); return; }
  if (t.id === 'edit-text') find(editing)[1].text = t.value;
  else if (t.id === 'p-name') { p.name = t.value.replace(/\n/g, ' ') || 'Untitled'; drawNav(); }
  else if (t.id === 'p-about') p.about = t.value.replace(/\n/g, ' ');
  else if (t.id === 'add-text') data.drafts[p.id] = t.value;
  else return;
  save();
});

document.addEventListener('change', e => {
  const t = e.target, p = project();
  if (t.name === 'kind') { kind = t.value; $('add-text').focus(); }
  else if (t.id === 'p-status') { p.status = t.value; change(); }
  else if (t.id === 'edit-kind') { find(editing)[1].kind = t.value; change(); }
  else if (t.id === 'edit-project') {
    const [from, i] = find(editing), to = data.projects.find(x => x.id === t.value);
    from.items.splice(from.items.indexOf(i), 1); to.items.push(i);
    stopEditing(); change(); toast(`Moved to ${to.name}.`);
  }
});

document.addEventListener('keydown', e => {
  if (e.isComposing) return;
  const id = e.target.id;
  if (e.key === 'Enter' && !e.shiftKey && id === 'add-text') { e.preventDefault(); $('add-form').requestSubmit(); }
  else if (e.key === 'Enter' && (id === 'p-name' || id === 'p-about')) { e.preventDefault(); e.target.blur(); }
  else if ((e.key === 'Escape' || (e.key === 'Enter' && e.ctrlKey)) && id === 'edit-text') { stopEditing(); change(); }
  else if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && !document.querySelector('dialog[open]')) { e.preventDefault(); $('search').focus(); }
});

document.addEventListener('submit', e => {
  if (e.target.id === 'add-form') {
    e.preventDefault();
    const p = project(), text = $('add-text').value.trim();
    if (text) { p.items.push({ id: uid(), kind, text, done: false, at: Date.now() }); delete data.drafts[p.id]; change(); }
    $('add-text').focus();
  } else if (e.target.id === 'new-form') {
    const name = $('new-name').value.trim();
    if (!name) { e.preventDefault(); return; }
    go(newProject(name, $('new-about').value.trim()).id);
  }
});

$('open-import').onclick = openImport;
$('import-file').onchange = async e => {
  const f = e.target.files[0];
  if (f) $('import-text').value = decodeFile(await f.arrayBuffer());
  e.target.value = '';
};
$('import-back').onclick = openImportStep1;
function openImportStep1() { $('import-1').hidden = false; $('import-2').hidden = true; }
$('import-read').onclick = () => {
  const text = $('import-text').value;
  let backup = null;
  if (text.trim().startsWith('{')) try { backup = clean(JSON.parse(text)); } catch {}
  if (backup) {
    const old = data; data = backup; editing = null; $('import-text').value = ''; $('import-dialog').close(); change();
    toast('Backup restored.', () => data = old);
    return;
  }
  parsed = parseNotes(text);
  if (!parsed.length) { $('import-error').textContent = 'There is no text to sort yet. Choose a file or paste your notes.'; return; }
  $('import-error').textContent = '';
  $('import-preview').innerHTML = parsed.map((p, a) => `<input class="pname" id="pname-${a}" maxlength="80" aria-label="Project name" value="${esc(p.name)}">` +
    p.items.map((i, b) => `<div class="pitem"><span>${i.done ? '✓ ' : ''}${esc(i.text)}</span><select id="pkind-${a}-${b}" aria-label="Kind">${options({ ...KINDS, skip: 'Leave out' }, i.kind)}</select></div>`).join('')).join('');
  $('import-1').hidden = true; $('import-2').hidden = false;
};
$('import-add').onclick = () => {
  if (data.sample) data = { sample: false, view: null, drafts: {}, projects: [] };
  let count = 0;
  parsed.forEach((q, a) => {
    const name = $(`pname-${a}`).value.trim() || q.name;
    const items = q.items.map((i, b) => ({ ...i, kind: $(`pkind-${a}-${b}`).value })).filter(i => i.kind !== 'skip');
    const p = data.projects.find(x => x.name.toLowerCase() === name.toLowerCase()) || newProject(name);
    for (const i of items) { p.items.push({ id: uid(), kind: i.kind, text: i.text, done: i.kind === 'todo' && i.done, at: Date.now() }); count++; }
  });
  $('import-text').value = '';
  $('import-dialog').close();
  go(null);
  toast(`Added ${count} ${count === 1 ? 'entry' : 'entries'}.`);
};

// Inside a preview frame downloads are blocked, so the backup is copied instead.
const framed = window.self !== window.top;
if (framed) $('backup').textContent = 'Copy a backup';
$('backup').onclick = async () => {
  const text = JSON.stringify(data, null, 1);
  if (framed) {
    try { await navigator.clipboard.writeText(text); toast('Backup copied. Paste it somewhere safe.'); }
    catch { toast('This browser did not allow copying.'); }
    return;
  }
  const d = new Date(), a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = `project-notes-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
};

// Two windows open: keep the other one up to date, unless something is being typed here.
addEventListener('storage', e => {
  if (e.key !== KEY || editing) return;
  const fresh = load();
  if (fresh) { fresh.view = data.view; data = fresh; if (!/TEXTAREA|INPUT/.test(document.activeElement.tagName)) draw(); }
});

if (data.sample && !data.view) data.view = data.projects[0]?.id || null;
draw();
}
