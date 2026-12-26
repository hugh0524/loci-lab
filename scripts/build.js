#!/usr/bin/env node
/* ------------------------------------------------------------------
   scripts/build.js — 把 site/ 下的源页面渲染成三语静态站，产物收进 dist/。

   规则：
   - site/ 里只有英文源页面，文本写成 {{t.<key>}}，键在 data/i18n.json；
   - 每个页面按 data/site.json 的 languages 生成 en / zh / es 三份；
   - 首页的工具卡片由 data/tools.json 生成，注入 <!-- cards:start --> 之间；
   - 输出 URL 不带 .html（Cloudflare Pages 的 HTML 处理会把 /x.html 308 到 /x，
     所以 canonical 与 sitemap 都用无扩展形式）。

   任何未替换的占位符、缺失的词典键都会在 check.js 里报错，构建失败。
   ------------------------------------------------------------------ */
"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = path.resolve(__dirname, "..");
const SITE_DIR = path.join(ROOT, "site");
const DIST = path.join(ROOT, "dist");

const site = JSON.parse(fs.readFileSync(path.join(ROOT, "data/site.json"), "utf8"));
const tools = JSON.parse(fs.readFileSync(path.join(ROOT, "data/tools.json"), "utf8"));
const planned = JSON.parse(fs.readFileSync(path.join(ROOT, "data/planned.json"), "utf8"));
const dict = JSON.parse(fs.readFileSync(path.join(ROOT, "data/i18n.json"), "utf8"));

const LANGS = site.languages;
const DEFAULT = site.defaultLang;
const ORIGIN = site.origin.replace(/\/$/, "");
const YEAR = String(new Date().getFullYear());
const TODAY = new Date().toISOString().slice(0, 10);

const PAGES = [
  { src: "index.html", out: "index.html", url: "/", isHome: true },
  { src: "privacy.html", out: "privacy.html", url: "/privacy" },
  ...tools.map((t) => ({ src: t.file, out: t.file, url: t.url, tool: t }))
];

/* 404 只有一份（Cloudflare Pages 只认根目录的 404.html） */
const SINGLE_PAGES = [{ src: "404.html", out: "404.html" }];

/* ---------- helpers ---------- */

