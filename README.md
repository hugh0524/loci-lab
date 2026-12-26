# Loci Lab — 记忆宫殿工具站（Cloudflare Pages）

纯静态、零依赖、无运行时框架的三语（en / zh / es）工具站，主题是记忆宫殿（method of loci）。
每个工具一个独立页面，原生 JS，全部计算在浏览器里完成；站点由 Node 在本地渲染成静态 HTML，
Cloudflare Pages 只发布 `dist/`。

当前工具数：1

## 目录结构

| 路径 | 作用 |
|---|---|
| `data/site.json` | 站点配置：品牌、origin、语言列表、语言前缀、hreflang 映射 |
| `data/i18n.json` | 三语词典，页面里的 `{{t.xxx}}` 全部来自这里 |
| `data/tools.json` | 工具元数据（三语标题/简介/标签），首页卡片与 sitemap 都由它派生 |
| `site/*.html` | **英文源页面**，文本写成 `{{t.key}}` 占位符 |
| `site/styles.css` | 唯一样式表，无外部字体 |
| `site/_headers` / `_redirects` / `robots.txt` | 原样拷贝到 dist |
| `scripts/build.js` | 渲染三语页面、生成 sitemap、收拢 dist |
| `scripts/check.js` | 构建末尾自检，任何一条不通过就 exit 1 |
| `dist/` | 产物，**要一起提交**（CF Pages 不构建，只发这个目录） |

## 语言与 URL 约定

- 默认英文：`/`、`/privacy`、`/tools/palace-planner`
- 中文：`/zh/`、`/zh/privacy`、`/zh/tools/palace-planner`
- 西语：`/es/`、`/es/privacy`、`/es/tools/palace-planner`
- URL 不带 `.html`：CF Pages 的 HTML 处理会把 `/x.html` 308 到 `/x`，所以 canonical 和
  sitemap 一律用无扩展形式，构建出的文件仍是 `*.html`。
- 每页都带 `hreflang` 的 en / zh-Hans / es / x-default 四条，canonical 指向自己。
- **新增工具必须三语齐全**：`data/tools.json` 里 `en` / `zh` / `es` 三个块都要有，
  `data/i18n.json` 三个语言的键都要补齐；缺一个 check 直接失败。

## 构建

```bash
./build.sh            # 渲染 + 自检
./build.sh --serve    # 构建后本地预览 http://localhost:8080
npm run check         # 只跑自检
```

换机器只需要 Node ≥ 18（`.nvmrc` 写的是 22），没有 npm 依赖。

## 新增一个工具的步骤

1. 写 `site/tools/<slug>.html`，文本全部用 `{{t.<key>}}`；页面里带上
   `canonical` / 四条 `hreflang` / `WebApplication` JSON-LD（照抄现有页的头）。
2. `data/i18n.json` 补齐 en / zh / es 三份文案（title、desc、正文、FAQ）。
3. `data/tools.json` 追加一条，含 `slug` / `file` / `url` / `group` / `updated` 和三个语言块。
4. `./build.sh`。首页卡片、sitemap、面包屑会自动带上这个工具，不需要手改首页。
5. 若页面文案里的数字口径变了，同步改 `check.js` 的断言而不是放宽它。

## 自检覆盖什么

`scripts/check.js` 在 dist 生成之后跑，覆盖：页面存在性、占位符是否全部替换、`<h1>` 唯一、
title/description 长度、canonical 与文件位置一致、四条 hreflang、sitemap 条数与 loc 可达、
robots 的 sitemap 声明、`_headers` 的安全头、首页卡片数 = tools.json 条目数、
工具页的 JSON-LD、dist 里不得混入源文件、内部链接可达、README 的工具数。

## 部署（Cloudflare Pages）

**已接 Git 自动部署**，推 `main` 即发布：

