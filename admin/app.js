/* لوحة إدارة التلاوات — بلا سيرفر وبلا أدوات بناء.
   كل الكتابة تمرّ على GitHub API من المتصفح برمز المستخدم المحفوظ محليًا. */

/** نسخة اللوحة — تظهر في الفوتر، وتتغيّر مع كل نشر (وكمان بتروّح كاش app.js/app.css). */
const APP_VERSION = 'v7';

const CFG = {
  owner: 'Abduallahali12',
  repo: 'tilawat-audio',
  branch: 'main',
  contentPath: 'data/section-materials.json',
  mediaDir: 'media',
  directLimit: 20 * 1024 * 1024,   // أقصى حجم يُرفع مباشرة من المتصفح
  hashLimit: 200 * 1024 * 1024,
  pagesBase: 'https://abduallahali12.github.io/tilawat-audio/',
  repoUrl: 'https://github.com/Abduallahali12/tilawat-audio',
};

const saveState = { saving: false };

const SECTIONS = [
  { id: 'full-quran', title: 'المصحف الكامل', order: 1 },
  { id: 'selected-recitations', title: 'التلاوات المختارة', order: 2 },
  { id: 'lessons', title: 'الدروس والبرامج', order: 3 },
  { id: 'khutbas', title: 'الخطب', order: 4 },
  { id: 'videos', title: 'المرئيات', order: 5 },
  { id: 'adhan-makkah', title: 'مؤذنو مكة', order: 6 },
  { id: 'adhan-madinah', title: 'مؤذنو المدينة', order: 7 },
  { id: 'scientific-books', title: 'الكتب العلمية', order: 8 },
  { id: 'scientific-texts', title: 'المتون العلمية', order: 9 },
  { id: 'ruqyah', title: 'الرقية الشرعية', order: 10 },
  { id: 'adhkar', title: 'الأذكار', order: 11 },
  { id: 'tafsir', title: 'التفسير', order: 12 },
];

const MEDIA_TYPE = {
  audio: 'audio/mpeg',
  video: 'video/mp4',
  pdf: 'application/pdf',
  image: 'image/jpeg',
  other: 'application/octet-stream',
};

function kindFromMedia(t) {
  t = (t || '').toLowerCase();
  if (t.startsWith('audio')) return 'audio';
  if (t.startsWith('video')) return 'video';
  if (t === 'application/pdf') return 'pdf';
  if (t.startsWith('image')) return 'image';
  return 'other';
}

function fromRemote(x) {
  return {
    id: x.id,
    section: x.section,
    title: x.title || '',
    kind: kindFromMedia(x.mediaType),
    mediaType: x.mediaType || 'application/octet-stream',
    url: x.url || '',
    fileName: x.fileName || '',
    size: x.fileSize || 0,
    published: x.published !== false,
    notes: x.notes || '',
    order: x.sortOrder || 0,
    folderId: x.folderId ?? null,
    lessonGroupId: x.lessonGroupId ?? null,
    lessonDate: x.lessonDate ?? null,
    lessonTime: x.lessonTime ?? null,
    updatedAt: x.updatedAt || '',
    assetId: x.assetId ?? null,
    release: x.release ?? null,
    path: x.path ?? null,
  };
}

function toRemote(m) {
  const out = {
    id: m.id,
    section: m.section,
    title: m.title,
    fileName: m.fileName || '',
    mediaType: m.mediaType || MEDIA_TYPE[m.kind] || 'application/octet-stream',
    fileSize: m.size || 0,
    url: m.url || '',
    folderId: m.folderId ?? null,
    lessonGroupId: m.lessonGroupId ?? null,
    lessonDate: m.lessonDate ?? null,
    lessonTime: m.lessonTime ?? null,
    sortOrder: m.order || 0,
    updatedAt: m.updatedAt || new Date().toISOString(),
    published: m.published !== false,
    notes: m.notes || '',
  };
  if (m.assetId) out.assetId = m.assetId;
  if (m.release) out.release = m.release;
  if (m.path) out.path = m.path;
  return out;
}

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
  chosenAsset: null,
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

/* ---------------- الدخول والقفل ---------------- */

const AUTH = {
  token: 'tilawat_admin_token_v1',
  lock: 'tilawat_admin_lock_v1',
  session: 'tilawat_admin_token_session_v1',
  tries: 'tilawat_admin_tries_v1',
};

const b64 = (buf) => btoa(String.fromCharCode.apply(null, new Uint8Array(buf)));
const unb64 = (str) => Uint8Array.from(atob(str), c => c.charCodeAt(0));

async function deriveKey(pass, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 310000, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function sealToken(token, pass) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(pass, salt);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(token));
  return { v: 1, salt: b64(salt), iv: b64(iv), ct: b64(ct) };
}

