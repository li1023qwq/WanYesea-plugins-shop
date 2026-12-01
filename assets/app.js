/**
 * WanYesea 插件商店 — 前台交互
 */

import * as gh from './github.js';
import * as cat from './catalog.js';

/* ---------------- 状态 ---------------- */

const state = {
  plugins: [],
  query: '',
  tag: '',
  sort: 'updated',
  featuredOnly: false,
  config: {},
  pending: null,       // 待提交的目录条目
  pendingTarget: '',   // PR 目标仓库
};

/* ---------------- DOM ---------------- */

const $ = (id) => document.getElementById(id);

const dom = {
  search: $('search'),
  searchForm: $('search-form'),
  sort: $('sort'),
  featuredOnly: $('featured-only'),
  tagChips: $('tag-chips'),
  grid: $('grid'),
  empty: $('empty'),
  emptyIcon: $('empty-icon'),
  emptyText: $('empty-text'),
  skeleton: $('skeleton'),
  statPlugins: $('stat-plugins'),
  statDownloads: $('stat-downloads'),
  statUpdated: $('stat-updated'),
  detailDialog: $('detail-dialog'),
  detailBody: $('detail-body'),
  detailTitle: $('detail-title'),
  addDialog: $('add-dialog'),
  addForm: $('add-form'),
  repoInput: $('repo-input'),
  fetchBtn: $('fetch-btn'),
  resetBtn: $('reset-btn'),
  addNotice: $('add-notice'),
  entryPreview: $('entry-preview'),
  entryActions: $('entry-actions'),
  copyEntryBtn: $('copy-entry'),
  downloadEntryBtn: $('download-entry'),
  createPrBtn: $('create-pr'),
  steps: $('steps'),
  tokenDialog: $('token-dialog'),
  tokenInput: $('token-input'),
  tokenDot: $('token-dot'),
  saveTokenBtn: $('save-token'),
  clearTokenBtn: $('clear-token'),
  rateNotice: $('rate-notice'),
  themeBtn: $('theme-btn'),
  tokenBtn: $('token-btn'),
  toasts: $('toasts'),
  repoLink: $('repo-link'),
};

/* ---------------- 工具 ---------------- */

function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 只允许 http(s) 链接，防止 javascript: 之类 */
function safeUrl(url) {
  const raw = String(url || '').trim();
  if (!/^https?:\/\//i.test(raw)) return '';
  return raw;
}

function fmtNum(value) {
  const n = Number(value) || 0;
  if (n >= 100000000) return `${(n / 100000000).toFixed(1).replace(/\.0$/, '')}亿`;
  if (n >= 10000) return `${(n / 10000).toFixed(1).replace(/\.0$/, '')}万`;
  return n.toLocaleString('zh-CN');
}

function fmtBytes(value) {
  const n = Number(value) || 0;
  if (!n) return '—';
  if (n >= 1048576) return `${(n / 1048576).toFixed(1)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${n} B`;
}

function fmtDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function relativeDays(value) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (days < 0) return null;
  if (days === 0) return '今天';
  if (days === 1) return '昨天';
  if (days < 30) return `${days} 天前`;
  if (days < 365) return `${Math.floor(days / 30)} 个月前`;
  return `${Math.floor(days / 365)} 年前`;
}

function toast(title, text = '', kind = 'ok', ms = 4200) {
  const el = document.createElement('div');
  el.className = `toast is-${kind}`;
  el.innerHTML = `<span class="toast-bar"></span><span class="toast-body"><span class="toast-title">${esc(title)}</span>${text ? `<span class="toast-text">${esc(text)}</span>` : ''}</span>`;
  dom.toasts.appendChild(el);
  window.setTimeout(() => {
    el.classList.add('is-out');
    window.setTimeout(() => el.remove(), 220);
  }, ms);
}

function showNotice(html, kind = 'error') {
  dom.addNotice.className = `notice is-${kind}`;
  dom.addNotice.innerHTML = html;
  dom.addNotice.hidden = false;
}