| 项 | 值 |
|---|---|
| Cloudflare 项目 | `locilab` |
| 线上地址 | https://loci.uproject.cn（自定义域，已 Active + SSL 已启用） |
| 预览地址 | https://locilab.pages.dev（始终可用，不参与收录，canonical 指向正式域） |
| 源码仓库 | https://github.com/hugh0524/loci-lab |
| 构建命令 | 留空（平台不构建，直接发 `dist/`） |
| 构建输出目录 | `dist` |
| 生产分支 | `main` |

两种方式**互斥**，建项目时就要定，之后改不了：

| 方式 | 适用 | 做法 | 代价 |
|---|---|---|---|
| Direct Upload（直传） | 偶尔改版 | `./scripts/deploy-pages.sh locilab` | 事后**不能**接 GitHub 自动部署，要接就得新建项目并改绑域名 |
| 连接 Git（已采用） | 持续迭代 | 控制台 → Workers & Pages → 改走 legacy Pages → 连仓库，构建命令**留空**，输出目录填 `dist` | 每次 push 自动发布 |

要点：

- 构建命令必须留空，输出目录填 `dist`；平台不构建，所以 `dist/` 必须随源码一起提交。
- 入口要选 **Pages**（老流程），不是 Workers 静态资源——后者绑外部 DNS 的自定义域名会被拒。
- `data/site.json` 的 `origin` 是唯一需要改的域名配置，改完重跑 `./build.sh`。

自定义域走**外部 DNS（CNAME）**，不走迁 NS 到 Cloudflare：

| 项 | 值 |
|---|---|
| 主机记录 | `loci`（在阿里云云解析 `uproject.cn` 下） |
| 类型 / 值 | `CNAME` → `locilab.pages.dev` |
| CF 侧 | 项目 → 自定义域 → 添加 → 选「我的 DNS 提供商」→ 按提示加记录 → 点「检查 DNS 记录」 |
| 证书 | Cloudflare 自动签发（Let's Encrypt / Google Trust Services，90 天，自动续），无需手动操作 |

新加子域时，CF 显示「停用（需要进行 DNS 设置）」属正常，权威 NS 能查到记录后点一次「检查 DNS 记录」，通常几十秒到几分钟变「活动」。

## 访问统计（Cloudflare Web Analytics）

免费、无 Cookie、不采集个人标识。本站域名是外部 CNAME，不属于 Cloudflare 的 zone，所以只能走**手动 JS 片段**，不能靠面板自动注入。

| 项 | 值 |
|---|---|
| 面板位置 | 账号 → Web Analytics → 站点 `loci.uproject.cn` |
| token | `data/site.json` → `analytics.token`（唯一配置点） |
| 注入方式 | `build.js` 给每页 `</body>` 前挂 `<script type="module" src=".../beacon.min.js">`；token 为空则整段不出现 |
| CSP | `site/_headers` 的 `script-src` 必须放行 `https://static.cloudflareinsights.com`，`connect-src` 必须放行 `https://cloudflareinsights.com`，否则脚本被拦或数据发不出去 |
| 自检 | `check.js` 第 12 组：每页有脚本、token 与 site.json 一致、位置在 `</body>` 前、CSP 已放行；反例（有 token 没挂脚本 / 改了 CSP）都会构建失败 |

换域或新建站点时，去面板加一条新主机名拿新 token，改这一处再 `./build.sh`。

## 待办

- [x] 确定域名并绑定到 Pages 项目（`loci.uproject.cn` → CNAME `locilab.pages.dev`，已 Active）
- [x] 生成 `assets/og/home.png` 分享图并加回 og:image（1200×630，check 会校尺寸与引用）
- [ ] 工具路线：palace-planner ✅ → major-system（数字转图像编码）→ peg-list（1-100 数字桩）
      → review-schedule（间隔复习日历）→ palace-builder（房间→站点清单，可打印）
- [x] 接入 Cloudflare Web Analytics 并补隐私页统计说明（token 在 `data/site.json` → `analytics.token`）
