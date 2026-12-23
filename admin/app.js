/* لوحة إدارة التلاوات — بلا سيرفر وبلا أدوات بناء.
   كل الكتابة تمرّ على GitHub API من المتصفح برمز المستخدم المحفوظ محليًا. */

const CFG = {
  owner: 'Abduallahali12',
  repo: 'tilawat-audio',
  branch: 'main',
  contentPath: 'content.json',
  partSize: 95 * 1024 * 1024,      // حجم الجزء عند تقسيم الملفات الكبيرة
  maxBrowserUpload: 500 * 1024 * 1024,
  hashLimit: 200 * 1024 * 1024,
  pagesUrl: 'https://abduallahali12.github.io/tilawat-audio/',
};

const LS = {
  token: 'tilawat_admin_token_v1',
  section: 'tilawat_admin_section_v1',
  pending: 'tilawat_admin_pending_v1',
};

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

const state = {
  token: localStorage.getItem(LS.token) || '',
  user: null,
  content: null,
  base: null,          // نسخة آخر تحميل/حفظ — للدمج عند التعارض
  sha: null,
  section: localStorage.getItem(LS.section) || 'all',
  query: '',
  filter: 'all',
  editing: null,
  file: null,
  busy: false,
};

/* ---------------- أدوات عامة ---------------- */

const AR = new Intl.NumberFormat('ar-EG');

function bytes(n) {
  if (!n && n !== 0) return '';
  const u = ['بايت', 'ك.بايت', 'م.بايت', 'ج.بايت'];
  let i = 0, v = n;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(v >= 10 || i === 0 ? 0 : 1)} ${u[i]}`;
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function toast(msg, kind = '') {
  const t = $('#toast');
  t.textContent = msg;
  t.className = `toast ${kind}`;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.add('hidden'), 3800);
}

function setSync(text, cls = '') {
  const el = $('#sync-state');
  el.textContent = text;
  el.className = `sync ${cls}`;
}

function uid(prefix = 'm') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function kindFromName(name = '') {
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (['mp3', 'm4a', 'aac', 'ogg', 'opus', 'wav', 'flac'].includes(ext)) return 'audio';
  if (['mp4', 'webm', 'mov', 'mkv', 'm4v'].includes(ext)) return 'video';
  if (ext === 'pdf') return 'pdf';
  if (['jpg', 'jpeg', 'png', 'webp', 'avif', 'gif'].includes(ext)) return 'image';
  return 'other';
}

const KIND_LABEL = { audio: 'صوت', video: 'فيديو', pdf: 'PDF', image: 'صورة', other: 'ملف' };
const KIND_ICON = { audio: '♪', video: '▶', pdf: 'PDF', image: '▣', other: '◈' };

/* ---------------- GitHub API ---------------- */

class ApiError extends Error {
  constructor(message, status, body) { super(message); this.status = status; this.body = body; }
}

async function api(path, { method = 'GET', body, raw = false, token = state.token } = {}) {
  const res = await fetch(path.startsWith('http') ? path : `https://api.github.com${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return {};
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const msg = (data && (data.message || data.error)) || `HTTP ${res.status}`;
    throw new ApiError(msg, res.status, data);
  }
  return raw ? { data, res } : data;
}