function setStep(step) {
  dom.steps.querySelectorAll('li').forEach((li) => {
    const n = Number(li.dataset.step);
    li.classList.toggle('is-active', n === step);
    li.classList.toggle('is-done', n < step);
  });
}

/* ---------------- 目录渲染 ---------------- */

function iconMarkup(plugin) {
  const icon = safeUrl(plugin.icon);
  if (icon) return `<span class="card-icon"><img src="${esc(icon)}" alt="" loading="lazy" referrerpolicy="no-referrer"></span>`;
  const initial = String(plugin.name || plugin.slug || '?').trim().charAt(0).toUpperCase();
  return `<span class="card-icon">${esc(initial)}</span>`;
}

function cardMarkup(plugin) {
  const latest = plugin.latest || {};
  const pkg = latest.package;
  const repoUrl = safeUrl(plugin.source && plugin.source.url);
  const updated = fmtDate(latest.publishedAt || plugin.addedAt);
  const fresh = relativeDays(latest.publishedAt || plugin.addedAt);

  const tags = (plugin.tags || []).slice(0, 3)
    .map((t) => `<span class="tag">${esc(t)}</span>`).join('');

  const featured = plugin.featured
    ? '<span class="badge-featured">精选</span>'
    : (fresh && fresh === '今天' ? '<span class="badge-new">今日更新</span>' : '');

  return `
    <article class="card" data-slug="${esc(plugin.slug)}">
      ${featured}
      <div class="card-top">
        ${iconMarkup(plugin)}
        <div class="card-head">
          <h3 class="card-name" title="${esc(plugin.name)}">${esc(plugin.name)}</h3>
          <p class="card-meta">
            <span>${esc(plugin.author || '')}</span>
            <span class="dot-sep">·</span>
            <span>v${esc(latest.version || '—')}</span>
          </p>
        </div>
      </div>
    <p class="card-desc${plugin.description ? '' : ' is-empty'}">${esc(plugin.description || '暂无描述')}</p>
      ${tags ? `<div class="card-tags">${tags}</div>` : ''}
      <div class="card-foot">
        <div class="card-stats">
          <span title="下载量">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>
            ${esc(fmtNum(plugin.downloadCount || 0))}
          </span>
          <span title="Star 数">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1L3.2 9.5l6.1-.9Z"/></svg>
            ${esc(fmtNum(plugin.stars || 0))}
          </span>
          <span title="更新于">${esc(updated)}</span>
        </div>
        <div class="card-actions">
          ${pkg && safeUrl(pkg.downloadUrl)
            ? `<a class="btn btn-sm btn-primary" href="${esc(safeUrl(pkg.downloadUrl))}" download target="_blank" rel="noopener">下载</a>`
            : '<span class="btn btn-sm" aria-disabled="true" title="没有可下载的安装包">无安装包</span>'}
          <button type="button" class="btn btn-sm btn-ghost" data-detail="${esc(plugin.slug)}">详情</button>
        </div>
      </div>
    </article>`;
}

function render() {
  const filtered = cat.filterPlugins(state.plugins, {
    query: state.query,
    tag: state.tag,
    featuredOnly: state.featuredOnly,
  });
  const sorted = cat.sortPlugins(filtered, state.sort);

  dom.grid.innerHTML = sorted.map(cardMarkup).join('');
  dom.empty.hidden = sorted.length > 0;
  dom.grid.hidden = sorted.length === 0;
}

function renderTags() {
  const tags = cat.collectTags(state.plugins);
  const all = `<button type="button" class="chip${state.tag ? '' : ' is-active'}" data-tag="">全部 <span class="chip-count">${state.plugins.length}</span></button>`;
  dom.tagChips.innerHTML = all + tags.map((t) =>
    `<button type="button" class="chip${state.tag === t.name ? ' is-active' : ''}" data-tag="${esc(t.name)}">${esc(t.name)}</button>`).join('');
}