function langPath(lang, url) {
  const prefix = site.langPrefix[lang] || "";
  const bare = url.replace(/^\//, "");
  if (!bare) return "/" + prefix;
  return "/" + prefix + bare;
}

function langUrl(lang, url) {
  return ORIGIN + langPath(lang, url);
}

function outFile(lang, out) {
  const prefix = (site.langPrefix[lang] || "").replace(/\/$/, "");
  const dir = prefix ? path.join(DIST, prefix) : DIST;
  return path.join(dir, out);
}

function readCss() {
  const css = fs.readFileSync(path.join(SITE_DIR, "styles.css"), "utf8");
  return { css, hash: crypto.createHash("sha256").update(css).digest("hex").slice(0, 8) };
}

function esc(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function t(lang, key) {
  const v = dict[lang] && dict[lang][key];
  if (v === undefined) {
    throw new Error(`i18n 缺少键：${lang}.${key}`);
  }
  return v;
}

/* ---------- tool cards (home) ---------- */

function cardsHtml(lang) {
  const live = tools.map((tool) => {
    const meta = tool[lang] || tool[DEFAULT];
    const tags = (meta.tags || [])
      .map((x) => `<span class="tag">${esc(x)}</span>`)
      .join("");
    return [
      `<a class="card" href="${langPath(lang, tool.url)}">`,
      `<div class="tags">${tags}</div>`,
      `<h3>${esc(meta.title)}</h3>`,
      `<p>${esc(meta.excerpt)}</p>`,
      `<div class="meta"><span>${esc(t(lang, "common.updated"))} ${esc(tool.updated)}</span><span>${esc(t(lang, "common.openTool"))} →</span></div>`,
      `</a>`
    ].join("");
  });

  /* 路线图占位卡：让首页在只有一两个工具时不空，也把后续方向说清楚 */
  const soon = planned.map((item) => {
    const meta = item[lang] || item[DEFAULT];
    return [
      `<div class="card card-soon">`,
      `<div class="tags"><span class="tag tag-soon">${esc(t(lang, "common.soon"))}</span></div>`,
      `<h3>${esc(meta.title)}</h3>`,
      `<p>${esc(meta.excerpt)}</p>`,
      `</div>`
    ].join("");
  });

  return live.concat(soon).join("\n        ");
}

/* ---------- Cloudflare Web Analytics ----------
   只在本站域名下上报，不注入到别处；token 为空则整段不出现（本地开发不放）。
   放在 </body> 前，defer/module 都不阻塞首屏。 */
const ANALYTICS_TOKEN = (site.analytics && site.analytics.token) || "";

function analyticsSnippet() {
  if (!ANALYTICS_TOKEN) return "";
  return [
    "<!-- Cloudflare Web Analytics -->",
    `<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token":"${ANALYTICS_TOKEN}"}'></script>`,
    "<!-- End Cloudflare Web Analytics -->"
  ].join("\n");
}

/* ---------- Search Console 所有权验证 ----------
   Google 只查首页，但全站统一注入，避免以后某页被当成入口时失效。
   验证通过后不要删——删掉会掉验证。 */
const GSC_TOKEN = (site.verification && site.verification.google) || "";

function verificationMeta() {
  if (!GSC_TOKEN) return "";
  return `<meta name="google-site-verification" content="${GSC_TOKEN}" />`;
}

/* ---------- render one page in one language ---------- */


function render(srcHtml, lang, page) {
  let html = srcHtml;

  /* 首页卡片 */
  if (page.isHome) {
    html = html.replace(
      /<!-- cards:start -->[\s\S]*?<!-- cards:end -->/,
      `<!-- cards:start -->\n        ${cardsHtml(lang)}\n        <!-- cards:end -->`
    );
  }

  const vars = {
    lang: site.htmlLang[lang],
    canonical: langUrl(lang, page.url),
    "alt.en": langUrl("en", page.url),
    "alt.zh": langUrl("zh", page.url),
    "alt.es": langUrl("es", page.url),
    "alt.x": langUrl(DEFAULT, page.url),
    home: langPath(lang, "/"),
    privacy: langPath(lang, "/privacy"),
    "switch.en": langPath("en", page.url),
    "switch.zh": langPath("zh", page.url),
    "switch.es": langPath("es", page.url),
    ogImage: ORIGIN + site.ogImage,
    year: YEAR
  };

  for (const l of LANGS) {
    vars["cur." + l] = l === lang ? 'aria-current="true"' : "";
  }
  for (const tool of tools) {
    vars["tool." + tool.slug] = langPath(lang, tool.url);
  }

  /* {{t.key}} */
  html = html.replace(/\{\{t\.([a-zA-Z0-9_.-]+)\}\}/g, (_, key) => t(lang, key));

  /* {{var}} */
  html = html.replace(/\{\{([a-zA-Z0-9_.-]+)\}\}/g, (whole, key) => {
    if (Object.prototype.hasOwnProperty.call(vars, key)) return vars[key];
    return whole; /* 留给 check.js 报错 */
  });

  /* Search Console 验证标记：进 </head> 前 */
  const vmeta = verificationMeta();
  if (vmeta) {
    if (!html.includes("</head>")) throw new Error(`${page.src} 缺少 </head>，验证标记无处注入`);
    html = html.replace("</head>", vmeta + "\n</head>");
  }

  /* 统计脚本：所有页面（含 404）统一挂在 </body> 前 */
  const snippet = analyticsSnippet();
  if (snippet) {
    if (!html.includes("</body>")) throw new Error(`${page.src} 缺少 </body>，统计脚本无处注入`);
    html = html.replace("</body>", snippet + "\n</body>");
  }

  return html;
}

/* ---------- sitemap ---------- */

function sitemapXml() {
  const rows = [];
  for (const page of PAGES) {
    for (const lang of LANGS) {
      const loc = langUrl(lang, page.url);
      const alts = LANGS.map(
        (l) =>
          `    <xhtml:link rel="alternate" hreflang="${site.hreflang[l]}" href="${langUrl(l, page.url)}"/>`
      );
      alts.push(
        `    <xhtml:link rel="alternate" hreflang="x-default" href="${langUrl(DEFAULT, page.url)}"/>`
      );
      rows.push(
        [
          "  <url>",
          `    <loc>${loc}</loc>`,
          `    <lastmod>${page.tool ? page.tool.updated : TODAY}</lastmod>`,
          ...alts,
          "  </url>"
        ].join("\n")
      );
    }
  }
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"',
    '        xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...rows,
    "</urlset>",
    ""
  ].join("\n");
}

/* ---------- main ---------- */

function main() {
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(DIST, { recursive: true });

  const { css, hash } = readCss();
  fs.writeFileSync(path.join(DIST, "styles.css"), css);

  let written = 0;

  for (const page of PAGES) {
    const srcHtml = fs.readFileSync(path.join(SITE_DIR, page.src), "utf8");
    for (const lang of LANGS) {
      const html = render(srcHtml, lang, page).replace(/\{\{csshash\}\}/g, hash);
      const dest = outFile(lang, page.out);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, html);
      written++;
    }
  }

  for (const page of SINGLE_PAGES) {
    const srcHtml = fs.readFileSync(path.join(SITE_DIR, page.src), "utf8");
    const html = render(srcHtml, DEFAULT, { url: "/" }).replace(/\{\{csshash\}\}/g, hash);
    fs.writeFileSync(path.join(DIST, page.out), html);
    written++;
  }

  /* 静态文件 */
  for (const name of ["_headers", "_redirects"]) {
    fs.copyFileSync(path.join(SITE_DIR, name), path.join(DIST, name));
  }

  /* robots.txt 里的 sitemap 地址跟着 origin 走，换域名时不用手改 */
  fs.writeFileSync(
    path.join(DIST, "robots.txt"),
    fs.readFileSync(path.join(SITE_DIR, "robots.txt"), "utf8").replace(/\{\{origin\}\}/g, ORIGIN)
  );

  /* 静态资源（og 分享图等） */
  const ASSETS = path.join(SITE_DIR, "assets");
  if (fs.existsSync(ASSETS)) {
    fs.cpSync(ASSETS, path.join(DIST, "assets"), { recursive: true });
  }

  fs.writeFileSync(path.join(DIST, "sitemap.xml"), sitemapXml());

  console.log(`build: ${written} 个页面 → dist/（${LANGS.join(" / ")}，css ${hash}）`);
}

main();
