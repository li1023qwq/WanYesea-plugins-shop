/**
 * 从 GitHub 刷新插件目录
 *
 *   node scripts/refresh-catalog.mjs                 刷新目录里所有插件的最新 Release
 *   node scripts/refresh-catalog.mjs --add owner/repo [--add owner2/repo2]
 *   GITHUB_TOKEN=ghp_xxx node scripts/refresh-catalog.mjs   用 Token 提升额度
 *
 * 刷新时会保留人工维护的字段（名称、描述、标签、精选、WordPress 版本要求），
 * 只更新来自 GitHub 的易变信息（版本列表、下载量、Star 数）。
 */

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { buildEntry, rebuildEntry } from '../assets/catalog.js';
import { fetchRepo, fetchReleases, parseRepoUrl, setToken } from '../assets/github.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const catalogPath = join(root, 'data/plugins.json');

if (process.env.GITHUB_TOKEN) setToken(process.env.GITHUB_TOKEN);

const args = process.argv.slice(2);
const addTargets = [];
let rebuildOnly = false;
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === '--add' && args[i + 1]) {
    addTargets.push(args[i + 1]);
    i += 1;
  }
  if (args[i] === '--rebuild') rebuildOnly = true;
}

const catalogRaw = await readFile(catalogPath, 'utf8');
const parsed = JSON.parse(catalogRaw);
const isArray = Array.isArray(parsed);
const catalog = isArray ? { plugins: parsed } : parsed;
catalog.plugins = catalog.plugins || [];

const targets = addTargets.length
  ? addTargets.map((t) => {
    const { owner, repo } = parseRepoUrl(t);
    return `${owner}/${repo}`;
  })
  : catalog.plugins.map((p) => p.source && p.source.repo).filter(Boolean);

if (rebuildOnly) {
  // 只重算本地已有条目的「最新版本 / 安装包」，不请求 API
  const kept = [];
  catalog.plugins = catalog.plugins.map((entry) => {
    const rebuilt = rebuildEntry(entry);
    const before = entry.latest ? `${entry.latest.version}/${entry.latest.package ? entry.latest.package.name : '—'}` : '—';
    const after = rebuilt.latest ? `${rebuilt.latest.version}/${rebuilt.latest.package ? rebuilt.latest.package.name : '—'}` : '—';
    if (before !== after) console.log(`↻ ${entry.source.repo}：${before} → ${after}`);
    // 商店里每张卡片都要有可下载的安装包，没有包的条目直接移除
    if (!rebuilt.latest || !rebuilt.latest.package) {
      console.log(`✗ ${entry.source.repo}：没有任何版本带 .zip 安装包，移出目录`);
      return null;
    }
    kept.push(rebuilt);
    return rebuilt;
  });
  catalog.plugins = kept;
  catalog.updatedAt = new Date().toISOString();
  const out = isArray ? catalog.plugins : catalog;
  await writeFile(catalogPath, `${JSON.stringify(out, null, 2)}\n`, 'utf8');
  console.log(`\n完成：重算了 ${kept.length} 个条目。`);
  process.exit(0);
}

if (!targets.length) {
  console.log('目录里没有可刷新的插件。');
  process.exit(0);
}

/** 抓取一个仓库并合成条目 */
async function fetchEntry(repoFullName, previous) {
  const [owner, repo] = repoFullName.split('/');
  const [repoInfo, releases] = await Promise.all([
    fetchRepo(owner, repo),
    fetchReleases(owner, repo),
  ]);

  const fresh = buildEntry(repoInfo, releases, {
    // 人工字段优先：目录里填过的就沿用
    name: previous && previous.name ? previous.name : undefined,
    description: previous && previous.description ? previous.description : undefined,
    author: previous && previous.author ? previous.author : undefined,
    slug: previous && previous.slug ? previous.slug : undefined,
    tags: previous && previous.tags ? previous.tags : undefined,
    featured: previous ? previous.featured : false,
    requires: previous ? previous.requires : '',
    tested: previous ? previous.tested : '',
    addedAt: previous && previous.addedAt ? previous.addedAt : undefined,
  });

  return fresh;
}

const byRepo = new Map(catalog.plugins.map((p) => [(p.source && p.source.repo) || '', p]));
const next = [];
let changed = 0;
let failed = 0;

for (const target of targets) {
  const previous = byRepo.get(target);
  try {
    const entry = await fetchEntry(target, previous);
    // 没有 .zip 安装包的仓库不适合进商店；已有的条目保留原样
    if (!entry.latest || !entry.latest.package) {
      if (previous) { next.push(previous); console.log(`· ${target}：最新版本没有 .zip 安装包，沿用旧条目`); }
      else { console.log(`· ${target}：没有找到 .zip 安装包，跳过`); }
      continue;
    }
    const before = JSON.stringify(previous || null);
    const after = JSON.stringify(entry);
    if (before !== after) changed += 1;
    next.push(entry);
    console.log(`✓ ${target} → v${entry.latest.version}（${entry.latest.package.name}）`);
  } catch (err) {
    failed += 1;
    console.error(`✗ ${target}：${err.message}`);
    // 抓取失败时保留旧条目，避免目录被清空
    if (previous) next.push(previous);
  }
}

// 保持原有顺序，未被刷新的条目补在后面
const seen = new Set(next.map((p) => (p.source && p.source.repo) || ''));
catalog.plugins.forEach((p) => {
  const repo = (p.source && p.source.repo) || '';
  if (repo && !seen.has(repo)) {
    next.push(p);
    seen.add(repo);
  }
});

catalog.plugins = next;
catalog.updatedAt = new Date().toISOString();

const output = isArray ? catalog.plugins : catalog;
await writeFile(catalogPath, `${JSON.stringify(output, null, 2)}\n`, 'utf8');

console.log(`\n完成：${next.length} 个插件，${changed} 个有更新，${failed} 个失败。`);