function renderStats() {
  const downloads = state.plugins.reduce((sum, p) => sum + (Number(p.downloadCount) || 0), 0);
  const dates = state.plugins
    .map((p) => (p.latest && p.latest.publishedAt) || p.addedAt)
    .filter(Boolean)
    .sort()
    .reverse();

  dom.statPlugins.textContent = String(state.plugins.length);
  dom.statDownloads.textContent = fmtNum(downloads);
  dom.statUpdated.textContent = dates.length ? fmtDate(dates[0]) : '—';
}

/* ---------------- 详情弹窗 ---------------- */

function releaseMarkup(version, index) {
  const notes = version.notes ? `<div class="release-note">${esc(version.notes.slice(0, 4000))}</div>` : '';
  const assets = (version.assets || []).map((a) => `
    <div class="asset">
      <span class="asset-name" title="${esc(a.name)}">${esc(a.name)}</span>
      <span class="asset-size">${esc(fmtBytes(a.size))}</span>
      <span class="asset-size">${esc(fmtNum(a.downloadCount || 0))} 次下载</span>
      <a class="asset-dl" href="${esc(safeUrl(a.downloadUrl))}" target="_blank" rel="noopener" download>下载</a>
    </div>`).join('');

  return `
    <div class="release${index === 0 ? ' is-latest' : ''}">
      <div class="release-info">
        <div class="release-ver">v${esc(version.version)}${version.prerelease ? ' <span class="tag">预发布</span>' : ''}</div>
        <div class="release-date">${esc(fmtDate(version.publishedAt))}</div>
      </div>
      ${version.package ? '<span class="badge-new">含安装包</span>' : ''}
      ${version.url ? `<a class="asset-dl" href="${esc(safeUrl(version.url))}" target="_blank" rel="noopener">Release</a>` : ''}
    </div>
    ${assets ? `<div class="assets">${assets}</div>` : ''}
    ${notes}`;
}