function b64encode(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function b64decode(b64) {
  const bin = atob(String(b64).replace(/\s/g, ''));
  const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/* ---------------- الدخول ---------------- */

async function verifyToken(token) {
  const user = await api('/user', { token });
  const repo = await api(`/repos/${CFG.owner}/${CFG.repo}`, { token });
  if (!repo.permissions || !repo.permissions.push) {
    throw new Error('الرمز لا يملك صلاحية كتابة (Contents: Read and write) على المستودع.');
  }
  return { user, repo };
}

async function doLogin() {
  const btn = $('#login-btn');
  const err = $('#login-error');
  const token = $('#token-input').value.trim();
  err.classList.add('hidden');
  if (!token) { err.textContent = 'الصق الرمز أولًا.'; err.classList.remove('hidden'); return; }
  btn.disabled = true; btn.textContent = 'جارٍ التحقق…';
  try {
    const { user } = await verifyToken(token);
    state.token = token;
    state.user = user;
    localStorage.setItem(LS.token, token);
    await enterApp();
  } catch (e) {
    err.textContent = e.status === 401
      ? 'الرمز غير صحيح أو منتهي. أنشئ رمزًا جديدًا من صفحة GitHub.'
      : (e.message || 'تعذّر الدخول.');
    err.classList.remove('hidden');
  } finally {
    btn.disabled = false; btn.textContent = 'دخول';
  }
}

function logout() {
  if (!confirm('حذف الرمز من هذا المتصفح؟ ستحتاج إلى لصقه مرة أخرى للدخول.')) return;
  localStorage.removeItem(LS.token);
  state.token = ''; state.user = null; state.content = null;
  $('#app-screen').classList.add('hidden');
  $('#login-screen').classList.remove('hidden');
  $('#token-input').value = '';
}

async function enterApp() {
  $('#login-screen').classList.add('hidden');
  $('#app-screen').classList.remove('hidden');
  $('#user-chip').textContent = state.user ? `@${state.user.login}` : '';
  $('#pages-link').href = CFG.pagesUrl + 'admin/';
  setSync('جارٍ التحميل…', 'busy');
  await loadContent();
}

/* ---------------- المحتوى ---------------- */

function emptyContent() {
  return { schema: 1, updatedAt: new Date().toISOString(), sections: [], materials: [] };
}

async function loadContent() {
  try {
    const data = await api(`/repos/${CFG.owner}/${CFG.repo}/contents/${CFG.contentPath}?ref=${CFG.branch}`);
    state.sha = data.sha;
    const parsed = JSON.parse(b64decode(data.content));
    parsed.sections = parsed.sections || [];
    parsed.materials = parsed.materials || [];
    state.content = parsed;
    state.base = JSON.parse(JSON.stringify(parsed));
    setSync('محفوظ', 'ok');
    render();
  } catch (e) {
    if (e.status === 404) {
      state.content = emptyContent();
      state.base = JSON.parse(JSON.stringify(state.content));
      state.sha = null;
      setSync('ملف جديد', 'ok');
      render();
      return;
    }
    if (e.status === 401) { logout(); return; }
    setSync('تعذّر التحميل', 'err');
    toast(`تعذّر تحميل المحتوى: ${e.message}`, 'err');
  }
}

function mergeContent(base, local, remote) {
  const mergeList = (key) => {
    const out = [];
    const b = new Map((base[key] || []).map(x => [x.id, x]));
    const l = new Map((local[key] || []).map(x => [x.id, x]));
    const r = new Map((remote[key] || []).map(x => [x.id, x]));
    const ids = new Set([...b.keys(), ...l.keys(), ...r.keys()]);
    for (const id of ids) {
      const bv = b.get(id), lv = l.get(id), rv = r.get(id);
      if (lv && rv) {
        const lt = lv.updatedAt || '', rt = rv.updatedAt || '';
        out.push(lt >= rt ? lv : rv);
      } else if (lv && !rv) {
        if (!bv) out.push(lv);            // إضافة محلية
      } else if (!lv && rv) {
        if (!bv) out.push(rv);            // إضافة من مكان آخر
      }
    }
    return out;
  };
  const merged = {
    schema: 1,
    updatedAt: new Date().toISOString(),
    sections: mergeList('sections'),
    materials: mergeList('materials'),
  };
  const orderOf = new Map((local.sections || []).map(s => [s.id, s.order]));
  merged.sections.sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
  return merged;
}

async function saveContent(message) {
  if (state.busy) return;
  state.busy = true;
  setSync('جارٍ الحفظ…', 'busy');
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const payload = {
          message,
          content: b64encode(JSON.stringify(state.content, null, 2)),
          branch: CFG.branch,
        };
        if (state.sha) payload.sha = state.sha;
        const res = await api(`/repos/${CFG.owner}/${CFG.repo}/contents/${CFG.contentPath}`, {
          method: 'PUT', body: payload,
        });
        state.sha = res.content.sha;
        state.base = JSON.parse(JSON.stringify(state.content));
        setSync('محفوظ', 'ok');
        return true;
      } catch (e) {
        if ((e.status === 409 || e.status === 422) && attempt === 0) {
          const fresh = await api(`/repos/${CFG.owner}/${CFG.repo}/contents/${CFG.contentPath}?ref=${CFG.branch}`);
          const remote = JSON.parse(b64decode(fresh.content));
          state.sha = fresh.sha;
          state.content = mergeContent(state.base, state.content, remote);
          continue;
        }
        throw e;
      }
    }
  } catch (e) {
    setSync('فشل الحفظ', 'err');
    toast(`تعذّر الحفظ: ${e.message}`, 'err');
    return false;
  } finally {
    state.busy = false;
  }
}

