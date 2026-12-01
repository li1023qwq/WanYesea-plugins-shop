/**
 * 目录数据层
 * - 读取仓库内的 data/plugins.json
 * - 从 GitHub 仓库 + Releases 推导出一个插件条目
 * - 搜索 / 筛选 / 排序
 * - 投影成 WordPress 后台可直接消费的 wp-feed.json 结构
 */

export const CATALOG_PATH = 'data/plugins.json';
export const CONFIG_PATH = 'data/config.json';

/** 站点根地址：以脚本自身位置推导，避免子路径部署时相对路径错位 */
export const SITE_BASE = new URL('../', import.meta.url);

export function siteUrl(path) {
  return new URL(path, SITE_BASE).href;
}

/* ---------------- 基础工具 ---------------- */

/** 去掉 tag 前缀与子路径，得到干净版本号 */
export function normalizeVersion(tag) {
  const last = String(tag || '').split('/').pop() || '';
  return last.replace(/^v/i, '').trim();
}

/** 判断是不是插件安装包（排除各类校验文件） */
export function isPluginPackage(asset) {
  const name = String(asset && asset.name ? asset.name : '');
  if (!/\.zip$/i.test(name)) return false;
  if (/\.zip\./i.test(name)) return false;          // xxx.zip.sha512 / .asc / .md5
  if (/\.(sha512|sha256|sha1|md5|asc|sig|txt|json|xml|yml|yaml)$/i.test(name)) return false;
  return true;
}

/** 版本号看起来像真的版本（排除 ci-artifacts、commit sha 之类的 CI 标签） */
export function looksLikeVersion(v) {
  const s = String(v || '').trim();
  if (/^\d+(\.\d+)*([.-][A-Za-z0-9]+)*$/.test(s)) return true;
  return /\d+\.\d+/.test(s);
}

/** 正式版（排除 beta / alpha / rc 之类） */
export function isStableVersion(v) {
  return !/-(beta|alpha|rc|pre|dev|nightly)/i.test(String(v || ''));
}

/** 取文件名主干（去掉 .zip）并按分隔符切成词，便于和 slug 比较 */
function tokenize(s) {
  return String(s || '').toLowerCase().replace(/\.zip$/i, '').split(/[^a-z0-9]+/).filter(Boolean);
}

/** 文件名的词序是否以 slug 的词序开头 */
function startsWithTokens(fileName, slug) {
  const a = tokenize(fileName);
  const b = tokenize(slug);
  if (!b.length || a.length < b.length) return false;
  return b.every((t, i) => a[i] === t);
}

/** 安装包名是否正好等于 slug */
export function isExactPackage(name, slug) {
  const a = tokenize(name);
  const b = tokenize(slug);
  return Boolean(b.length) && a.length === b.length && b.every((t, i) => a[i] === t);
}

/** 这个版本里是否存在与 slug 完全同名的安装包 */
export function hasExactPackage(assets, slug) {
  return (Array.isArray(assets) ? assets : [])
    .filter(isPluginPackage)
    .some((a) => isExactPackage(a.name, slug));
}

/** 从一个 release 里挑出最合适的插件包 */
export function pickPackage(release, slug) {
  const assets = (release && Array.isArray(release.assets)) ? release.assets : [];
  const candidates = assets.filter(isPluginPackage);
  if (!candidates.length) return null;

  const slugTokens = tokenize(slug);
  if (slugTokens.length) {
    // 1) 完全同名：wp-graphql.zip
    const exact = candidates.find((a) => isExactPackage(a.name, slug));
    if (exact) return exact;
    // 2) 同名前缀：wp-graphql-acf.zip 之类，取最短的一个
    const prefixed = candidates.filter((a) => startsWithTokens(a.name, slug));
    if (prefixed.length) {
      return prefixed.reduce((best, cur) => (tokenize(cur.name).length < tokenize(best.name).length ? cur : best));
    }
    // 3) 只是包含 slug，同样取最短的
    const loose = candidates.filter((a) => tokenize(a.name).includes(slugTokens[0]));
    if (loose.length) {
      return loose.reduce((best, cur) => (tokenize(cur.name).length < tokenize(best.name).length ? cur : best));
    }
  }
  return candidates.reduce((best, cur) => (cur.size > best.size ? cur : best), candidates[0]);
}

/**
 * 挑选「最新版本」：优先正式版且安装包与 slug 同名的版本，其次任意带包的版本。
 * 商店里每张卡片都必须能下载到安装包，所以「有包」比「版本号更大」更重要；
 * 同名优先是为了避开一个仓库同时发多个插件的情况（wp-graphql / wp-graphql-acf）。
 */