function openDetail(slug) {
  const plugin = state.plugins.find((p) => p.slug === slug);
  if (!plugin) return;

  const latest = plugin.latest || {};
  const pkg = latest.package;
  const repoUrl = safeUrl(plugin.source && plugin.source.url);
  const icon = safeUrl(plugin.icon);

  dom.detailTitle.textContent = plugin.name;
  dom.detailBody.innerHTML = `
    <div class="detail-hero">
      <span class="detail-icon">${icon
        ? `<img src="${esc(icon)}" alt="" referrerpolicy="no-referrer">`
        : esc(String(plugin.name || '?').charAt(0).toUpperCase())}</span>
      <div>
        <h3 class="detail-title">${esc(plugin.name)}</h3>
        <p class="detail-sub">${esc(plugin.author || '')} · v${esc(latest.version || '—')} · ${esc(fmtDate(latest.publishedAt))}</p>
      </div>
    </div>

    <p class="detail-desc${plugin.description ? '' : ' is-empty'}">${esc(plugin.description || '暂无描述')}</p>

    <dl class="kv">
      <div><dt>下载量</dt><dd>${esc(fmtNum(plugin.downloadCount || 0))}</dd></div>
      <div><dt>Star</dt><dd>${esc(fmtNum(plugin.stars || 0))}</dd></div>
      <div><dt>许可证</dt><dd>${esc(plugin.license || '—')}</dd></div>
      <div><dt>版本数</dt><dd>${esc((plugin.versions || []).length)}</dd></div>
      ${plugin.requires ? `<div><dt>需要 WordPress</dt><dd>${esc(plugin.requires)}+</dd></div>` : ''}
      ${plugin.tested ? `<div><dt>测试至</dt><dd>${esc(plugin.tested)}</dd></div>` : ''}
    </dl>

    ${(plugin.tags || []).length ? `<div class="card-tags">${plugin.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}

    <h4 class="sub-head">版本历史</h4>
    ${(plugin.versions || []).length
      ? plugin.versions.map((v, i) => releaseMarkup(v, i)).join('')
      : '<p class="muted">暂无 Release</p>'}

    <div class="detail-actions">
      ${pkg && safeUrl(pkg.downloadUrl)
        ? `<a class="btn btn-primary" href="${esc(safeUrl(pkg.downloadUrl))}" target="_blank" rel="noopener" download>下载 v${esc(latest.version)}</a>`
        : ''}
      ${pkg && safeUrl(pkg.downloadUrl)
        ? `<button type="button" class="btn btn-ghost" data-copy="${esc(safeUrl(pkg.downloadUrl))}">复制下载链接</button>`
        : ''}
      <button type="button" class="btn btn-ghost" data-check-update="${esc(plugin.slug)}">检查更新</button>
      ${repoUrl ? `<a class="btn btn-ghost" href="${esc(repoUrl)}" target="_blank" rel="noopener">仓库主页</a>` : ''}
    </div>
    <div id="update-result"></div>`;

  dom.detailDialog.showModal();
}

async function checkUpdate(slug) {
  const plugin = state.plugins.find((p) => p.slug === slug);
  const box = $('update-result');
  if (!plugin || !box) return;
  if (!plugin.source || plugin.source.type !== 'github') return;

  box.innerHTML = '<p class="muted">检查中…</p>';
  try {
    const [owner, repo] = plugin.source.repo.split('/');
    const releases = await gh.fetchReleases(owner, repo, 5);
    const fresh = releases.find((r) => !r.prerelease) || releases[0];
    if (!fresh) {
      box.innerHTML = '<p class="muted">暂无 Release</p>';
      return;
    }
    const remoteVersion = cat.normalizeVersion(fresh.tag_name || fresh.name);
    const localVersion = (plugin.latest && plugin.latest.version) || '';
    const cmp = cat.compareVersions(remoteVersion, localVersion);

    if (cmp > 0) {
      box.innerHTML = `
        <div class="update-box">
          <span class="ver-chip">v${esc(localVersion)}</span>
          <span class="update-arrow" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m9.5 6.5 5 5.5-5 5.5"/></svg>
          </span>
          <span class="ver-chip is-new">v${esc(remoteVersion)}</span>
          <div class="update-actions">
            <a class="btn btn-sm btn-ghost" href="${esc(safeUrl(fresh.html_url))}" target="_blank" rel="noopener">Release</a>
            <button type="button" class="btn btn-sm btn-primary" data-open-add data-repo="${esc(plugin.source.repo)}">更新目录</button>
          </div>
        </div>`;
    } else {
      box.innerHTML = `
        <div class="update-box is-latest">
          <span class="update-check" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7"/></svg>
          </span>
          <span class="update-tag">已是最新</span>
          <span class="ver-chip is-new">v${esc(localVersion || remoteVersion)}</span>
        </div>`;
    }
  } catch (err) {
    const msg = err instanceof gh.GitHubError ? err.message : '检查失败';
    box.innerHTML = `<div class="notice is-error" style="margin-top:14px">${esc(msg)}${err.hint ? ' — ' + esc(err.hint) : ''}</div>`;
  }
}

/* ---------------- 添加插件 ---------------- */

function openAdd(prefill = '') {
  resetAddForm();
  if (prefill) dom.repoInput.value = prefill;
  dom.addDialog.showModal();
  window.setTimeout(() => dom.repoInput.focus(), 60);
}

function resetAddForm() {
  dom.addForm.reset();
  dom.addNotice.hidden = true;
  dom.entryPreview.hidden = true;
  dom.entryActions.hidden = true;
  state.pending = null;
  setStep(1);
}

function renderEntryPreview(entry) {
  const versions = entry.versions || [];
  const versionOptions = versions.map((v) => {
    const selected = entry.latest && entry.latest.version === v.version ? ' selected' : '';
    const label = `${v.version}${v.prerelease ? '（预发布）' : ''}${v.package ? '' : ' · 无安装包'}`;
    return `<option value="${esc(v.version)}"${selected}>${esc(label)}</option>`;
  }).join('');

  const pkg = entry.latest && entry.latest.package;

  dom.entryPreview.innerHTML = `
    <h3>生成的目录条目</h3>
    <div class="entry-grid">
      <label>名称
        <input type="text" id="e-name" value="${esc(entry.name)}">
      </label>
      <label>Slug
        <input type="text" id="e-slug" value="${esc(entry.slug)}">
      </label>
      <label>作者
        <input type="text" id="e-author" value="${esc(entry.author)}">
      </label>
      <label>标签（逗号分隔）
        <input type="text" id="e-tags" value="${esc((entry.tags || []).join(', '))}">
      </label>
      <label>需要 WordPress
        <input type="text" id="e-requires" value="${esc(entry.requires || '')}" placeholder="6.0">
      </label>
      <label>测试至
        <input type="text" id="e-tested" value="${esc(entry.tested || '')}" placeholder="6.8">
      </label>
      <label class="full">描述
        <textarea id="e-desc" rows="2">${esc(entry.description || '')}</textarea>
      </label>
      <label class="full">主版本
        <select id="e-version">${versionOptions || '<option value="">（无 Release）</option>'}</select>
      </label>
      <label class="check-row">
        <input type="checkbox" id="e-featured"${entry.featured ? ' checked' : ''}> 标记为精选
      </label>
    </div>
    <div class="notice ${pkg ? 'is-ok' : 'is-warn'}" style="margin-top:12px">
      ${pkg
        ? `识别到安装包 <strong>${esc(pkg.name)}</strong>（${esc(fmtBytes(pkg.size))}），下载 ${esc(fmtNum(pkg.downloadCount || 0))} 次。`
        : '未找到 .zip 安装包 · 下载按钮不可用'}
    </div>
    <pre class="code-block" id="e-json"></pre>`;

  const bind = (id, apply) => {
    const el = $(id);
    if (el) el.addEventListener('input', () => { apply(el.value, el); refreshEntryJson(); });
    if (el && el.type === 'checkbox') el.addEventListener('change', () => { apply(el.checked, el); refreshEntryJson(); });
  };

  bind('e-name', (v) => { entry.name = v.trim() || entry.name; });
  bind('e-slug', (v) => { entry.slug = v.trim(); });
  bind('e-author', (v) => { entry.author = v.trim(); });
  bind('e-tags', (v) => { entry.tags = v.split(/[,，]/).map((t) => t.trim()).filter(Boolean); });
  bind('e-requires', (v) => { entry.requires = v.trim(); });
  bind('e-tested', (v) => { entry.tested = v.trim(); });
  bind('e-desc', (v) => { entry.description = v; });
  bind('e-featured', (v) => { entry.featured = Boolean(v); });
  bind('e-version', (v) => {
    const found = versions.find((x) => x.version === v);
    if (found) {
      entry.latest = found;
      entry.downloadCount = found.package ? found.package.downloadCount : 0;
    }
  });

  dom.entryPreview.hidden = false;
  dom.entryActions.hidden = false;
  refreshEntryJson();
}

function refreshEntryJson() {
  const box = $('e-json');
  if (!box || !state.pending) return;
  box.textContent = JSON.stringify(state.pending, null, 2);
}

async function handleFetch(event) {
  event.preventDefault();
  const raw = dom.repoInput.value.trim();
  dom.repoInput.classList.remove('is-invalid');

  setStep(2);
  dom.addNotice.hidden = true;
  dom.entryPreview.hidden = true;
  dom.entryActions.hidden = true;
  dom.fetchBtn.disabled = true;
  dom.fetchBtn.textContent = '抓取中…';

  try {
    const { owner, repo } = gh.parseRepoUrl(raw);

    const [repoInfo, releases] = await Promise.all([
      gh.fetchRepo(owner, repo),
      gh.fetchReleases(owner, repo),
    ]);

    const entry = cat.buildEntry(repoInfo, releases);
    state.pending = entry;
    state.pendingTarget = state.config.catalogRepo || '';

    renderEntryPreview(entry);
    setStep(3);

    const pkg = entry.latest && entry.latest.package;
    if (!releases.length) {
      showNotice('没有公开的 Release · 暂时没有可安装的版本', 'warn');
    } else if (!pkg) {
      showNotice('没有识别到 .zip 安装包（<code>.zip.sha512</code> 等校验文件会被忽略）', 'warn');
    }
  } catch (err) {
    const isGh = err instanceof gh.GitHubError;
    const message = isGh ? err.message : '抓取失败，请稍后重试。';
    const hint = isGh && err.hint ? ` — ${err.hint}` : '';
    const kind = isGh && err.kind === 'rate-limit' ? 'warn' : 'error';
    showNotice(`${esc(message)}${esc(hint)}`, kind);
    setStep(1);
    if (isGh && err.kind === 'not-found') dom.repoInput.classList.add('is-invalid');
  } finally {
    dom.fetchBtn.disabled = false;
    dom.fetchBtn.textContent = '抓取 Releases';
  }
}

function entryJson() {
  return JSON.stringify(state.pending, null, 2);
}

async function copyEntry() {
  if (!state.pending) return;
  const text = entryJson();
  try {
    await navigator.clipboard.writeText(text);
    toast('已复制条目 JSON', '可以直接粘贴到 data/plugins.json');
  } catch {
    // 剪贴板不可用时降级为选中
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try {
      document.execCommand('copy');
      toast('已复制条目 JSON');
    } catch {
      toast('复制失败', '请手动选中下方代码块复制', 'error');
    }
    area.remove();
  }
}

function downloadEntry() {
  if (!state.pending) return;
  const blob = new Blob([entryJson()], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${state.pending.slug || 'plugin'}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  toast('条目已下载');
}

/**
 * 创建 Pull Request
 * 流程：读基线分支 → 读目录文件 → 建分支 → 提交文件 → 开 PR
 */
async function createPullRequest() {
  if (!state.pending) return;

  if (!gh.hasToken()) {
    toast('需要 GitHub Token', '打开右上角的 Token 设置后再试', 'warn');
    dom.tokenDialog.showModal();
    return;
  }

  const target = (state.pendingTarget || '').trim() || state.config.catalogRepo;
  if (!/^[\w.-]+\/[\w.-]+$/.test(target)) {
    toast('没有配置目录仓库', '请在 data/config.json 里填写 catalogRepo', 'error');
    return;
  }

  const branch = state.config.branch || 'main';
  const file = state.config.file || 'data/plugins.json';

  dom.createPrBtn.disabled = true;
  dom.createPrBtn.textContent = '提交中…';

  try {
    const [owner, repo] = target.split('/');

    const ref = await gh.gh(`/repos/${owner}/${repo}/git/ref/heads/${branch}`);
    const baseSha = ref.object.sha;

    const fileRes = await gh.gh(`/repos/${owner}/${repo}/contents/${file}?ref=${branch}`);
    const raw = gh.decodeBase64(fileRes.content);
    const catalog = JSON.parse(raw);
    const list = Array.isArray(catalog) ? catalog : (catalog.plugins || []);

    const dup = list.find((p) => p.id === state.pending.id || p.slug === state.pending.slug);
    if (dup) {
      throw new Error(`目录里已经有「${dup.name}」了（slug: ${dup.slug}），无需重复提交。`);
    }

    const next = Array.isArray(catalog) ? { plugins: list } : catalog;
    next.plugins = list.concat([state.pending]);
    next.updatedAt = new Date().toISOString();

    const newBranch = `add-plugin/${state.pending.slug}-${Date.now().toString(36)}`;
    await gh.gh(`/repos/${owner}/${repo}/git/refs`, {
      method: 'POST',
      body: { ref: `refs/heads/${newBranch}`, sha: baseSha },
    });

    await gh.gh(`/repos/${owner}/${repo}/contents/${file}`, {
      method: 'PUT',
      body: {
        message: `添加插件：${state.pending.name} v${(state.pending.latest && state.pending.latest.version) || ''}`,
        content: gh.encodeBase64(`${JSON.stringify(next, null, 2)}\n`),
        branch: newBranch,
        sha: fileRes.sha,
      },
    });

    const pr = await gh.gh(`/repos/${owner}/${repo}/pulls`, {
      method: 'POST',
      body: {
        title: `添加插件：${state.pending.name}`,
        head: newBranch,
        base: branch,
        body: [
          `由 WanYesea 插件商店自动生成。`,
          '',
          `- 仓库：${state.pending.source.url}`,
          `- 版本：v${(state.pending.latest && state.pending.latest.version) || '—'}`,
          `- 安装包：${(state.pending.latest && state.pending.latest.package && state.pending.latest.package.name) || '无'}`,
          '',
          '请确认名称、标签与描述是否合适。',
        ].join('\n'),
      },
    });

    toast('Pull Request 已创建', `#${pr.number}`, 'ok', 6000);
    window.open(pr.html_url, '_blank', 'noopener');
  } catch (err) {
    const message = err instanceof gh.GitHubError
      ? `${err.message}${err.hint ? ' — ' + err.hint : ''}`
      : err.message || '提交失败';
    showNotice(esc(message), 'error');
  } finally {
    dom.createPrBtn.disabled = false;
    dom.createPrBtn.textContent = '创建 Pull Request';
  }
}