/* ---------------- العرض ---------------- */

function sectionsWithCounts() {
  const c = state.content;
  const counts = new Map();
  for (const m of c.materials) counts.set(m.section, (counts.get(m.section) || 0) + 1);
  return c.sections
    .slice()
    .sort((a, b) => (a.order ?? 99) - (b.order ?? 99))
    .map(s => ({ ...s, count: counts.get(s.id) || 0 }));
}

function render() {
  renderSections();
  renderList();
  const total = state.content.materials.length;
  $('#total-count').textContent = AR.format(total);
  const sec = state.section === 'all' ? null : state.content.sections.find(s => s.id === state.section);
  $('#section-title').textContent = sec ? sec.title : 'كل المواد';
  $('#crumb').textContent = sec ? sec.title : 'الأقسام';
  const pub = state.content.materials.filter(m => m.published).length;
  $('#section-meta').textContent = `${AR.format(total)} مادة · ${AR.format(pub)} منشورة`;
}

function renderSections() {
  const nav = $('#sections-nav');
  const secs = sectionsWithCounts();
  const rows = [{ id: 'all', title: 'كل المواد', count: state.content.materials.length }, ...secs];
  nav.innerHTML = rows.map(s => `
    <button class="section-item ${state.section === s.id ? 'active' : ''}" data-section="${esc(s.id)}">
      <span>${esc(s.title)}</span><span class="count">${AR.format(s.count)}</span>
    </button>`).join('');
  $$('#sections-nav .section-item').forEach(btn => {
    btn.addEventListener('click', () => {
      state.section = btn.dataset.section;
      localStorage.setItem(LS.section, state.section);
      render();
    });
  });
  const sel = $('#f-section');
  if (sel) {
    sel.innerHTML = secs.map(s => `<option value="${esc(s.id)}">${esc(s.title)}</option>`).join('');
  }
}

function visibleMaterials() {
  let list = state.content.materials.slice();
  if (state.section !== 'all') list = list.filter(m => m.section === state.section);
  if (state.filter === 'published') list = list.filter(m => m.published);
  if (state.filter === 'draft') list = list.filter(m => !m.published);
  if (state.query.trim()) {
    const q = state.query.trim().toLowerCase();
    list = list.filter(m => (m.title || '').toLowerCase().includes(q) || (m.fileName || '').toLowerCase().includes(q));
  }
  return list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.title || '').localeCompare(b.title || '', 'ar'));
}

function renderList() {
  const list = visibleMaterials();
  const ul = $('#list');
  const empty = $('#empty');
  empty.classList.toggle('hidden', list.length > 0);
  $('#hint').classList.toggle('hidden', list.length === 0);
  ul.innerHTML = list.map(m => {
    const kind = m.kind || 'other';
    return `
    <li class="item" draggable="true" data-id="${esc(m.id)}">
      <span class="handle" title="اسحب للترتيب">⠿</span>
      <span class="thumb">${KIND_ICON[kind] || '◈'}</span>
      <div class="item-main">
        <div class="item-title">${esc(m.title)}</div>
        <div class="item-sub">
          <span>${esc(sectionTitle(m.section))}</span><span class="dot">·</span>
          <span>${KIND_LABEL[kind] || 'ملف'}</span>
          ${m.size ? `<span class="dot">·</span><span>${bytes(m.size)}</span>` : ''}
          ${m.parts && m.parts.length ? `<span class="dot">·</span><span>${AR.format(m.parts.length)} أجزاء</span>` : ''}
          <span class="badge ${m.published ? 'on' : 'off'}">${m.published ? 'منشور' : 'غير منشور'}</span>
        </div>
      </div>
      <div class="item-actions">
        <button class="icon-btn" data-act="toggle">${m.published ? 'إلغاء النشر' : 'نشر'}</button>
        <button class="icon-btn" data-act="edit">تعديل</button>
        <button class="icon-btn del" data-act="del">حذف</button>
      </div>
      <a class="icon-btn" href="${esc(m.url || '#')}" target="_blank" rel="noopener" title="فتح الملف">↗</a>
    </li>`;
  }).join('');
  bindRows();
}