export function pickLatest(versions, slug) {
  const list = Array.isArray(versions) ? versions : [];
  const exact = (v) => Boolean(slug) && hasExactPackage(v.assets || [], slug);
  const stable = (v) => !v.prerelease && isStableVersion(v.version);
  return (
    list.find((v) => stable(v) && exact(v)) ||
    list.find((v) => exact(v)) ||
    list.find((v) => stable(v) && v.package) ||
    list.find((v) => v.package) ||
    list.find((v) => stable(v)) ||
    list.find((v) => !v.prerelease) ||
    list[0] || null
  );
}

/** 比较两个版本号（尽力而为的 semver 比较） */
export function compareVersions(a, b) {
  const split = (v) => String(v || '').replace(/^v/i, '').split(/[.\-+]/);
  const pa = split(a);
  const pb = split(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const na = parseInt(pa[i], 10);
    const nb = parseInt(pb[i], 10);
    if (Number.isNaN(na) || Number.isNaN(nb)) {
      const sa = pa[i] || '';
      const sb = pb[i] || '';
      if (sa === sb) continue;
      return sa > sb ? 1 : -1;
    }
    if (na !== nb) return na > nb ? 1 : -1;
  }
  return 0;
}

/* ---------------- 从 GitHub 推导条目 ---------------- */

function mapAsset(asset) {
  return {
    name: asset.name,
    size: asset.size || 0,
    downloadUrl: asset.browser_download_url,
    downloadCount: asset.download_count || 0,
    contentType: asset.content_type || 'application/zip',
  };
}

/** 没有人工标签时，用仓库 topics 兜底（去掉过于泛化的几个） */
const GENERIC_TOPICS = new Set([
  'wordpress', 'wordpress-plugin', 'plugin', 'plugins', 'php', 'wp',
  'wordpress-development', 'wordpress-website',
]);

export function deriveTags(topics) {
  if (!Array.isArray(topics)) return [];
  return topics
    .filter((t) => typeof t === 'string' && t.trim())
    .filter((t) => !GENERIC_TOPICS.has(t.toLowerCase()))
    .slice(0, 5);
}

/**
 * 由仓库信息与 releases 生成一个目录条目
 * @param {object} repo GitHub repo 对象
 * @param {Array} releases 已过滤草稿的 releases
 * @param {object} overrides 人工覆盖字段
 */
export function buildEntry(repo, releases, overrides = {}) {
  const owner = repo.owner && repo.owner.login ? repo.owner.login : repo.full_name.split('/')[0];
  const name = repo.name || '';
  const slug = (overrides.slug || name).toLowerCase().replace(/[^a-z0-9-_]+/g, '-').replace(/^-+|-+$/g, '');

  const versions = (releases || []).map((release) => {
    const version = normalizeVersion(release.tag_name || release.name);
    const pkg = pickPackage(release, slug);
    return {
      version,
      tag: release.tag_name || version,
      publishedAt: release.published_at || release.created_at || null,
      url: release.html_url,
      prerelease: Boolean(release.prerelease),
      notes: release.body || '',
      assets: (release.assets || []).map(mapAsset),
      package: pkg ? mapAsset(pkg) : null,
    };
  }).filter((v) => v.version && looksLikeVersion(v.version))
    // 按发布时间倒序，缺发布时间的排在最后
    .sort((a, b) => String(b.publishedAt || '').localeCompare(String(a.publishedAt || '')));

  const latest = pickLatest(versions, slug);

  return {
    id: `${owner}/${name}`.toLowerCase(),
    slug,
    name: overrides.name || repo.name || name,
    source: {
      type: 'github',
      repo: `${owner}/${name}`,
      url: repo.html_url || `https://github.com/${owner}/${name}`,
    },
    description: overrides.description || repo.description || '',
    author: overrides.author || owner,
    homepage: repo.homepage || '',
    license: (repo.license && repo.license.spdx_id) || repo.license || '',
    icon: repo.owner && repo.owner.avatar_url ? repo.owner.avatar_url : '',
    stars: repo.stargazers_count || 0,
    topics: Array.isArray(repo.topics) ? repo.topics : [],
    tags: (overrides.tags && overrides.tags.length) ? overrides.tags : deriveTags(repo.topics),
    featured: Boolean(overrides.featured),
    requires: overrides.requires || '',
    tested: overrides.tested || '',
    downloadCount: latest && latest.package ? latest.package.downloadCount : 0,
    latest,
    versions: versions.slice(0, 20),
    addedAt: overrides.addedAt || new Date().toISOString(),
  };
}