/* ---------------- Token ---------------- */

async function refreshRateNotice() {
  if (!dom.rateNotice) return;
  try {
    const info = await gh.rateLimit();
    const core = info.resources && info.resources.core;
    if (!core) return;
    const reset = new Date(core.reset * 1000);
    const when = `${String(reset.getHours()).padStart(2, '0')}:${String(reset.getMinutes()).padStart(2, '0')}`;
    const pct = core.limit ? Math.round((core.remaining / core.limit) * 100) : 0;
    dom.rateNotice.className = `meter ${core.remaining > 10 ? '' : 'is-warn'}`;
    dom.rateNotice.innerHTML = `
      <div class="meter-head"><span>剩余额度</span><b>${esc(String(core.remaining))} / ${esc(String(core.limit))}</b></div>
      <div class="meter-track"><span class="meter-fill" style="width:${pct}%"></span></div>
      <div class="meter-foot">约 ${esc(when)} 重置</div>`;
  } catch {
    dom.rateNotice.className = 'meter';
    dom.rateNotice.innerHTML = '<div class="meter-foot">读不到额度信息</div>';
  }
}

function applyTokenState() {
  dom.tokenDot.hidden = !gh.hasToken();
  dom.tokenInput.value = gh.getToken();
}

/* ---------------- 主题 ---------------- */

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem('wy:theme', theme); } catch { /* ignore */ }
}

