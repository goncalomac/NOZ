// Turns the text of a plain notes file into projects with to-dos, notes and ideas.
const SECTIONS = [
  ['todo', /^(to[ -]?dos?|tasks?|tarefas|por fazer|a fazer)$/i],
  ['idea', /^(ideas?|ideias?)$/i],
  ['note', /^(notes?|notas?)$/i],
];

function parseNotes(text) {
  const projects = [];
  let project = null, kind = null, para = null;
  const add = (k, t, done = false) => {
    if (!project) projects.push(project = { name: 'From my notes file', items: [] });
    const item = { kind: k, text: t, done };
    project.items.push(item);
    return item;
  };
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const next = (lines[i + 1] || '').trim();
    if (!line) { para = null; continue; }
    if (/^([-=_*])\1{2,}$/.test(line)) { para = null; continue; }   // a ruled line

    const hash = /^#+\s+/.test(line);
    const underlined = /^(={3,}|-{3,})$/.test(next);
    const bare = line.replace(/^#+\s+/, '').replace(/\s*:$/, '');
    const section = SECTIONS.find(s => s[1].test(bare));
    if (section) { kind = section[0]; para = null; continue; }

    const bullet = /^([-*•+]|\d+[.)])\s+/.test(line);
    const box = line.match(/^(?:[-*•+]\s*)?\[([ xX✓]?)\]\s*(.+)$/);
    const capitals = /\p{Lu}{3}/u.test(line) && line === line.toUpperCase() && !/[.!?]$/.test(line);
    if (!box && !bullet && line.length <= 60 && (hash || underlined || line.endsWith(':') || capitals)) {
      projects.push(project = { name: bare, items: [] });
      kind = null; para = null;
      continue;
    }
    if (box) { add('todo', box[2], !!box[1].trim()); para = null; continue; }
    const said = line.replace(/^[-*•+]\s+/, '').match(/^(to[ -]?do|idea|ideia|note|nota)\s*[:\-]\s*(.+)$/i);
    if (said) { add(/^t/i.test(said[1]) ? 'todo' : /^i/i.test(said[1]) ? 'idea' : 'note', said[2]); para = null; continue; }
    if (bullet) { add(kind || 'todo', line.replace(/^([-*•+]|\d+[.)])\s+/, '')); para = null; continue; }
    // Plain lines that follow each other are one note, unless a section says they are separate.
    if (kind && kind !== 'note') add(kind, line);
    else if (para) para.text += '\n' + line;
    else para = add('note', line);
  }
  return projects.filter(p => p.items.length || projects.length > 1);
}

// Notepad saves as UTF-8, UTF-16 or the old Windows encoding, depending on its age.
function decodeFile(buffer) {
  const b = new Uint8Array(buffer);
  if (b[0] === 0xFF && b[1] === 0xFE) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xFE && b[1] === 0xFF) return new TextDecoder('utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); }
  catch { return new TextDecoder('windows-1252').decode(b); }
}

if (typeof module !== 'undefined') module.exports = { parseNotes, decodeFile };
