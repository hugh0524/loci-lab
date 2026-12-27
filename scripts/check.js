#!/usr/bin/env node
/* ------------------------------------------------------------------
   scripts/check.js — 构建链最后一步，只读 dist/ 与 data/，不通过就 exit 1。

   所有计数都按数据源现算，不在脚本里写死页数。失败信息必须指出
   具体文件与期望值，否则修起来还得再查一遍。
   ------------------------------------------------------------------ */
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const DIST = path.join(ROOT, "dist");

const site = JSON.parse(fs.readFileSync(path.join(ROOT, "data/site.json"), "utf8"));
const tools = JSON.parse(fs.readFileSync(path.join(ROOT, "data/tools.json"), "utf8"));
const guides = fs.readdirSync(path.join(ROOT, "data/guides"))
  .filter((name) => name.endsWith(".json"))
  .map((name) => JSON.parse(fs.readFileSync(path.join(ROOT, "data/guides", name), "utf8")));

const LANGS = site.languages;
const DEFAULT = site.defaultLang;
const ORIGIN = site.origin.replace(/\/$/, "");

const PAGES = [
  { out: "index.html", url: "/" },
  { out: "privacy.html", url: "/privacy" },
  ...tools.map((t) => ({ out: t.file, url: t.url })),
  ...guides.map((guide) => ({ out: `guides/${guide.slug}.html`, url: `/guides/${guide.slug}` }))
];

const errors = [];
function fail(msg) {
  errors.push(msg);
}

function outFile(lang, out) {
  const prefix = (site.langPrefix[lang] || "").replace(/\/$/, "");
  return prefix ? path.join(DIST, prefix, out) : path.join(DIST, out);
}

function langPath(lang, url) {
  const prefix = site.langPrefix[lang] || "";
  const bare = url.replace(/^\//, "");
  return bare ? "/" + prefix + bare : "/" + prefix;
}

function allHtml(dir, acc = []) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) allHtml(p, acc);
    else if (name.endsWith(".html")) acc.push(p);
  }
  return acc;
}

/* ---------- 1. 页面存在 ---------- */
for (const page of PAGES) {
  for (const lang of LANGS) {
    const f = outFile(lang, page.out);
    if (!fs.existsSync(f)) fail(`缺少页面：${path.relative(ROOT, f)}（${lang} / ${page.url}）`);
  }
}
if (!fs.existsSync(path.join(DIST, "404.html"))) fail("缺少 dist/404.html");
if (!fs.existsSync(path.join(DIST, "sitemap.xml"))) fail("缺少 dist/sitemap.xml");
if (!fs.existsSync(path.join(DIST, "styles.css"))) fail("缺少 dist/styles.css");

/* ---------- 2. 逐页检查 ---------- */
const htmls = allHtml(DIST);
for (const f of htmls) {
  const rel = path.relative(ROOT, f);
  const html = fs.readFileSync(f, "utf8");
  /* 404 是 noindex 的单页（Cloudflare Pages 只认根目录一个 404.html），
     不参与 canonical / hreflang 检查，其余照查。 */
  const is404 = path.basename(f) === "404.html";

  if (html.includes("{{")) {
    const m = html.match(/\{\{[^}]*\}\}/);
    fail(`未替换的占位符：${rel} 中残留 ${m ? m[0] : "{{"}`);
  }

  if (/[ \t]+$/m.test(html)) {
    fail(`${rel} 存在行尾空白`);
  }

  const h1 = (html.match(/<h1[\s>]/g) || []).length;
  if (h1 !== 1) fail(`${rel} 的 <h1> 数量应为 1，实际 ${h1}`);

  const title = (html.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || "";
  if (title.trim().length < 12) fail(`${rel} 的 <title> 过短（${title.trim().length} 字符）`);

  const desc = (html.match(/<meta name="description" content="([^"]*)"/) || [])[1] || "";
  if (desc.trim().length < 40) fail(`${rel} 的 meta description 过短（${desc.trim().length} 字符）`);

  if (is404) continue;

  const canonical = (html.match(/<link rel="canonical" href="([^"]*)"/) || [])[1] || "";
  if (!canonical) fail(`${rel} 缺少 canonical`);

  for (const h of ["en", "zh-Hans", "es", "x-default"]) {
    if (!html.includes(`hreflang="${h}"`)) fail(`${rel} 缺少 hreflang="${h}"`);
  }
}