async function openToken(rec, pass) {
  const key = await deriveKey(pass, unb64(rec.salt));
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(rec.iv) }, key, unb64(rec.ct));
  return new TextDecoder().decode(pt);
}

function showStep(id) {
  ['step-token', 'step-passcode', 'step-unlock', 'step-recover'].forEach(s => {
    const el = document.getElementById(s);
    if (el) el.classList.toggle('hidden', s !== id);
  });
}

function showLoginScreen(step) {
  document.getElementById('app-screen').classList.add('hidden');
  document.getElementById('login-screen').classList.remove('hidden');
  showStep(step);
}

function hideLoginScreen() {
  document.getElementById('login-screen').classList.add('hidden');
  document.getElementById('app-screen').classList.remove('hidden');
}

function showError(id, msg) {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = msg;
  el.classList.toggle('hidden', !msg);
}

async function verifyToken(token) {
  const user = await api('/user', { token });
  const repo = await api(`/repos/${CFG.owner}/${CFG.repo}`, { token });
  if (!repo.permissions || !repo.permissions.push) {
    throw new Error('الرمز لا يملك صلاحية كتابة (Contents: Read and write) على المستودع.');
  }
  return { user, repo };
}

async function enterWithToken(token) {
  const { user } = await verifyToken(token);
  state.token = token;
  state.user = user;
  hideLoginScreen();
  document.getElementById('user-chip').textContent = user ? `@${user.login}` : '';
  setSync('جارٍ التحميل…', 'busy');
  await loadContent();
}

/* --- خطوات الدخول --- */

let pendingToken = null;

async function doLogin() {
  const btn = document.getElementById('login-btn');
  const token = document.getElementById('token-input').value.trim();
  showError('login-error', '');
  if (!token) { showError('login-error', 'الصق الرمز أولًا.'); return; }
  btn.disabled = true;
  btn.textContent = 'جارٍ التحقق…';
  try {
    await verifyToken(token);
    pendingToken = token;
    showStep('step-passcode');
  } catch (e) {
    showError('login-error', e.status === 401
      ? 'الرمز غير صحيح أو منتهي. أنشئ رمزًا جديدًا من GitHub.'
      : (e.message || 'تعذّر التحقق.'));
  } finally {
    btn.disabled = false;
    btn.textContent = 'تحقق وادخل';
  }
}

async function savePasscode() {
  const p1 = document.getElementById('pass1').value;
  const p2 = document.getElementById('pass2').value;
  showError('pass-error', '');
  if (p1.length < 6) { showError('pass-error', 'كلمة السر ٦ أحرف على الأقل.'); return; }
  if (p1 !== p2) { showError('pass-error', 'الكلمتان غير متطابقتين.'); return; }
  const btn = document.getElementById('pass-save');
  btn.disabled = true;
  btn.textContent = 'جارٍ الحفظ…';
  try {
    const sealed = await sealToken(pendingToken, p1);
    localStorage.setItem(AUTH.lock, JSON.stringify(sealed));
    localStorage.removeItem(AUTH.token);
    await enterWithToken(pendingToken);
    toast('تم تفعيل قفل الجهاز', 'ok');
  } catch (e) {
    showError('pass-error', e.message || 'تعذّر حفظ القفل.');
  } finally {
    btn.disabled = false;
    btn.textContent = 'حفظ القفل والدخول';
  }
}

function lockState() {
  try { return JSON.parse(localStorage.getItem(AUTH.lock) || 'null'); } catch { return null; }
}

function triesState() {
  try { return JSON.parse(localStorage.getItem(AUTH.tries) || '{"n":0,"until":0}'); } catch { return { n: 0, until: 0 }; }
}

async function doUnlock() {
  const rec = lockState();
  if (!rec) { showLoginScreen('step-token'); return; }
  const t = triesState();
  if (t.until && Date.now() < t.until) {
    const wait = Math.ceil((t.until - Date.now()) / 1000);
    showError('unlock-error', `محاولات كثيرة. انتظر ${wait} ثانية.`);
    return;
  }
  const pass = document.getElementById('unlock-input').value;
  showError('unlock-error', '');
  const btn = document.getElementById('unlock-btn');
  btn.disabled = true;
  btn.textContent = 'جارٍ الفتح…';
  try {
    const token = await openToken(rec, pass);
    sessionStorage.setItem(AUTH.session, token);
    localStorage.setItem(AUTH.tries, JSON.stringify({ n: 0, until: 0 }));
    await enterWithToken(token);
  } catch (e) {
    const n = (t.n || 0) + 1;
    const until = n >= 5 ? Date.now() + 60000 : 0;
    localStorage.setItem(AUTH.tries, JSON.stringify({ n: until ? 0 : n, until }));
    showError('unlock-error', until
      ? 'خمس محاولات خاطئة. انتظر دقيقة.'
      : `كلمة السر غير صحيحة (محاولة ${n} من ٥).`);
  } finally {
    btn.disabled = false;
    btn.textContent = 'فتح';
  }
}

