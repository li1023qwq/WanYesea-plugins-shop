/**
 * GitHub API 封装
 * - 匿名请求限额 60 次/小时，带 Token 提升至 5000 次/小时
 * - 结果缓存在 localStorage，降低重复请求
 * - 全部错误都转成带可读信息的中文提示
 */

const API = 'https://api.github.com';
const CACHE_PREFIX = 'wy:gh:';
const DEFAULT_TTL = 15 * 60 * 1000;   // 15 分钟
const REPO_TTL = 60 * 60 * 1000;      // 1 小时
const TOKEN_KEY = 'wy:token';

/* ---------------- Token ---------------- */

export function getToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setToken(token) {
  try {
    const value = String(token || '').trim();
    if (value) localStorage.setItem(TOKEN_KEY, value);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* localStorage 不可用时静默降级 */
  }
}

export function hasToken() {
  return Boolean(getToken());
}

/* ---------------- 缓存 ---------------- */

function cacheKey(path, authed) {
  return `${CACHE_PREFIX}${authed ? 'auth' : 'anon'}:${path}`;
}

function cacheRead(path, authed) {
  try {
    const raw = localStorage.getItem(cacheKey(path, authed));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.t !== 'number') return null;
    if (Date.now() - parsed.t > (parsed.ttl || DEFAULT_TTL)) {
      localStorage.removeItem(cacheKey(path, authed));
      return null;
    }
    return parsed.v;
  } catch {
    return null;
  }
}

function cacheWrite(path, authed, value, ttl) {
  try {
    localStorage.setItem(cacheKey(path, authed), JSON.stringify({ t: Date.now(), ttl, v: value }));
  } catch {
    /* 配额满或隐私模式，忽略 */
  }
}

export function clearCache() {
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && key.startsWith(CACHE_PREFIX)) keys.push(key);
    }
    keys.forEach((key) => localStorage.removeItem(key));
  } catch {
    /* ignore */
  }
}

/* ---------------- 请求 ---------------- */

export class GitHubError extends Error {
  constructor(message, { status = 0, kind = 'error', hint = '' } = {}) {
    super(message);
    this.name = 'GitHubError';
    this.status = status;
    this.kind = kind;          // error | rate-limit | auth | not-found
    this.hint = hint;
  }
}

function describe(status, apiMessage) {
  if (status === 401) {
    return new GitHubError('GitHub Token 无效或已过期', {
      status, kind: 'auth', hint: '在右上角「Token 设置」里重新填写一个有效的 Token。',
    });
  }
  if (status === 403 || status === 429) {
    return new GitHubError('GitHub API 请求额度已用尽', {
      status, kind: 'rate-limit',
      hint: '配置 Token 可提升到 5000 次/小时。',
    });
  }
  if (status === 404) {
    return new GitHubError('找不到这个仓库', {
      status, kind: 'not-found', hint: '确认仓库名拼写正确，且该仓库是公开的。',
    });
  }
  if (status >= 500) {
    return new GitHubError('GitHub 服务暂时不可用', { status, kind: 'error', hint: '稍后重试一次。' });
  }
  return new GitHubError(apiMessage || `请求失败（HTTP ${status}）`, { status, kind: 'error' });
}

/**
 * 调用 GitHub API
 * @param {string} path 以 / 开头的路径，如 /repos/owner/repo
 * @param {{ttl?: number, auth?: boolean, method?: string, body?: object}} options
 */
export async function gh(path, { ttl = DEFAULT_TTL, auth = true, method = 'GET', body = null } = {}) {
  const token = auth ? getToken() : '';
  const authed = Boolean(token);
  const writing = method !== 'GET';

  if (!writing) {
    const cached = cacheRead(path, authed);
    if (cached) return cached;
  }

  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (writing) headers['Content-Type'] = 'application/json';

  let res;
  try {
    res = await fetch(API + path, {
      method,
      headers,
      body: writing ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new GitHubError('网络请求失败', { kind: 'error', hint: '检查网络连接后重试。' });
  }

  if (!res.ok) {
    let message = '';
    try {
      const body = await res.json();
      message = body && body.message ? body.message : '';
    } catch {
      /* 响应不是 JSON */
    }
    throw describe(res.status, message);
  }

  const data = await res.json();
  if (!writing) cacheWrite(path, authed, data, ttl);
  return data;
}

/** base64 编码（UTF-8 安全），用于 contents API */
export function encodeBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  bytes.forEach((b) => { binary += String.fromCharCode(b); });
  return btoa(binary);
}

/** base64 解码（UTF-8 安全） */
export function decodeBase64(text) {
  const binary = atob(String(text).replace(/\s/g, ''));
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/** 查询速率限制状态 */
export async function rateLimit() {
  return gh('/rate_limit', { ttl: 60 * 1000, auth: false });
}

/* ---------------- 仓库 ---------------- */

/**
 * 从用户输入解析 owner/repo
 * 支持：完整 URL、SSH、owner/repo、URL 后带 /releases/tag/xxx
 * @returns {{owner: string, repo: string}}
 */
export function parseRepoUrl(input) {
  const raw = String(input || '').trim();
  if (!raw) throw new GitHubError('请填写仓库链接', { kind: 'error' });

  // git@github.com:owner/repo.git
  const ssh = raw.match(/^git@github\.com:([^/\s]+)\/([^/\s]+?)(?:\.git)?$/i);
  if (ssh) return { owner: ssh[1], repo: ssh[2] };

  // 带协议或域名的
  const withHost = raw.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/\s]+)\/([^/\s]+)/i);
  if (withHost) return { owner: withHost[1], repo: stripGit(withHost[2]) };

  // 简写 owner/repo（允许带子路径）
  const short = raw.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)(?:\/.*)?$/);
  if (short) return { owner: short[1], repo: stripGit(short[2]) };

  throw new GitHubError('无法识别这个链接', {
    kind: 'error',
    hint: '照着输入框下方的示例填。',
  });
}

function stripGit(name) {
  return String(name).replace(/\.git$/i, '');
}

/** 读取仓库信息 */
export async function fetchRepo(owner, repo) {
  return gh(`/repos/${owner}/${repo}`, { ttl: REPO_TTL });
}

/**
 * 读取 Releases 列表（不含草稿）
 * @param {number} perPage
 */
export async function fetchReleases(owner, repo, perPage = 20) {
  const list = await gh(`/repos/${owner}/${repo}/releases?per_page=${perPage}`, { ttl: DEFAULT_TTL });
  return Array.isArray(list) ? list.filter((r) => !r.draft) : [];
}