function sectionTitle(id) {
  const s = state.content.sections.find(x => x.id === id);
  return s ? s.title : id;
}

function bindRows() {
  $$('#list .item').forEach(li => {
    const id = li.dataset.id;
    li.addEventListener('dragstart', e => {
      li.classList.add('dragging');
      e.dataTransfer.setData('text/plain', id);
      e.dataTransfer.effectAllowed = 'move';
    });
    li.addEventListener('dragend', () => {
      li.classList.remove('dragging');
      $$('#list .item').forEach(x => x.classList.remove('drop-target'));
    });
    li.addEventListener('dragover', e => {
      e.preventDefault();
      li.classList.add('drop-target');
    });
    li.addEventListener('dragleave', () => li.classList.remove('drop-target'));
    li.addEventListener('drop', async e => {
      e.preventDefault();
      li.classList.remove('drop-target');
      const fromId = e.dataTransfer.getData('text/plain');
      if (fromId && fromId !== id) await reorder(fromId, id);
    });
    li.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', ev => {
      ev.preventDefault();
      const act = b.dataset.act;
      if (act === 'toggle') togglePublish(id);
      if (act === 'edit') openDialog(id);
      if (act === 'del') removeMaterial(id);
    }));
  });
}

async function reorder(fromId, toId) {
  const list = visibleMaterials();
  const from = list.findIndex(m => m.id === fromId);
  const to = list.findIndex(m => m.id === toId);
  if (from < 0 || to < 0) return;
  const moved = list.splice(from, 1)[0];
  list.splice(to, 0, moved);
  // أعِد ترقيم القسم كاملًا حسب الترتيب الجديد
  const sectionId = moved.section;
  const others = state.content.materials.filter(m => m.section !== sectionId);
  const ordered = state.content.materials.filter(m => m.section === sectionId)
    .sort((a, b) => list.findIndex(x => x.id === a.id) - list.findIndex(x => x.id === b.id));
  // استخدم ترتيب القائمة المرئية أولًا ثم بقية القسم
  const visibleIds = list.filter(m => m.section === sectionId).map(m => m.id);
  const restIds = ordered.map(m => m.id).filter(id => !visibleIds.includes(id));
  [...visibleIds, ...restIds].forEach((id, i) => {
    const m = state.content.materials.find(x => x.id === id);
    if (m) { m.order = i + 1; m.updatedAt = new Date().toISOString(); }
  });
  render();
  await saveContent(`ترتيب مواد قسم ${sectionTitle(sectionId)}`);
  toast('تم حفظ الترتيب', 'ok');
}

async function togglePublish(id) {
  const m = state.content.materials.find(x => x.id === id);
  if (!m) return;
  m.published = !m.published;
  m.updatedAt = new Date().toISOString();
  render();
  const ok = await saveContent(`${m.published ? 'نشر' : 'إلغاء نشر'}: ${m.title}`);
  if (ok) toast(m.published ? 'تم النشر' : 'تم إلغاء النشر', 'ok');
}

async function removeMaterial(id) {
  const m = state.content.materials.find(x => x.id === id);
  if (!m) return;
  if (!confirm(`حذف «${m.title}»؟ سيُحذف من القائمة ومن المستودع.`)) return;
  state.busy = true;
  setSync('جارٍ الحذف…', 'busy');
  try {
    // حذف الأصول من الـrelease (أفضل جهد)
    const assets = m.parts && m.parts.length ? m.parts : (m.assetId ? [{ assetId: m.assetId }] : []);
    for (const a of assets) {
      if (!a.assetId) continue;
      try { await api(`/repos/${CFG.owner}/${CFG.repo}/releases/assets/${a.assetId}`, { method: 'DELETE' }); }
      catch (e) { if (e.status !== 404) console.warn('asset delete', e.message); }
    }
    state.content.materials = state.content.materials.filter(x => x.id !== id);
    state.busy = false;
    const ok = await saveContent(`حذف: ${m.title}`);
    if (ok) { render(); toast('تم الحذف', 'ok'); }
  } finally {
    state.busy = false;
  }
}