/* ---------- 3. canonical 与文件位置对应 ---------- */
for (const page of PAGES) {
  for (const lang of LANGS) {
    const f = outFile(lang, page.out);
    if (!fs.existsSync(f)) continue;
    const html = fs.readFileSync(f, "utf8");
    const want = ORIGIN + langPath(lang, page.url);
    if (!html.includes(`<link rel="canonical" href="${want}"`)) {
      fail(`${path.relative(ROOT, f)} 的 canonical 应为 ${want}`);
    }
  }
}

/* ---------- 4. sitemap ---------- */
const sm = fs.readFileSync(path.join(DIST, "sitemap.xml"), "utf8");
const locs = [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
const wantUrls = PAGES.length * LANGS.length;
if (locs.length !== wantUrls) {
  fail(`sitemap 应有 ${wantUrls} 条 <url>（${PAGES.length} 页 × ${LANGS.length} 语言），实际 ${locs.length}`);
}
for (const loc of locs) {
  if (!loc.startsWith(ORIGIN + "/")) {
    fail(`sitemap 的 loc 不以站点 origin 开头：${loc}`);
    continue;
  }
  const rel = loc.slice(ORIGIN.length + 1);
  const file = rel.endsWith("/") || rel === ""
    ? path.join(DIST, rel, "index.html")
    : path.join(DIST, rel + ".html");
  if (!fs.existsSync(file)) fail(`sitemap 指向的文件不存在：${loc} → ${path.relative(ROOT, file)}`);
}

/* ---------- 5. robots / headers ---------- */
const robots = fs.readFileSync(path.join(DIST, "robots.txt"), "utf8");
if (!robots.includes(`Sitemap: ${ORIGIN}/sitemap.xml`)) {
  fail(`robots.txt 应包含 "Sitemap: ${ORIGIN}/sitemap.xml"`);
}
const headers = fs.readFileSync(path.join(DIST, "_headers"), "utf8");
for (const h of ["Content-Security-Policy", "X-Content-Type-Options", "Strict-Transport-Security"]) {
  if (!headers.includes(h)) fail(`_headers 缺少 ${h}`);
}

/* ---------- 6. 首页卡片数 = 工具数 / 占位卡数 × 语言数 ---------- */
const planned = JSON.parse(fs.readFileSync(path.join(ROOT, "data/planned.json"), "utf8"));
for (const lang of LANGS) {
  const f = outFile(lang, "index.html");
  if (!fs.existsSync(f)) continue;
  const html = fs.readFileSync(f, "utf8");
  const cards = (html.match(/class="card"/g) || []).length;
  if (cards !== tools.length) {
    fail(`${path.relative(ROOT, f)} 的正式卡片数应为 ${tools.length}（tools.json 条目数），实际 ${cards}`);
  }
  const soon = (html.match(/class="card card-soon"/g) || []).length;
  if (soon !== planned.length) {
    fail(`${path.relative(ROOT, f)} 的路线图卡片数应为 ${planned.length}（planned.json 条目数），实际 ${soon}`);
  }
  const guideCards = (html.match(/class="card guide-card"/g) || []).length;
  if (guideCards !== guides.length) {
    fail(`${path.relative(ROOT, f)} 的指南卡片数应为 ${guides.length}（data/guides 条目数），实际 ${guideCards}`);
  }
}

/* ---------- 7. 每个工具页要有 WebApplication 结构化数据 ---------- */
for (const tool of tools) {
  for (const lang of LANGS) {
    const f = outFile(lang, tool.file);
    if (!fs.existsSync(f)) continue;
    const html = fs.readFileSync(f, "utf8");
    if (!html.includes('"@type": "WebApplication"')) {
      fail(`${path.relative(ROOT, f)} 缺少 WebApplication JSON-LD`);
    }
  }
}

/* ---------- 7b. 每篇指南要有 Article / FAQ 结构化数据 ---------- */
for (const guide of guides) {
  for (const lang of LANGS) {
    const f = outFile(lang, `guides/${guide.slug}.html`);
    if (!fs.existsSync(f)) continue;
    const html = fs.readFileSync(f, "utf8");
    const schemas = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
      .map((match) => {
        try { return JSON.parse(match[1]); } catch { return null; }
      })
      .filter(Boolean);
    if (!schemas.some((schema) => schema["@type"] === "Article")) {
      fail(`${path.relative(ROOT, f)} 缺少 Article JSON-LD`);
    }
    if (!schemas.some((schema) => schema["@type"] === "FAQPage")) {
      fail(`${path.relative(ROOT, f)} 缺少 FAQPage JSON-LD`);
    }
    if (!html.includes(`<time datetime="${guide.updated}">`)) {
      fail(`${path.relative(ROOT, f)} 缺少更新日期或日期与 data/guides 不一致`);
    }
  }
}

/* ---------- 7c. 中文指南都要有小程序码，编码表只能少量预览 ---------- */
const previewLimits = {
  "number-code-table-preview": 10,
  "letter-code-table-preview": 6
};
for (const guide of guides) {
  const zhHtml = fs.readFileSync(outFile("zh", `guides/${guide.slug}.html`), "utf8");
  if ((zhHtml.match(/class="mini-cta"/g) || []).length !== 1) {
    fail(`中文指南 ${guide.slug} 应有且仅有一个小程序 CTA`);
  }
  if (!zhHtml.includes('class="mini-cta-qr"')) {
    fail(`中文指南 ${guide.slug} 的小程序 CTA 缺少二维码图片`);
  }
  for (const lang of LANGS.filter((item) => item !== "zh")) {
    const html = fs.readFileSync(outFile(lang, `guides/${guide.slug}.html`), "utf8");
    if (html.includes('class="mini-cta"')) {
      fail(`${lang} 指南 ${guide.slug} 不应渲染微信小程序 CTA`);
    }
  }
  const previewLimit = previewLimits[guide.slug];
  if (previewLimit) {
    for (const lang of LANGS) {
      const table = guide[lang].body.find((block) => block.type === "table");
      if (!table || !Array.isArray(table.rows)) {
        fail(`${guide.slug} 的 ${lang} 预览页缺少编码表`);
      } else if (table.rows.length > previewLimit) {
        fail(`${guide.slug} 的 ${lang} 编码预览最多展示 ${previewLimit} 行，实际 ${table.rows.length} 行；完整内容应引导到小程序`);
      }
    }
  }
}

/* ---------- 8. dist 不得包含源文件 ---------- */
const forbidden = ["scripts", "data", "site", "README.md", "build.sh", "package.json", ".gitignore"];
for (const name of forbidden) {
  if (fs.existsSync(path.join(DIST, name))) fail(`dist/ 里不应出现源文件或目录：${name}`);
}

/* ---------- 9. 内部链接可达 ---------- */
for (const f of htmls) {
  const html = fs.readFileSync(f, "utf8");
  const rel = path.relative(ROOT, f);
  const hrefs = [...html.matchAll(/href="(\/[^"#?]*)"/g)].map((m) => m[1]);
  for (const href of hrefs) {
    if (href.startsWith("//")) continue;
    const relPath = href.replace(/^\//, "");
    const candidates = relPath === ""
      ? [path.join(DIST, "index.html")]
      : [
          path.join(DIST, relPath),
          path.join(DIST, relPath + ".html"),
          path.join(DIST, relPath, "index.html")
        ];
    if (!candidates.some((c) => fs.existsSync(c))) {
      fail(`${rel} 里的内部链接指向不存在的文件：${href}`);
    }
  }
}

/* ---------- 10. README 计数与实际一致 ---------- */
const readmePath = path.join(ROOT, "README.md");
if (fs.existsSync(readmePath)) {
  const readme = fs.readFileSync(readmePath, "utf8");
  const m = readme.match(/当前工具数：(\d+)/);
  if (!m) {
    fail('README.md 缺少「当前工具数：N」一行，check 无法核对计数');
  } else if (Number(m[1]) !== tools.length) {
    fail(`README.md 的「当前工具数：${m[1]}」应为「当前工具数：${tools.length}」`);
  }
  const guideCount = readme.match(/当前指南数：(\d+)/);
  if (!guideCount) {
    fail('README.md 缺少「当前指南数：N」一行，check 无法核对计数');
  } else if (Number(guideCount[1]) !== guides.length) {
    fail(`README.md 的「当前指南数：${guideCount[1]}」应为「当前指南数：${guides.length}」`);
  }
}

/* ---------- 11. og 分享图：文件在、尺寸对、页面引用指向它 ---------- */
const ogUrl = ORIGIN + site.ogImage;
const ogFile = path.join(DIST, site.ogImage.replace(/^\//, ""));
if (!fs.existsSync(ogFile)) {
  fail(`缺少 og 分享图：dist${site.ogImage}（改图后要重跑 ./build.sh）`);
} else {
  const buf = fs.readFileSync(ogFile);
  const isPng = buf.length > 24 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  if (!isPng) fail(`og 分享图不是 PNG：dist${site.ogImage}`);
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  if (w !== 1200 || h !== 630) fail(`og 分享图应为 1200×630，实际 ${w}×${h}`);
}
for (const f of htmls) {
  const rel = path.relative(ROOT, f);
  if (path.basename(f) === "404.html") continue;
  const html = fs.readFileSync(f, "utf8");
  if (!html.includes(`content="${ogUrl}"`)) {
    fail(`${rel} 的 og:image / twitter:image 应指向 ${ogUrl}`);
  }
  if (!html.includes('name="twitter:image"')) fail(`${rel} 缺少 twitter:image`);
}

/* ---------- 12. 访问统计：片段在、token 对、CSP 放行 ---------- */
const analyticsToken = (site.analytics && site.analytics.token) || "";
for (const f of htmls) {
  const rel = path.relative(ROOT, f);
  const html = fs.readFileSync(f, "utf8");
  if (!analyticsToken) {
    if (html.includes("beacon.min.js")) fail(`${rel} 出现了统计脚本，但 site.json 没有 analytics.token`);
    continue;
  }
  if (!html.includes("https://static.cloudflareinsights.com/beacon.min.js")) {
    fail(`${rel} 缺少 Cloudflare Web Analytics 脚本（site.json 有 token，页面却没挂）`);
    continue;
  }
  if (!html.includes(`"token":"${analyticsToken}"`)) {
    fail(`${rel} 的统计 token 与 site.json 的 analytics.token 不一致`);
  }
  /* 挂了脚本就必须在 </script> 之后、</body> 之前，别跑进 head 阻塞渲染 */
  if (html.indexOf("beacon.min.js") > html.indexOf("</body>")) {
    fail(`${rel} 的统计脚本位置不在 </body> 之前`);
  }
}
if (analyticsToken) {
  const csp = (headers.match(/Content-Security-Policy:([^\n]*)/) || [])[1] || "";
  const scriptSrc = (csp.match(/script-src([^;]*)/) || [])[1] || "";
  const connectSrc = (csp.match(/connect-src([^;]*)/) || [])[1] || "";
  if (!scriptSrc.includes("https://static.cloudflareinsights.com")) {
    fail("_headers 的 CSP script-src 未放行 https://static.cloudflareinsights.com，统计脚本会被拦");
  }
  if (!connectSrc.includes("https://cloudflareinsights.com")) {
    fail("_headers 的 CSP connect-src 未放行 https://cloudflareinsights.com，统计数据发不出去");
  }
}

/* ---------- 13. Search Console 验证标记 ---------- */
const gscToken = (site.verification && site.verification.google) || "";
if (gscToken) {
  const tag = `<meta name="google-site-verification" content="${gscToken}" />`;
  for (const f of htmls) {
    const rel = path.relative(ROOT, f);
    const html = fs.readFileSync(f, "utf8");
    if (!html.includes(tag)) fail(`${rel} 缺 google-site-verification 标记，或 token 与 site.json 不一致`);
    if (html.indexOf("google-site-verification") > html.indexOf("</head>")) {
      fail(`${rel} 的验证标记不在 </head> 内，Google 会读不到`);
    }
  }
} else if (htmls.some((f) => fs.readFileSync(f, "utf8").includes("google-site-verification"))) {
  fail("页面里有 google-site-verification，但 site.json 没有 verification.google");
}

/* ---------- 结果 ---------- */
if (errors.length) {
  console.error(`\ncheck: ${errors.length} 项不通过\n`);
  for (const e of errors) console.error("  ✗ " + e);
  console.error("");
  process.exit(1);
}

console.log(
  `check: ok — ${htmls.length} 个 HTML，${PAGES.length} 页 × ${LANGS.length} 语言，sitemap ${locs.length} 条`
);