async function doRecover() {
  const token = document.getElementById('recover-token').value.trim();
  showError('recover-error', '');
  if (!token) { showError('recover-error', 'الصق الرمز.'); return; }
  const btn = document.getElementById('recover-btn');
  btn.disabled = true;
  btn.textContent = 'جارٍ التحقق…';
  try {
    await verifyToken(token);
    localStorage.removeItem(AUTH.lock);
    localStorage.removeItem(AUTH.token);
    localStorage.setItem(AUTH.tries, JSON.stringify({ n: 0, until: 0 }));
    pendingToken = token;
    showStep('step-passcode');
    toast('تم التحقق — اضبط كلمة سر جديدة', 'ok');
  } catch (e) {
    showError('recover-error', e.status === 401 ? 'رمز غير صحيح أو منتهي.' : (e.message || 'تعذّر التحقق.'));
  } finally {
    btn.disabled = false;
    btn.textContent = 'تحقق وأعد الضبط';
  }
}

function logout() {
  if (!confirm('خروج من اللوحة على هذا المتصفح؟')) return;
  localStorage.removeItem(AUTH.token);
  localStorage.removeItem(AUTH.lock);
  localStorage.removeItem(AUTH.tries);
  sessionStorage.removeItem(AUTH.session);
  state.token = ''; state.user = null; state.content = null; state.sha = null;
  pendingToken = null;
  document.getElementById('token-input').value = '';
  document.getElementById('unlock-input').value = '';
  showLoginScreen('step-token');
}

function lockNow() {
  const rec = lockState();
  if (!rec) { toast('لا يوجد قفل على هذا الجهاز. اعمل خروج ثم ادخل من جديد واضبط كلمة سر.', 'err'); return; }
  sessionStorage.removeItem(AUTH.session);
  state.token = ''; state.user = null; state.content = null; state.sha = null;
  document.getElementById('unlock-input').value = '';
  showLoginScreen('step-unlock');
}

async function boot() {
  const lock = lockState();
  const sessionToken = sessionStorage.getItem(AUTH.session);
  const storedToken = localStorage.getItem(AUTH.token);

  if (sessionToken) {
    try { await enterWithToken(sessionToken); return; } catch { sessionStorage.removeItem(AUTH.session); }
  }
  if (lock) { showLoginScreen('step-unlock'); return; }
  if (storedToken) {
    try { await enterWithToken(storedToken); return; } catch { localStorage.removeItem(AUTH.token); }
  }
  showLoginScreen('step-token');
}

/* ---------------- المحتوى ---------------- */

function emptyContent() {
  return { sections: SECTIONS, materials: [] };
}