/* ---------------- نافذة الإضافة/التعديل ---------------- */

function openDialog(id = null) {
  const dlg = $('#dialog');
  state.editing = id;
  state.file = null;
  $('#dialog-error').classList.add('hidden');
  $('#progress-wrap').classList.add('hidden');
  $('#file-state').classList.add('hidden');
  $('#f-file').value = '';
  $('#f-url').value = '';
  $('#dialog-title').textContent = id ? 'تعديل مادة' : 'إضافة مادة';
  renderSections();

  if (id) {
    const m = state.content.materials.find(x => x.id === id);
    $('#f-title').value = m.title || '';
    $('#f-section').value = m.section;
    $('#f-kind').value = m.kind || 'auto';
    $('#f-url').value = m.url || '';
    $('#f-notes').value = m.notes || '';
    $('#f-published').checked = !!m.published;
    if (m.fileName) {
      const fs = $('#file-state');
      fs.textContent = `الملف الحالي: ${m.fileName} (${bytes(m.size)}) — اختر ملفًا جديدًا لاستبداله.`;
      fs.classList.remove('hidden');
    }
  } else {
    $('#f-title').value = '';
    $('#f-section').value = state.section !== 'all' ? state.section : (state.content.sections[0]?.id || '');
    $('#f-kind').value = 'auto';
    $('#f-notes').value = '';
    $('#f-published').checked = true;
  }
  dlg.classList.remove('hidden');
  setTimeout(() => $('#f-title').focus(), 30);
}

function closeDialog() {
  if (state.busy) return;
  $('#dialog').classList.add('hidden');
  state.editing = null;
  state.file = null;
}

function bindDialog() {
  $('#add-btn').addEventListener('click', () => openDialog());
  $('#empty').addEventListener('click', e => { if (e.target.dataset.action === 'add') openDialog(); });
  $('#cancel-btn').addEventListener('click', closeDialog);
  $('#dialog').addEventListener('click', e => { if (e.target.id === 'dialog') closeDialog(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#dialog').classList.contains('hidden')) closeDialog(); });

  $('#f-file').addEventListener('change', e => {
    const f = e.target.files[0];
    state.file = f || null;
    const fs = $('#file-state');
    if (f) {
      fs.textContent = `${f.name} — ${bytes(f.size)}`;
      fs.classList.remove('hidden');
      if ($('#f-title').value.trim() === '') {
        $('#f-title').value = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      }
      if (f.size > CFG.maxBrowserUpload) {
        showDialogError(`الملف ${bytes(f.size)} أكبر من ٥٠٠ ميجابايت. اتركه لنا لرفعه من عندنا.`);
      }
    } else {
      fs.classList.add('hidden');
    }
  });

  const dz = $('#dropzone');
  ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove('over'); }));
  dz.addEventListener('drop', e => {
    const f = e.dataTransfer.files[0];
    if (f) {
      state.file = f;
      const fs = $('#file-state');
      fs.textContent = `${f.name} — ${bytes(f.size)}`;
      fs.classList.remove('hidden');
      if ($('#f-title').value.trim() === '') $('#f-title').value = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
    }
  });

  $('#material-form').addEventListener('submit', onSubmit);
}

function showDialogError(msg) {
  const el = $('#dialog-error');
  el.textContent = msg;
  el.classList.remove('hidden');
}

