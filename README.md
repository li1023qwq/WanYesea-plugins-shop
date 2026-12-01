# WanYesea 插件商店

一个部署在 **GitHub Pages** 上的插件目录前台。插件本身不托管在服务器上，而是来自 GitHub 仓库的
**Releases**：填一个仓库链接，自动读取仓库信息与发布记录，识别其中的 `.zip` 安装包，生成一条结构化的插件条目。

- **零构建**：纯 HTML / CSS / 原生 ES Module，没有打包步骤，改完刷新就生效。
- **目录即仓库**：`data/plugins.json` 是唯一的插件目录，随仓库维护，上架插件 = 提一个 PR。
- **给 WordPress 用**：额外产出 `data/wp-feed.json`，字段对齐 WordPress 后台拉取插件列表 / 一键安装的需要。

---

## 功能

| 功能 | 说明 |
| --- | --- |
| 插件目录 | 卡片列表，按最近更新 / 下载量 / 名称 / Star 排序，支持关键词搜索与标签筛选 |
| 插件详情 | 版本历史、更新日志、全部发布物、下载链接，一键复制下载地址 |
| 检查更新 | 实时对比 GitHub 最新 Release，提示目录是否落后 |
| 添加插件 | 填链接 → 抓 Releases → 生成条目 → 复制 JSON / 下载条目 / 直接开 PR |
| 深色模式 | 跟随系统偏好，可手动切换并记忆 |
| GitHub Token | 可选，只存浏览器本地，用于把 API 额度从 60 次/小时提到 5000 次/小时 |

## 目录结构

```
.
├── index.html               商店前台
├── 404.html                 404 页（构建时替换 __BASE__ 为站点根路径）
├── assets/
│   ├── style.css            样式
│   ├── app.js               界面交互
│   ├── catalog.js           目录数据层：条目推导 / 筛选 / 排序 / WP 投影
│   └── github.js            GitHub API 封装：解析、缓存、限流、错误提示
├── data/
│   ├── plugins.json         插件目录（唯一数据源，随仓库维护）
│   ├── wp-feed.json         投影给 WordPress 后台的精简 feed
│   └── config.json          站点配置（目录仓库、分支、站点地址）
├── scripts/
│   ├── build-wp-feed.mjs    由 plugins.json 生成 wp-feed.json
│   └── refresh-catalog.mjs  从 GitHub 刷新目录里的版本信息
└── .github/workflows/pages.yml   GitHub Pages 自动部署
```

## 本地预览

```bash
# 任意静态服务器都行（必须走 HTTP，file:// 下 fetch 会被浏览器拦截）
npx serve .          # 或 python3 -m http.server 8000
```

然后打开 <http://localhost:3000>。

本地预览时 `404.html` 里的 `__BASE__` 不会被替换，属于正常现象——它只在 CI 部署时生效。

## 部署到 GitHub Pages

仓库已经带好 `.github/workflows/pages.yml`，推送到 `main` 分支即自动部署。

首次使用需要：

1. 仓库 **Settings → Pages → Build and deployment → Source** 选 **GitHub Actions**。
2. `data/config.json` 里把 `catalogRepo` 改成你自己的仓库（`owner/repo`），`siteUrl` 改成站点地址。
3. 推送到 `main`，Actions 会跑完并给出站点地址。

> 站点是纯静态的，域名路径由仓库名决定：`<user>.github.io/<repo>/`。
> 代码里的路径都基于脚本自身位置推导，所以部署在子路径下也能正常工作。

## 上架一个插件

### 方式一：在网页上生成条目

1. 点右上角「添加插件」。
2. 粘贴仓库链接，支持这几种写法：
   - `https://github.com/owner/repo`
   - `https://github.com/owner/repo/releases/tag/v1.2.3`
   - `git@github.com:owner/repo.git`
   - `owner/repo`
3. 点「抓取 Releases」，页面会列出识别到的 `.zip` 安装包、版本号、文件大小。
4. 填写名称、Slug、标签、WordPress 版本要求，可以勾选「标记为精选」。
5. 三选一收尾：
   - **复制条目 JSON** — 粘到 `data/plugins.json` 里手动提交；
   - **下载条目** — 存成 `.json` 文件；
   - **创建 Pull Request** — 需要配置 GitHub Token，页面会自动建分支、提交文件并开 PR。

### 方式二：直接改 `data/plugins.json`

在 `plugins` 数组里加一个对象，字段说明见下表。

### 方式三：命令行批量维护

```bash
# 刷新目录里所有插件的最新版本
node scripts/refresh-catalog.mjs

# 先加入新仓库再统一刷新
node scripts/refresh-catalog.mjs --add owner/repo --add owner2/repo2

# 带 Token 跑，额度 5000 次/小时
GITHUB_TOKEN=ghp_xxx node scripts/refresh-catalog.mjs

# 只重算本地已有条目的「最新版本 / 安装包」，不请求 API
# （改了挑选规则后用这个，零请求立刻看到效果）
node scripts/refresh-catalog.mjs --rebuild

# 刷新完重新生成 WP feed
node scripts/build-wp-feed.mjs
```

刷新脚本会保留人工填写的字段（名称、描述、标签、精选、WordPress 版本要求），
只更新来自 GitHub 的易变信息（版本列表、下载量、Star 数）。

`--rebuild` 不会请求 GitHub：它直接用目录里已存的 `versions` 列表，按最新规则重算每个条目
的 `latest` / `package` / `downloadCount`。在这个过程中，如果某个条目所有版本都不带 `.zip`
安装包，它会被移出目录——商店里每张卡片都必须能下载到安装包。