async function loadContent() {
  try {
    const data = await api(`/repos/${CFG.owner}/${CFG.repo}/contents/${CFG.contentPath}?ref=${CFG.branch}`);
    state.sha = data.sha;
    const arr = JSON.parse(b64decode(data.content));
    const list = Array.isArray(arr) ? arr : (arr.materials || []);
    state.content = { sections: SECTIONS, materials: list.map(fromRemote) };
    state.base = JSON.parse(JSON.stringify(state.content));
    setSync('محفوظ', 'ok');
    render();
    void autoCheckVisible();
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
  const b = new Map((base.materials || []).map(x => [String(x.id), x]));
  const l = new Map((local.materials || []).map(x => [String(x.id), x]));
  const r = new Map((remote.materials || []).map(x => [String(x.id), x]));
  const out = [];
  const ids = new Set([...b.keys(), ...l.keys(), ...r.keys()]);
  for (const id of ids) {
    const bv = b.get(id), lv = l.get(id), rv = r.get(id);
    if (lv && rv) {
      const lt = lv.updatedAt || '', rt = rv.updatedAt || '';
      out.push(lt >= rt ? lv : rv);
    } else if (lv && !rv) {
      if (!bv) out.push(lv);
    } else if (!lv && rv) {
      if (!bv) out.push(rv);
    }
  }
  return { sections: SECTIONS, materials: out };
}

async function saveContent(message) {
  if (saveState.saving) return false;
  saveState.saving = true;
  setSync('جارٍ الحفظ…', 'busy');
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const payload = {
          message,
          content: b64encode(JSON.stringify(state.content.materials.map(toRemote), null, 1)),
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
    saveState.saving = false;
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
  const addBtn = $('#add-btn');
  if (addBtn) addBtn.disabled = !state.content;
  if (!state.content) return;
  renderSections();
  renderList();
  const total = state.content.materials.length;
  $('#total-count').textContent = AR.format(total);
  const sec = state.section === 'all' ? null : state.content.sections.find(s => s.id === state.section);
  $('#section-title').textContent = sec ? sec.title : 'كل المواد';
  $('#crumb').textContent = sec ? sec.title : 'الأقسام';
  const scope = state.section === 'all'
    ? state.content.materials
    : state.content.materials.filter(m => m.section === state.section);
  const pub = scope.filter(m => m.published).length;
  $('#section-meta').textContent = `${AR.format(scope.length)} مادة · ${AR.format(pub)} منشورة`;
}

function renderSections() {
  if (!state.content) return;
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
  const canDrag = window.innerWidth > 800;
  ul.innerHTML = list.map((m, index) => {
    const kind = m.kind || 'other';
    const isFirst = index === 0;
    const isLast = index === list.length - 1;
    return `
    <li class="item" draggable="${canDrag ? 'true' : 'false'}" data-id="${esc(m.id)}">
      <span class="handle" title="اسحب للترتيب">⠿</span>
      <div class="reorder">
        <button class="icon-btn" data-act="up" aria-label="طلّع" title="طلّع" ${isFirst ? 'disabled' : ''}>▲</button>
        <button class="icon-btn" data-act="down" aria-label="نزّل" title="نزّل" ${isLast ? 'disabled' : ''}>▼</button>
      </div>
      ${m.url
        ? `<a class="thumb" href="${esc(m.url)}" target="_blank" rel="noopener" title="معاينة الملف" aria-label="معاينة ${esc(m.title)}">${KIND_ICON[kind] || '◈'}</a>`
        : `<span class="thumb" title="لا يوجد ملف للمعاينة">${KIND_ICON[kind] || '◈'}</span>`}
      <div class="item-main">
        <div class="item-title">${esc(m.title)}</div>
        <div class="item-sub">
          <span>${esc(sectionTitle(m.section))}</span><span class="dot">·</span>
          <span>${KIND_LABEL[kind] || 'ملف'}</span>
          ${m.size ? `<span class="dot">·</span><span>${bytes(m.size)}</span>` : ''}
          ${m.parts && m.parts.length ? `<span class="dot">·</span><span>${AR.format(m.parts.length)} أجزاء</span>` : ''}
          <span class="badge ${m.published ? 'on' : 'off'}">${m.published ? 'منشور' : 'غير منشور'}</span>
          ${m.missing ? '<span class="badge missing">الملف مفقود</span>' : ''}
        </div>
      </div>
      <div class="item-actions">
        <button class="icon-btn" data-act="toggle">${m.published ? 'إلغاء النشر' : 'نشر'}</button>
        <button class="icon-btn" data-act="edit">تعديل</button>
        ${m.missing ? '<button class="icon-btn fix" data-act="fix" title="أعد رفع الملف — هيتحفظ بنفس مسار المادة">إصلاح</button>' : ''}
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
      if (act === 'edit') void openDialog(id);
      if (act === 'del') removeMaterial(id);
      if (act === 'up' || act === 'down') void moveMaterial(id, act === 'up' ? -1 : 1);
      if (act === 'fix') void openDialog(id);
    }));
  });
}

async function reorder(fromId, toId) {
  const list = visibleMaterials();
  const from = list.findIndex(m => String(m.id) === String(fromId));
  const to = list.findIndex(m => String(m.id) === String(toId));
  if (from < 0 || to < 0) return;
  const moved = list.splice(from, 1)[0];
  list.splice(to, 0, moved);
  // أعِد ترقيم القسم كاملًا حسب الترتيب الجديد
  const sectionId = moved.section;
  const others = state.content.materials.filter(m => m.section !== sectionId);
  const ordered = state.content.materials.filter(m => m.section === sectionId)
    .sort((a, b) => list.findIndex(x => x.id === a.id) - list.findIndex(x => x.id === b.id));
  // استخدم ترتيب القائمة المرئية أولًا ثم بقية القسم
  const visibleIds = list.filter(m => m.section === sectionId).map(m => String(m.id));
  const restIds = ordered.map(m => String(m.id)).filter(id => !visibleIds.includes(id));
  [...visibleIds, ...restIds].forEach((id, i) => {
    const m = state.content.materials.find(x => String(x.id) === String(id));
    if (m) { m.order = i + 1; m.updatedAt = new Date().toISOString(); }
  });
  render();
  await saveContent(`ترتيب مواد قسم ${sectionTitle(sectionId)}`);
  toast('تم حفظ الترتيب', 'ok');
}

/** تحريك مادة خطوة واحدة — نفس reorder() بتاعة السحب، بس بالأزرار (لمس). */
async function moveMaterial(id, delta) {
  const list = visibleMaterials();
  const from = list.findIndex(m => String(m.id) === String(id));
  const to = from + delta;
  if (from < 0 || to < 0 || to >= list.length) return;
  await reorder(id, list[to].id);
}

/** فحص تلقائي هادي بعد التحميل: القسم الظاهر بس، وبحد أقصى ٤٠ رابط — بلا توست إلا لو فيه مفقود. */
let autoCheckToken = 0;
async function autoCheckVisible() {
  const token = ++autoCheckToken;
  const list = visibleMaterials().slice(0, 40);
  if (!list.length) return;
  let missing = 0;
  const queue = list.slice();
  const worker = async () => {
    while (queue.length) {
      const item = queue.shift();
      if (!item || token !== autoCheckToken) return;
      if (!item.url) { item.missing = true; missing += 1; continue; }
      try {
        const res = await fetch(item.url, { method: 'HEAD', redirect: 'follow' });
        item.missing = res.status === 404 || res.status === 410;
        if (item.missing) missing += 1;
      } catch { /* فشل شبكة مش دليل إن الملف مفقود */ }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  if (token !== autoCheckToken) return;
  render();
  if (missing) toast(`${AR.format(missing)} ملف مفقود في القسم ده — اضغط «إصلاح» على المادة`, 'err');
}

/** فحص روابط المواد الظاهرة: أي رابط بيرجّع 404/410 بيتعلّم «الملف مفقود» — عشان ما يتكرر بصمت. */
async function checkLinks() {
  const list = visibleMaterials().slice(0, 200);
  if (!list.length) { toast('مفيش مواد في القسم ده', 'err'); return; }
  const btn = $('#check-links');
  if (btn) { btn.disabled = true; btn.textContent = 'جارٍ الفحص…'; }
  let checked = 0, missing = 0;
  const queue = list.slice();
  const worker = async () => {
    while (queue.length) {
      const item = queue.shift();
      if (!item) break;
      if (!item.url) { item.missing = true; missing += 1; checked += 1; continue; }
      try {
        const res = await fetch(item.url, { method: 'HEAD', redirect: 'follow' });
        item.missing = res.status === 404 || res.status === 410;
      } catch {
        item.missing = false; // فشل شبكة مش دليل إن الملف مفقود
      }
      if (item.missing) missing += 1;
      checked += 1;
    }
  };
  await Promise.all([worker(), worker(), worker(), worker(), worker(), worker()]);
  render();
  if (btn) { btn.disabled = false; btn.textContent = 'فحص الروابط'; }
  toast(missing ? `${AR.format(missing)} ملف مفقود من ${AR.format(checked)}` : `كل الروابط سليمة (${AR.format(checked)})`, missing ? 'err' : 'ok');
}

async function togglePublish(id) {
  const m = state.content.materials.find(x => String(x.id) === String(id));
  if (!m) return;
  m.published = !m.published;
  m.updatedAt = new Date().toISOString();
  render();
  const ok = await saveContent(`${m.published ? 'نشر' : 'إلغاء نشر'}: ${m.title}`);
  if (ok) toast(m.published ? 'تم النشر' : 'تم إلغاء النشر', 'ok');
}

async function removeMaterial(id) {
  const m = state.content.materials.find(x => String(x.id) === String(id));
  if (!m) return;
  // الملف ممكن يكون مشترك مع مادة تانية — ما ينمسحش غير لو مفيش حد تاني بيستخدمه.
  const sharedWith = m.path ? state.content.materials.filter(x => String(x.id) !== String(id) && x.path && x.path === m.path) : [];
  const sharedNote = sharedWith.length ? ` الملف مستخدم في «${sharedWith[0].title}» فمش هيتحذف.` : '';
  if (!confirm(`حذف «${m.title}»؟ سيُحذف من القائمة${sharedWith.length ? '' : ' ومن المستودع'}.${sharedNote}`)) return;
  setSync('جارٍ الحذف…', 'busy');
  try {
    if (m.path && !sharedWith.length) {
      try { await deleteRepoFile(m.path); } catch (e) { console.warn('file delete', e.message); }
    }
    if (m.assetId) {
      try { await api(`/repos/${CFG.owner}/${CFG.repo}/releases/assets/${m.assetId}`, { method: 'DELETE' }); }
      catch (e) { if (e.status !== 404) console.warn('asset delete', e.message); }
    }
    state.content.materials = state.content.materials.filter(x => String(x.id) !== String(id));
    const ok = await saveContent(`حذف: ${m.title}`);
    // ما نعلنش نجاح قبل ما نتأكد إن القيد اختفى فعلًا من القائمة (كان بيطلع توست كاذب).
    const stillThere = state.content.materials.some(x => String(x.id) === String(id));
    render();
    if (ok && !stillThere) { toast('تم الحذف', 'ok'); }
    else { toast('تعذّر الحذف — المادة لسه موجودة. اعمل تحديث قوي للصفحة (Ctrl+Shift+R) وحاول تاني.', 'err'); }
  } finally {
    setSync('جاهز');
  }
}

async function deleteRepoFile(path) {
  const cur = await api(`/repos/${CFG.owner}/${CFG.repo}/contents/${encodeURI(path)}?ref=${CFG.branch}`);
  await api(`/repos/${CFG.owner}/${CFG.repo}/contents/${encodeURI(path)}`, {
    method: 'DELETE',
    body: { message: `حذف ملف: ${path.split('/').pop()}`, sha: cur.sha, branch: CFG.branch },
  });
}

/* ---------------- نافذة الإضافة/التعديل ---------------- */

async function openDialog(id = null) {
  // المحتوى ممكن يكون لسه بيتحمّل (أو فشل تحميله): من غير الحاجز ده renderSections()
  // بيرمي TypeError والنافذة ما بتفتحش خالص — الزر بيبان ميت.
  if (!state.content) {
    toast('جارٍ تحميل المحتوى… لحظة', 'busy');
    try { await loadContent(); } catch { /* الرسالة ظهرت من loadContent */ }
    if (!state.content) { toast('تعذّر تحميل المحتوى. أعد فتح اللوحة.', 'err'); return; }
  }
  const dlg = $('#dialog');
  state.editing = id;
  state.file = null;
  state.chosenAsset = null;
  $('#dialog-error').classList.add('hidden');
  $('#progress-wrap').classList.add('hidden');
  $('#file-state').classList.add('hidden');
  $('#f-file').value = '';
  $('#f-url').value = '';
  $('#dialog-title').textContent = id ? 'تعديل مادة' : 'إضافة مادة';
  renderSections();

  if (id) {
    const m = state.content.materials.find(x => String(x.id) === String(id));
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
  loadAssets($('#f-section').value);
  setTimeout(() => $('#f-title').focus(), 30);
}

function closeDialog() {
  if (state.busy) return;
  $('#dialog').classList.add('hidden');
  state.editing = null;
  state.file = null;
}

async function loadAssets(sectionId) {
  const sel = $('#f-asset');
  const link = $('#release-link');
  if (!sel || !sectionId) return;
  link.href = `${CFG.repoUrl}/releases/tag/content-${sectionId}`;
  sel.innerHTML = '<option value="">— ملفات مرفوعة في القسم —</option>';
  sel._assets = [];
  try {
    const { assets } = await listSectionAssets(sectionId);
    sel._assets = assets;
    if (!assets.length) {
      sel.innerHTML = '<option value="">لا توجد ملفات مرفوعة في هذا القسم بعد</option>';
      return;
    }
    sel.innerHTML = '<option value="">— اختر ملفًا مرفوعًا —</option>' +
      assets.slice(0, 300).map(a => `<option value="${a.id}">${esc(a.name)} — ${bytes(a.size)} — ${esc(a.releaseTag)}</option>`).join('');
  } catch (e) {
    sel.innerHTML = '<option value="">تعذّر تحميل قائمة الملفات</option>';
  }
}

function bindDialog() {
  $('#add-btn').addEventListener('click', () => void openDialog());
  const checkBtn = $('#check-links');
  if (checkBtn) checkBtn.addEventListener('click', () => void checkLinks());
  $('#empty').addEventListener('click', e => { if (e.target.dataset.action === 'add') void openDialog(); });
  $('#cancel-btn').addEventListener('click', closeDialog);
  $('#dialog').addEventListener('click', e => { if (e.target.id === 'dialog') closeDialog(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#dialog').classList.contains('hidden')) closeDialog(); });

  $('#f-asset').addEventListener('change', e => {
    const id = e.target.value;
    const list = $('#f-asset')._assets || [];
    state.chosenAsset = list.find(a => String(a.id) === id) || null;
    if (state.chosenAsset) {
      state.file = null;
      $('#f-file').value = '';
      const fs = $('#file-state');
      fs.textContent = `من الإصدارات: ${state.chosenAsset.name} (${bytes(state.chosenAsset.size)})`;
      fs.classList.remove('hidden');
      if (!$('#f-title').value.trim()) $('#f-title').value = state.chosenAsset.name.replace(/\.[^.]+$/, '');
    }
  });
  // اختيار الملف: الحقل نفسه مخفي (display:none) والضغط على المربّع أو الزر بيفتح المنتقي
  // صراحة — أضمن على أندرويد كروم من input شفاف فوق المربّع.
  const pickFile = () => { const inp = $('#f-file'); if (inp) inp.click(); };
  const dropZone = $('#dropzone');
  if (dropZone) {
    dropZone.addEventListener('click', () => pickFile());
    dropZone.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickFile(); } });
  }
  $('#f-section').addEventListener('change', e => loadAssets(e.target.value));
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
  if (!state.file && !state.chosenAsset && !url && !state.editing) return showDialogError('اختر ملفًا أو رابطًا أو ملفًا مرفوعًا.');

  btn.disabled = true;
  const oldLabel = btn.textContent;
  btn.textContent = 'جارٍ الحفظ…';
  try {
    const editingId = state.editing;
    // editingId جاي من data-id كنص، وm.id رقم من nextId() — المقارنة لازم تكون كنصوص،
    // وإلا التعديل بيدخل مسار «إضافة» ويعمل نسخة جديدة (أمر عبد الله ٢٤ ديسمبر ٢٠٢٦).
    const existing = editingId ? state.content.materials.find(m => String(m.id) === String(editingId)) : null;
    // المعرّف بيتحدد قبل الرفع: المسار مشتق منه، فإعادة الرفع بتكتب على نفس الملف.
    const targetId = existing ? existing.id : nextId();
    let fileInfo = null;

    if (state.file) {
      const f = state.file;
      if (f.size > CFG.directLimit) {
        throw new Error('الملف أكبر من ٢٠ ميجابايت. ارفعه من صفحة إصدارات القسم (الرابط في النافذة) ثم اختره من قائمة «ملفات مرفوعة في القسم».');
      }
      btn.textContent = 'جارٍ الرفع…';
      $('#progress-wrap').classList.remove('hidden');
      fileInfo = await uploadDirect(f, section, targetId, (p, label) => {
        $('#progress-bar').style.width = `${Math.round(p * 100)}%`;
        $('#progress-text').textContent = label;
      });
    } else if (state.chosenAsset) {
      const a = state.chosenAsset;
      fileInfo = {
        url: a.browser_download_url,
        fileName: a.name,
        size: a.size,
        assetId: a.id,
        sha256: null,
        kind: kindFromName(a.name),
      };
    }

    const now = new Date().toISOString();
    if (existing) {
      existing.title = title;
      existing.section = section;
      existing.kind = kindSel === 'auto' ? (fileInfo ? fileInfo.kind : (existing.kind || 'other')) : kindSel;
      existing.mediaType = MEDIA_TYPE[existing.kind] || existing.mediaType;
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
        id: targetId,
        section,
        title,
        kind: kindSel === 'auto' ? (fileInfo ? fileInfo.kind : kindFromName(url)) : kindSel,
        mediaType: MEDIA_TYPE[kindSel === 'auto' ? (fileInfo ? fileInfo.kind : kindFromName(url)) : kindSel],
        url: fileInfo ? fileInfo.url : url,
        path: fileInfo ? (fileInfo.path || null) : null,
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

function nextId() {
  const ids = state.content.materials.map(m => Number(m.id)).filter(n => Number.isFinite(n));
  return (ids.length ? Math.max(...ids) : 0) + 1;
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
        body: 'ملفات القسم — تُرفع من صفحة الإصدارات أو من لوحة الإدارة.',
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

const RELEASE_ALIASES = {
  'full-quran': ['full-quran', 'audio-releases', 'v1'],
  'selected-recitations': ['selected-recitations', 'v1'],
  'adhan-makkah': ['adhan-makkah', 'adhan-v1', 'adhan-v2'],
  'adhan-madinah': ['adhan-madinah', 'adhan-v1', 'adhan-v2'],
  'ruqyah': ['ruqyah'],
  'videos': ['videos'],
  'lessons': ['lessons'],
  'scientific-books': ['scientific-books'],
  'scientific-texts': ['scientific-texts'],
};

function releaseMatches(sectionId, tag) {
  if (tag === `content-${sectionId}`) return true;
  const aliases = RELEASE_ALIASES[sectionId] || [sectionId];
  return aliases.some(a => tag === a || tag.startsWith(`${a}-`));
}

async function listSectionAssets(sectionId) {
  const release = await ensureRelease(sectionId);
  const releases = await api(`/repos/${CFG.owner}/${CFG.repo}/releases?per_page=100`);
  const relevant = releases.filter(r => releaseMatches(sectionId, r.tag_name));
  if (!relevant.find(r => r.id === release.id)) relevant.unshift(release);
  const assets = [];
  for (const r of relevant) {
    for (const a of (r.assets || [])) {
      assets.push({ ...a, releaseTag: r.tag_name });
    }
  }
  assets.sort((a, b) => b.created_at.localeCompare(a.created_at));
  return { release, assets };
}

function fileToBase64(file, onProgress) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onprogress = e => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
    reader.onload = () => {
      const s = String(reader.result);
      resolve(s.slice(s.indexOf(',') + 1));
    };
    reader.onerror = () => reject(new Error('تعذّر قراءة الملف.'));
    reader.readAsDataURL(file);
  });
}

function putFileXHR(path, b64, onProgress, sha) {
  return new Promise((resolve, reject) => {
    const url = `https://api.github.com/repos/${CFG.owner}/${CFG.repo}/contents/` +
      path.split('/').map(encodeURIComponent).join('/');
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader('Authorization', `Bearer ${state.token}`);
    xhr.setRequestHeader('Accept', 'application/vnd.github+json');
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.upload.onprogress = e => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    xhr.onload = () => {
      let data = null;
      try { data = JSON.parse(xhr.responseText); } catch { data = {}; }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(new ApiError(data.message || `HTTP ${xhr.status}`, xhr.status, data));
    };
    xhr.onerror = () => reject(new Error('انقطع الاتصال أثناء الرفع.'));
    xhr.ontimeout = () => reject(new Error('انتهت مهلة الرفع.'));
    xhr.send(JSON.stringify({ message: `رفع ملف: ${path.split('/').pop()}`, content: b64, branch: CFG.branch, ...(sha ? { sha } : {}) }));
  });
}

async function sha256(file) {
  if (file.size > CFG.hashLimit) return null;
  try {
    const buf = await file.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
  } catch { return null; }
}

/** مسار الملف الثابت: هوية المادة هي اللي بتحدد الاسم، مش اسم الملف من الجهاز. */
function stableMediaPath(sectionId, materialId, originalName) {
  const base = String(originalName || '').split(/[?#]/)[0].split(/[\\/]/).pop() || '';
  const dot = base.lastIndexOf('.');
  const raw = dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
  const ext = /^[a-z0-9]{1,8}$/.test(raw) ? raw : 'bin';
  return `media/${sectionId}/${materialId}.${ext}`;
}

async function existingFileSha(path) {
  try {
    const res = await api(`/repos/${CFG.owner}/${CFG.repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${CFG.branch}`);
    return res && res.sha ? res.sha : null;
  } catch { return null; }
}

async function uploadDirect(file, sectionId, materialId, onProgress) {
  onProgress(0.05, 'تجهيز الملف…');
  const b64 = await fileToBase64(file, p => onProgress(0.05 + p * 0.25, 'قراءة الملف…'));
  const path = stableMediaPath(sectionId, materialId, file.name);
  const name = path.split('/').pop();
  const sha = await existingFileSha(path);
  await putFileXHR(path, b64, p => onProgress(0.3 + p * 0.68, `جارٍ الرفع… ${Math.round(p * 100)}%`), sha);
  onProgress(1, 'تم الرفع');
  return {
    url: `${CFG.pagesBase}${path.split('/').map(encodeURIComponent).join('/')}`,
    fileName: name,
    path,
    size: file.size,
    sha256: await sha256(file),
    kind: kindFromName(file.name),
  };
}

/* ---------------- ربط الواجهة ---------------- */

function bindChrome() {
  $('#login-btn').addEventListener('click', doLogin);
  $('#token-input').addEventListener('keydown', e => { if (e.key === 'Enter') doLogin(); });
  $('#pass-save').addEventListener('click', savePasscode);
  $('#pass2').addEventListener('keydown', e => { if (e.key === 'Enter') savePasscode(); });
  $('#unlock-btn').addEventListener('click', doUnlock);
  $('#unlock-input').addEventListener('keydown', e => { if (e.key === 'Enter') doUnlock(); });
  $('#forgot-link').addEventListener('click', e => { e.preventDefault(); showStep('step-recover'); });
  $('#recover-btn').addEventListener('click', doRecover);
  $('#recover-cancel').addEventListener('click', e => { e.preventDefault(); showStep('step-unlock'); });
  $('#lock-btn').addEventListener('click', lockNow);
  $('#logout-btn').addEventListener('click', logout);
  $('#reload-btn').addEventListener('click', async () => { setSync('جارٍ التحميل…', 'busy'); await loadContent(); });
  $('#search').addEventListener('input', e => { state.query = e.target.value; renderList(); });
  $('#filter').addEventListener('change', e => { state.filter = e.target.value; renderList(); });
  $('#repo-link').href = `https://github.com/${CFG.owner}/${CFG.repo}`;
}

(async function init() {
  const versionEl = document.getElementById('app-version');
  if (versionEl) versionEl.textContent = APP_VERSION;
  bindChrome();
  bindDialog();
  await boot();
})();