async function onSubmit(e) {
  e.preventDefault();
  const btn = $('#save-btn');
  const title = $('#f-title').value.trim();
  const section = $('#f-section').value;
  const kindSel = $('#f-kind').value;
  const url = $('#f-url').value.trim();
  const notes = $('#f-notes').value.trim();
  const published = $('#f-published').checked;

  $('#dialog-error').classList.add('hidden');
  if (!title) return showDialogError('العنوان مطلوب.');
  if (!section) return showDialogError('اختر القسم.');
  if (!state.file && !url && !state.editing) return showDialogError('اختر ملفًا أو ألصق رابطًا.');

  btn.disabled = true;
  const oldLabel = btn.textContent;
  btn.textContent = 'جارٍ الحفظ…';
  try {
    const editingId = state.editing;
    const existing = editingId ? state.content.materials.find(m => m.id === editingId) : null;
    let fileInfo = null;

    if (state.file) {
      const f = state.file;
      if (f.size > CFG.maxBrowserUpload) throw new Error('الملف أكبر من ٥٠٠ ميجابايت — يُرفع من عندنا.');
      btn.textContent = 'جارٍ الرفع…';
      $('#progress-wrap').classList.remove('hidden');
      fileInfo = await uploadFile(f, section, (p, label) => {
        $('#progress-bar').style.width = `${Math.round(p * 100)}%`;
        $('#progress-text').textContent = label;
      });
    }

    const now = new Date().toISOString();
    if (existing) {
      existing.title = title;
      existing.section = section;
      existing.kind = kindSel === 'auto' ? (fileInfo ? fileInfo.kind : (existing.kind || 'other')) : kindSel;
      existing.notes = notes;
      existing.published = published;
      existing.updatedAt = now;
      if (fileInfo) {
        Object.assign(existing, fileInfo, { kind: kindSel === 'auto' ? fileInfo.kind : kindSel });
      } else if (url) {
        existing.url = url;
      }
    } else {
      const item = {
        id: uid('mat'),
        section,
        title,
        kind: kindSel === 'auto' ? (fileInfo ? fileInfo.kind : kindFromName(url)) : kindSel,
        url: fileInfo ? fileInfo.url : url,
        fileName: fileInfo ? fileInfo.fileName : (url.split('/').pop() || ''),
        size: fileInfo ? fileInfo.size : null,
        sha256: fileInfo ? fileInfo.sha256 : null,
        parts: fileInfo ? fileInfo.parts : null,
        assetId: fileInfo ? fileInfo.assetId : null,
        published,
        notes,
        order: nextOrder(section),
        createdAt: now,
        updatedAt: now,
      };
      state.content.materials.push(item);
    }

    const ok = await saveContent(`${existing ? 'تعديل' : 'إضافة'}: ${title}`);
    if (!ok) throw new Error('لم يُحفظ التغيير في المستودع.');
    closeDialog();
    render();
    toast(existing ? 'تم حفظ التعديل' : 'تمت إضافة المادة', 'ok');
  } catch (err) {
    showDialogError(err.message || 'تعذّر الحفظ.');
  } finally {
    btn.disabled = false;
    btn.textContent = oldLabel;
    $('#progress-wrap').classList.add('hidden');
  }
}

function nextOrder(section) {
  const list = state.content.materials.filter(m => m.section === section);
  return list.reduce((max, m) => Math.max(max, m.order || 0), 0) + 1;
}

/* ---------------- الرفع ---------------- */

async function ensureRelease(sectionId) {
  const tag = `content-${sectionId}`;
  try {
    return await api(`/repos/${CFG.owner}/${CFG.repo}/releases/tags/${tag}`);
  } catch (e) {
    if (e.status !== 404) throw e;
    return await api(`/repos/${CFG.owner}/${CFG.repo}/releases`, {
      method: 'POST',
      body: {
        tag_name: tag,
        name: `محتوى قسم ${sectionTitle(sectionId)}`,
        body: 'ملفات تُرفع من لوحة الإدارة.',
        draft: false,
        prerelease: false,
      },
    });
  }
}

function safeName(name) {
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot).toLowerCase().replace(/[^a-z0-9.]/g, '') : '';
  const clean = base.normalize('NFKD').replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  return (clean || 'file') + ext;
}

function uploadBlob(uploadUrl, blob, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', uploadUrl);
    xhr.setRequestHeader('Authorization', `Bearer ${state.token}`);
    xhr.setRequestHeader('Accept', 'application/vnd.github+json');
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.upload.onprogress = e => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    xhr.onload = () => {
      let data = null;
      try { data = JSON.parse(xhr.responseText); } catch { data = { message: xhr.responseText }; }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(new ApiError(data.message || `HTTP ${xhr.status}`, xhr.status, data));
    };
    xhr.onerror = () => reject(new Error('انقطع الاتصال أثناء الرفع.'));
    xhr.ontimeout = () => reject(new Error('انتهت مهلة الرفع.'));
    xhr.send(blob);
  });
}