/**
 * 仅凭目录里已存的版本列表重算「最新版本 / 安装包 / 下载量」。
 * 不请求 API，用于修正历史条目的挑选规则（改过 pickPackage 之后用得上）。
 */
export function rebuildEntry(entry) {
  if (!entry) return entry;
  const versions = (entry.versions || [])
    .map((v) => {
      const pkg = pickPackage({ assets: v.assets || [] }, entry.slug);
      return { ...v, package: pkg || null };
    })
    .filter((v) => v.version && looksLikeVersion(v.version))
    .sort((a, b) => String(b.publishedAt || '').localeCompare(String(a.publishedAt || '')));

  const latest = pickLatest(versions, entry.slug);

  return {
    ...entry,
    latest,
    versions,
    downloadCount: latest && latest.package ? latest.package.downloadCount || 0 : 0,
  };
}

/* ---------------- 读取目录 ---------------- */

/** 读取仓库内的插件目录 */
export async function loadCatalog() {
  const res = await fetch(siteUrl(CATALOG_PATH), { cache: 'no-cache' });
  if (!res.ok) throw new Error(`插件目录读取失败（HTTP ${res.status}）`);
  const data = await res.json();
  const list = Array.isArray(data) ? data : (data.plugins || []);
  return { raw: data, plugins: list };
}

/** 读取站点配置（用于「创建 PR」时定位目录仓库） */
export async function loadConfig() {
  try {
    const res = await fetch(siteUrl(CONFIG_PATH), { cache: 'no-cache' });
    if (!res.ok) return {};
    return await res.json();
  } catch {
    return {};
  }
}

/* ---------------- 筛选与排序 ---------------- */

export function collectTags(plugins) {
  const counts = new Map();
  plugins.forEach((p) => {
    (p.tags || []).forEach((t) => counts.set(t, (counts.get(t) || 0) + 1));
  });
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name, count]) => ({ name, count }));
}

export function filterPlugins(plugins, { query = '', tag = '', featuredOnly = false } = {}) {
  const q = query.trim().toLowerCase();
  return plugins.filter((p) => {
    if (featuredOnly && !p.featured) return false;
    if (tag && !(p.tags || []).includes(tag)) return false;
    if (!q) return true;
    const haystack = [
      p.name, p.slug, p.description, p.author,
      (p.tags || []).join(' '),
      p.source && p.source.repo,
    ].filter(Boolean).join(' ').toLowerCase();
    return haystack.includes(q);
  });
}

export function sortPlugins(plugins, key = 'updated') {
  const list = [...plugins];
  switch (key) {
    case 'downloads':
      return list.sort((a, b) => (b.downloadCount || 0) - (a.downloadCount || 0));
    case 'stars':
      return list.sort((a, b) => (b.stars || 0) - (a.stars || 0));
    case 'name':
      return list.sort((a, b) => String(a.name).localeCompare(String(b.name), 'zh-CN'));
    case 'updated':
    default:
      return list.sort((a, b) => {
        const ta = (a.latest && a.latest.publishedAt) || a.addedAt || '';
        const tb = (b.latest && b.latest.publishedAt) || b.addedAt || '';
        return String(tb).localeCompare(String(ta));
      });
  }
}

/* ---------------- WordPress 接口投影 ---------------- */

/**
 * 把目录投影成 WordPress 后台可直接消费的精简结构。
 * 与 data/wp-feed.json 保持一致，由 scripts/build-wp-feed.mjs 复用。
 */
export function toWpFeed(catalog, { site = '', generatedAt = '' } = {}) {
  const plugins = (catalog.plugins || []).map((p) => {
    const pkg = p.latest && p.latest.package;
    return {
      slug: p.slug,
      name: p.name,
      version: p.latest ? p.latest.version : '',
      author: p.author || '',
      description: p.description || '',
      download_url: pkg ? pkg.downloadUrl : '',
      package_size: pkg ? pkg.size : 0,
      download_count: p.downloadCount || 0,
      last_updated: p.latest ? p.latest.publishedAt : (p.addedAt || ''),
      requires: p.requires || '',
      tested: p.tested || '',
      license: p.license || '',
      icon: p.icon || '',
      source: p.source ? { type: p.source.type, repo: p.source.repo, url: p.source.url } : null,
      tags: p.tags || [],
    };
  });
  return {
    schema: 'wanyesea.plugin-feed/v1',
    generated_at: generatedAt || catalog.updatedAt || new Date().toISOString(),
    site_url: site,
    plugins,
  };
}