## 插件条目结构

```jsonc
{
  "id": "owner/repo",              // 唯一标识
  "slug": "my-plugin",             // WordPress 插件目录名
  "name": "My Plugin",             // 展示名
  "source": {
    "type": "github",
    "repo": "owner/repo",
    "url": "https://github.com/owner/repo"
  },
  "description": "插件描述",
  "author": "owner",
  "homepage": "",                  // 插件官网
  "license": "GPL-3.0",            // SPDX 标识
  "icon": "",                      // 图标 URL
  "stars": 1234,
  "topics": [],                    // GitHub topics
  "tags": [],                      // 目录标签，用于前台筛选
  "featured": false,               // 是否精选
  "requires": "6.0",               // 需要的最低 WordPress 版本
  "tested": "6.8",                 // 测试通过的 WordPress 版本
  "downloadCount": 56,             // 安装包累计下载量
  "latest": {                      // 最新版本
    "version": "1.2.3",
    "tag": "v1.2.3",
    "publishedAt": "2026-11-20T10:00:00Z",
    "url": "https://github.com/owner/repo/releases/tag/v1.2.3",
    "prerelease": false,
    "notes": "更新日志",
    "assets": [                    // 该版本的全部发布物
      {
        "name": "my-plugin.zip",
        "size": 1883749,
        "downloadUrl": "https://github.com/.../my-plugin.zip",
        "downloadCount": 54,
        "contentType": "application/zip"
      }
    ],
    "package": { }                 // 识别出的插件安装包（assets 中的一项）
  },
  "versions": [ ],                 // 历史版本，最多 20 条
  "addedAt": "2026-12-01T00:00:00Z"
}
```

**安装包识别规则**：

- 只认以 `.zip` 结尾、且不是 `.zip.sha512` / `.zip.asc` / `.zip.md5` 这类校验文件的发布物。
- 一个 release 里有多个 `.zip` 时，按下列优先级挑出「插件安装包」：
  1. 文件名与插件 slug 完全相同（`wp-graphql.zip`）；
  2. 文件名以 slug 开头（`wp-graphql-acf.zip`），取最短的一个；
  3. 文件名包含 slug 的第一个词，同样取最短的；
  4. 都没有时，取体积最大的 `.zip`。

**最新版本挑选规则**：每张卡片都必须能下载到安装包，所以「有包」比「版本号更大」更重要。
按以下顺序取第一个命中的版本：

1. 正式版（非 prerelease、版本号不含 beta/alpha/rc 等）**且**安装包与 slug 同名；
2. 任意版本，只要安装包与 slug 同名；
3. 正式版且带安装包；
4. 任意带安装包的版本；
5. 正式版；
6. 非 prerelease；
7. 列表第一个。

这样可以避开一个仓库同时发布多个插件的情况（如 `wp-graphql` / `wp-graphql-acf`），也不会
让 beta 版盖过正式版。

**目录标签**：优先使用人工填写的 `tags`（用于前台筛选，可在「添加插件」时编辑）；
只有没填时才用仓库的 GitHub topics 兜底，并会去掉 `wordpress` / `plugin` / `php` 这类
过于泛化的词。

## WordPress 对接

`data/wp-feed.json` 是给 WordPress 后台消费的精简结构：

```json
{
  "schema": "wanyesea.plugin-feed/v1",
  "generated_at": "2026-12-01T00:00:00Z",
  "site_url": "https://li1023qwq.github.io/WanYesea-plugins-shop/",
  "plugins": [
    {
      "slug": "my-plugin",
      "name": "My Plugin",
      "version": "1.2.3",
      "author": "owner",
      "description": "插件描述",
      "download_url": "https://github.com/.../my-plugin.zip",
      "package_size": 1883749,
      "download_count": 54,
      "last_updated": "2026-11-20T10:00:00Z",
      "requires": "6.0",
      "tested": "6.8",
      "license": "GPL-3.0",
      "icon": "",
      "source": { "type": "github", "repo": "owner/repo", "url": "https://github.com/owner/repo" },
      "tags": []
    }
  ]
}
```

WordPress 端拉这份 JSON 就能拿到安装包地址，用 `Plugin_Upgrader` 走 `install_plugins_api` 的
`download_url` 即可完成安装；`slug` 对应插件在 `wp-content/plugins/` 下的目录名。

`generated_at` 取的是目录的更新时间（`plugins.json` 里的 `updatedAt`），而不是构建时间，
这样它是确定性的——内容没变就不会产生无意义的 diff。

## 关于 GitHub Token

抓取 Releases 走的是 GitHub 公共 API：

- 匿名请求：**60 次/小时**（按出口 IP 计算）。
- 带 Token：**5000 次/小时**。

Token 只保存在浏览器 `localStorage`，不会发到任何服务器。创建一个只勾选
`public_repo`（读权限）的 fine-grained token 就够了，泄露了也只影响读取公开仓库。

**创建 Pull Request** 这个功能必须配 Token，因为要写入仓库。

## 已知限制

- 目录是静态快照，插件发布新版本后需要刷新（页面上有「检查更新」按钮，仓库里有刷新脚本）。
- 匿名用户额度用尽时，「添加插件」会失败，需要配置 Token。
- 一个 release 只挑出一个安装包作为该版本的下载地址（按上文规则优先匹配 slug）；
  想让一个仓库进多条目，需要为每个插件单独添加。

## License

MIT
