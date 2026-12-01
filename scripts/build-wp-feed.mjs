/**
 * 由 data/plugins.json 生成 WordPress 后台可直接消费的 data/wp-feed.json
 *
 *   node scripts/build-wp-feed.mjs
 *
 * 无第三方依赖。CI 部署时也会跑一次，保证线上 feed 与目录一致。
 */

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { toWpFeed } from '../assets/catalog.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const readJson = async (relative, fallback = {}) => {
  try {
    return JSON.parse(await readFile(join(root, relative), 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw err;
  }
};

const catalog = await readJson('data/plugins.json', { plugins: [] });
const config = await readJson('data/config.json', {});

const list = Array.isArray(catalog) ? { plugins: catalog } : catalog;
const feed = toWpFeed(list, {
  site: config.siteUrl || '',
  generatedAt: list.updatedAt || '',
});

await writeFile(
  join(root, 'data/wp-feed.json'),
  `${JSON.stringify(feed, null, 2)}\n`,
  'utf8',
);

console.log(`wp-feed.json 已生成：${feed.plugins.length} 个插件`);