async function putAsset(release, name, blob, onProgress) {
  const url = `https://uploads.github.com/repos/${CFG.owner}/${CFG.repo}/releases/${release.id}/assets?name=${encodeURIComponent(name)}`;
  try {
    return await uploadBlob(url, blob, onProgress);
  } catch (e) {
    if (e.status === 422 || e.status === 409) {
      // اسم موجود: أضف لاحقة
      const alt = name.replace(/(\.[^.]+)?$/, m => `-${Date.now().toString(36).slice(-4)}${m || ''}`);
      return await uploadBlob(url.replace(encodeURIComponent(name), encodeURIComponent(alt)), blob, onProgress);
    }
    throw e;
  }
}

async function sha256(file) {
  if (file.size > CFG.hashLimit) return null;
  try {
    const buf = await file.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
  } catch { return null; }
}

function pendingKey(file) {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

function readPending(key) {
  try {
    const all = JSON.parse(localStorage.getItem(LS.pending) || '{}');
    return all[key] || null;
  } catch { return null; }
}

function writePending(key, val) {
  let all = {};
  try { all = JSON.parse(localStorage.getItem(LS.pending) || '{}'); } catch {}
  if (val === null) delete all[key];
  else all[key] = val;
  localStorage.setItem(LS.pending, JSON.stringify(all));
}

async function uploadFile(file, sectionId, onProgress) {
  const release = await ensureRelease(sectionId);
  const kind = kindFromName(file.name);
  const digest = await sha256(file);

  if (file.size <= CFG.partSize) {
    const name = safeName(file.name);
    onProgress(0, 'جارٍ الرفع…');
    const asset = await putAsset(release, name, file, p => onProgress(p, `جارٍ الرفع… ${Math.round(p * 100)}%`));
    return {
      url: asset.browser_download_url,
      fileName: asset.name,
      size: asset.size,
      sha256: digest,
      parts: null,
      assetId: asset.id,
      kind,
    };
  }

  // ملف كبير: أجزاء قابلة للاستكمال
  const key = pendingKey(file);
  const pending = readPending(key) || { parts: {} };
  const total = Math.ceil(file.size / CFG.partSize);
  const parts = [];
  for (let i = 0; i < total; i++) {
    const start = i * CFG.partSize;
    const end = Math.min(file.size, start + CFG.partSize);
    const blob = file.slice(start, end);
    const partName = `${safeName(file.name)}.part${String(i + 1).padStart(2, '0')}`;
    const done = pending.parts[i];
    if (done && done.size === blob.size) {
      parts.push(done);
      onProgress((i + 1) / total, `الجزء ${i + 1}/${total} مرفوع سابقًا`);
      continue;
    }
    const basePct = i / total;
    const asset = await putAsset(release, partName, blob, p => {
      onProgress(basePct + p / total, `رفع الجزء ${i + 1}/${total} — ${Math.round(p * 100)}%`);
    });
    const rec = { name: asset.name, size: asset.size, url: asset.browser_download_url, assetId: asset.id };
    pending.parts[i] = rec;
    writePending(key, pending);
    parts.push(rec);
  }
  writePending(key, null);
  return {
    url: parts[0].url,
    fileName: safeName(file.name),
    size: file.size,
    sha256: digest,
    parts,
    assetId: null,
    kind,
  };
}

/* ---------------- ربط الواجهة ---------------- */

function bindChrome() {
  $('#login-btn').addEventListener('click', doLogin);
  $('#token-input').addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); });
  $('#logout-btn').addEventListener('click', logout);
  $('#reload-btn').addEventListener('click', async () => { setSync('جارٍ التحميل…', 'busy'); await loadContent(); });
  $('#search').addEventListener('input', e => { state.query = e.target.value; renderList(); });
  $('#filter').addEventListener('change', e => { state.filter = e.target.value; renderList(); });
  $('#repo-link').href = `https://github.com/${CFG.owner}/${CFG.repo}`;
}

(async function init() {
  bindChrome();
  bindDialog();
  if (state.token) {
    try {
      const { user } = await verifyToken(state.token);
      state.user = user;
      await enterApp();
      return;
    } catch (e) {
      if (e.status === 401) { localStorage.removeItem(LS.token); state.token = ''; }
    }
  }
  $('#login-screen').classList.remove('hidden');
})();