/* ---------------- 事件绑定 ---------------- */

function bindEvents() {
  dom.searchForm.addEventListener('submit', (e) => e.preventDefault());
  dom.search.addEventListener('input', () => {
    state.query = dom.search.value;
    render();
  });

  dom.sort.addEventListener('change', () => {
    state.sort = dom.sort.value;
    render();
  });

  dom.featuredOnly.addEventListener('change', () => {
    state.featuredOnly = dom.featuredOnly.checked;
    render();
  });

  dom.tagChips.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-tag]');
    if (!chip) return;
    state.tag = chip.dataset.tag;
    renderTags();
    render();
  });

  dom.grid.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-detail]');
    if (btn) openDetail(btn.dataset.detail);
  });

  dom.detailBody.addEventListener('click', (e) => {
    const copyBtn = e.target.closest('[data-copy]');
    if (copyBtn) {
      navigator.clipboard.writeText(copyBtn.dataset.copy)
        .then(() => toast('下载链接已复制'))
        .catch(() => toast('复制失败', '请手动选中链接', 'error'));
      return;
    }
    const addBtn = e.target.closest('[data-open-add]');
    if (addBtn) {
      openAddFrom(addBtn);
      return;
    }
    const checkBtn = e.target.closest('[data-check-update]');
    if (checkBtn) checkUpdate(checkBtn.dataset.checkUpdate);
  });

  // 快捷键：/ 聚焦搜索，Esc 关闭弹窗
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) {
      e.preventDefault();
      dom.search.focus();
      dom.search.select();
    }
  });

  // 打开「添加插件」
  function openAddFrom(el) {
    const host = el.closest('dialog');
    if (host && host.id === 'detail-dialog') host.close();
    openAdd(el.dataset.repo || '');
  }
  document.querySelectorAll('[data-open-add]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.preventDefault();
      openAddFrom(el);
    });
  });
  $('add-btn').addEventListener('click', () => openAdd());

  // 链接格式示例：点一下直接填进输入框
  document.querySelectorAll('[data-fill]').forEach((btn) => {
    btn.addEventListener('click', () => {
      dom.repoInput.value = btn.dataset.fill;
      dom.repoInput.classList.remove('is-invalid');
      dom.repoInput.focus();
    });
  });

  dom.addForm.addEventListener('submit', handleFetch);
  dom.resetBtn.addEventListener('click', resetAddForm);
  dom.copyEntryBtn.addEventListener('click', copyEntry);
  dom.downloadEntryBtn.addEventListener('click', downloadEntry);
  dom.createPrBtn.addEventListener('click', createPullRequest);

  // 关闭弹窗
  document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
    btn.addEventListener('click', () => btn.closest('dialog').close());
  });
  document.querySelectorAll('dialog').forEach((dlg) => {
    dlg.addEventListener('click', (e) => {
      // 点击遮罩关闭
      if (e.target === dlg) dlg.close();
    });
  });

  // 主题
  dom.themeBtn.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next);
  });

  // Token
  dom.tokenBtn.addEventListener('click', () => {
    applyTokenState();
    dom.tokenDialog.showModal();
    refreshRateNotice();
  });
  dom.saveTokenBtn.addEventListener('click', () => {
    gh.setToken(dom.tokenInput.value);
    gh.clearCache();
    applyTokenState();
    dom.tokenDialog.close();
    toast(gh.hasToken() ? 'Token 已保存' : 'Token 已清除', gh.hasToken() ? 'API 额度已提升到 5000 次/小时' : '');
    refreshRateNotice();
  });
  dom.clearTokenBtn.addEventListener('click', () => {
    gh.setToken('');
    gh.clearCache();
    applyTokenState();
    dom.tokenDialog.close();
    toast('Token 已清除');
  });
}

/* ---------------- 启动 ---------------- */

async function init() {
  bindEvents();
  applyTokenState();

  dom.skeleton.hidden = false;
  dom.grid.hidden = true;

  try {
    const [catalog, config] = await Promise.all([cat.loadCatalog(), cat.loadConfig()]);
    state.plugins = catalog.plugins;
    state.config = config;
    if (config.catalogRepo) {
      dom.repoLink.href = `https://github.com/${config.catalogRepo}`;
    }
  } catch (err) {
    dom.skeleton.hidden = true;
    dom.empty.hidden = false;
    dom.emptyIcon.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v5"/><path d="M12 16v.1"/>
      </svg>`;
    dom.empty.querySelector('.empty-title').textContent = '插件目录读取失败';
    dom.emptyText.textContent = err.message || '稍后重试';
    dom.emptyText.hidden = false;
    return;
  }

  dom.skeleton.hidden = true;
  renderTags();
  renderStats();
  render();
}

init();
