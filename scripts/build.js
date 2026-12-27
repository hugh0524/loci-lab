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
const cta = JSON.parse(fs.readFileSync(path.join(ROOT, "data/cta.json"), "utf8"));
const GUIDES_DIR = path.join(ROOT, "data/guides");
const guides = fs.readdirSync(GUIDES_DIR)
  .filter((name) => name.endsWith(".json"))
  .map((name) => JSON.parse(fs.readFileSync(path.join(GUIDES_DIR, name), "utf8")))
  .sort((a, b) => a.order - b.order);
const guideBySlug = new Map(guides.map((guide) => [guide.slug, guide]));

const LANGS = site.languages;
const CTA_LOCALES = cta.enabledLocales || LANGS;
const DEFAULT = site.defaultLang;
const ORIGIN = site.origin.replace(/\/$/, "");
const YEAR = String(new Date().getFullYear());
const TODAY = new Date().toISOString().slice(0, 10);

const PAGES = [
  { src: "index.html", out: "index.html", url: "/", isHome: true },
  { src: "privacy.html", out: "privacy.html", url: "/privacy" },
  ...tools.map((t) => ({ src: t.file, out: t.file, url: t.url, tool: t })),
  ...guides.map((guide) => ({
    src: "guide.html",
    out: `guides/${guide.slug}.html`,
    url: `/guides/${guide.slug}`,
    guide,
    updated: guide.updated
  }))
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
    const preview = tool.slug === "palace-planner"
      ? `<div class="tool-preview" aria-hidden="true"><span>ceil(50 / 16)</span><strong>4 <small>${esc(t(lang, "planner.unitRooms"))}</small></strong><em>4 × 16 = 64</em></div>`
      : "";
    return [
      `<a class="card" href="${langPath(lang, tool.url)}">`,
      `<div class="tags">${tags}</div>`,
      `<h3>${esc(meta.title)}</h3>`,
      `<p>${esc(meta.excerpt)}</p>`,
      preview,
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

function guidesHtml(lang) {
  const videoGuides = guides.filter((guide) =>
    (guide[lang].body || []).some((block) => block.type === "video")
  );
  const featured = videoGuides.slice(-2).reverse();
  const featuredSlugs = new Set(featured.map((guide) => guide.slug));

  const videoCards = featured.map((guide) => {
    const meta = guide[lang];
    const cluster = t(lang, `cluster.${guide.cluster}`);
    const video = meta.body.find((block) => block.type === "video");
    return [
      `<a class="card guide-card" data-cluster="${esc(guide.cluster)}" href="${langPath(lang, `/guides/${guide.slug}`)}">`,
      `<div class="guide-thumb"><img src="${esc(video.poster)}" alt="" width="1600" height="900" loading="lazy"><span class="thumb-play" aria-hidden="true">▶</span></div>`,
      `<div class="video-guide-content">`,
      `<div class="tags"><span class="tag">${esc(cluster)}</span></div>`,
      `<h4>${esc(meta.h1)}</h4>`,
      `<p>${esc(meta.lede)}</p>`,
      `<div class="meta"><span>${esc(t(lang, "common.updated"))} ${esc(guide.updated)}</span><span>${esc(t(lang, "home.guidesCta"))} →</span></div>`,
      `</div>`,
      `</a>`
    ].join("");
  }).join("\n");

  const clusters = [...new Set(guides.map((guide) => guide.cluster))];
  const chips = clusters.map((cluster) =>
    `<a href="#guide-group-${esc(cluster)}" data-cluster="${esc(cluster)}">${esc(t(lang, `cluster.${cluster}`))}</a>`
  ).join("");

  const groups = clusters.map((cluster) => {
    const rows = guides.filter((guide) => guide.cluster === cluster && !featuredSlugs.has(guide.slug));
    if (!rows.length) return "";
    const links = rows.map((guide) => {
      const meta = guide[lang];
      return `<a class="card guide-card" data-row="compact" data-cluster="${esc(cluster)}" href="${langPath(lang, `/guides/${guide.slug}`)}">
        <span class="guide-row-num">${String(guide.order).padStart(2, "0")}</span>
        <span class="guide-row-copy"><h4>${esc(meta.h1)}</h4><p>${esc(meta.lede)}</p></span>
        <span class="guide-row-arrow" aria-hidden="true">→</span>
      </a>`;
    }).join("");
    return `<section class="guide-group" id="guide-group-${esc(cluster)}" data-cluster="${esc(cluster)}">
      <div class="guide-group-head"><h3>${esc(t(lang, `cluster.${cluster}`))}</h3><span aria-hidden="true">↘</span></div>
      <div class="guide-group-list">${links}</div>
    </section>`;
  }).join("");

  return `<nav class="cluster-chips" aria-label="${esc(t(lang, "home.clusterNavAria"))}">${chips}</nav>
    <section class="video-guide-block">
      <div class="guide-subhead"><h3>${esc(t(lang, "home.videoGuidesH"))}</h3></div>
      <div class="video-guide-grid">${videoCards}</div>
    </section>
    <div class="guide-subhead guide-library-head"><h3>${esc(t(lang, "home.browseH"))}</h3></div>
    <div class="guide-groups">${groups}</div>`;
}

function featuredGuideHtml(lang) {
  const featured = [...guides].reverse().find((guide) =>
    (guide[lang].body || []).some((block) => block.type === "video")
  );
  if (!featured) return "";
  const meta = featured[lang];
  const video = meta.body.find((block) => block.type === "video");
  return `<a class="hero-featured" href="${langPath(lang, `/guides/${featured.slug}`)}">
    <div class="featured-shot">
      <img src="${esc(video.poster)}" alt="" width="1600" height="900" fetchpriority="high">
      <span class="featured-play" aria-hidden="true">▶</span>
    </div>
    <div class="featured-caption">
      <span class="kicker">${esc(t(lang, "home.featured"))}</span>
      <h2>${esc(meta.h1)}</h2>
      <span class="featured-link">${esc(t(lang, "home.guidesCta"))} →</span>
    </div>
  </a>`;
}

/* ---------- 指南正文 ---------- */

function inlineHtml(text, lang) {
  let html = esc(text);
  html = html.replace(
    /\[([^\]]+)\]\((guide:[a-z0-9-]+|tool:[a-z0-9-]+|https:\/\/[^)\s]+)\)/g,
    (_, label, target) => {
      let href;
      let external = false;
      if (target.startsWith("guide:")) {
        const slug = target.slice(6);
        if (!guideBySlug.has(slug)) throw new Error(`指南内链指向不存在的 guide:${slug}`);
        href = langPath(lang, `/guides/${slug}`);
      } else if (target.startsWith("tool:")) {
        const slug = target.slice(5);
        const tool = tools.find((item) => item.slug === slug);
        if (!tool) throw new Error(`指南内链指向不存在的 tool:${slug}`);
        href = langPath(lang, tool.url);
      } else {
        href = target;
        external = true;
      }
      const attrs = external ? ' target="_blank" rel="noopener noreferrer"' : "";
      return `<a href="${esc(href)}"${attrs}>${label}</a>`;
    }
  );
  return html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
}

function renderGuideBlocks(blocks, lang) {
  return blocks.map((block, index) => {
    if (block.type === "p") return `<p>${inlineHtml(block.text, lang)}</p>`;
    if (block.type === "h2") {
      return `<h2 id="section-${index + 1}">${inlineHtml(block.text, lang)}</h2>`;
    }
    if (block.type === "h3") return `<h3>${inlineHtml(block.text, lang)}</h3>`;
    if (block.type === "ul" || block.type === "ol") {
      const tag = block.type;
      const items = block.items.map((item) => `<li>${inlineHtml(item, lang)}</li>`).join("");
      return `<${tag}>${items}</${tag}>`;
    }
    if (block.type === "callout") {
      return `<aside class="callout"><p>${inlineHtml(block.text, lang)}</p></aside>`;
    }
    if (block.type === "cta") {
      const target = String(block.target || "");
      if (!cta.targets || !cta.targets[target]) {
        throw new Error(`指南 CTA block 指向不存在的 target：${target}`);
      }
      return ctaHtml(lang, target);
    }
    if (block.type === "table") {
      const head = block.headers.map((cell) => `<th scope="col">${inlineHtml(cell, lang)}</th>`).join("");
      const rows = block.rows.map((row) =>
        `<tr>${row.map((cell) => `<td>${inlineHtml(cell, lang)}</td>`).join("")}</tr>`
      ).join("");
      return `<div class="table-scroll"><table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
    }
    if (block.type === "video") {
      const src = String(block.src || "");
      const poster = String(block.poster || "");
      if (!/^\/assets\/[a-z0-9/_-]+\.mp4$/i.test(src)) {
        throw new Error(`视频 block 的 src 必须是 /assets/ 下的 mp4：${src}`);
      }
      if (!/^\/assets\/[a-z0-9/_-]+\.(?:jpe?g|png|webp)$/i.test(poster)) {
        throw new Error(`视频 block 的 poster 必须是 /assets/ 下的图片：${poster}`);
      }
      for (const asset of [src, poster]) {
        const file = path.join(SITE_DIR, asset.replace(/^\//, ""));
        if (!fs.existsSync(file)) throw new Error(`视频 block 引用的资源不存在：${asset}`);
      }
      const caption = block.caption
        ? `<figcaption>${inlineHtml(block.caption, lang)}</figcaption>`
        : "";
      return `<figure class="guide-video"><video controls preload="none" poster="${esc(poster)}">` +
        `<source src="${esc(src)}" type="video/mp4"></video>${caption}</figure>`;
    }
    throw new Error(`未知指南 block 类型：${block.type}`);
  }).join("\n");
}

function guideTocHtml(meta, lang) {
  const items = meta.body
    .map((block, index) => ({ block, index }))
    .filter(({ block }) => block.type === "h2");
  if (!items.length) return "";
  return `<nav class="guide-toc" aria-label="${esc(t(lang, "guide.toc"))}">
    <ol>${items.map(({ block, index }) =>
      `<li><a href="#section-${index + 1}">${esc(block.text)}</a></li>`
    ).join("")}</ol>
  </nav>`;
}

function guideFaqHtml(meta, lang) {
  if (!meta.faqs || !meta.faqs.length) return "";
  return `<section class="faq" id="faq">
    <h2>${esc(t(lang, "guide.faqH"))}</h2>
    ${meta.faqs.map((faq) => `<details>
      <summary>${inlineHtml(faq.q, lang)}</summary>
      <p>${inlineHtml(faq.a, lang)}</p>
    </details>`).join("")}
  </section>`;
}

function guideRelatedHtml(guide, lang) {
  if (!guide.related || !guide.related.length) return "";
  const cards = guide.related.map((slug) => {
    const related = guideBySlug.get(slug);
    if (!related) throw new Error(`${guide.slug} 的 related 指向不存在的指南：${slug}`);
    const meta = related[lang];
    return `<a class="card guide-card" href="${langPath(lang, `/guides/${slug}`)}">
      <div class="tags"><span class="tag">${esc(t(lang, `cluster.${related.cluster}`))}</span></div>
      <h3>${esc(meta.h1)}</h3>
      <p>${esc(meta.lede)}</p>
    </a>`;
  }).join("");
  return `<section class="related-guides">
    <h2>${esc(t(lang, "guide.relatedH"))}</h2>
    <div class="cards">${cards}</div>
  </section>`;
}

function guideToolHtml(guide, lang) {
  let toolCard = "";
  if (guide.tool) {
    const tool = tools.find((item) => item.slug === guide.tool);
    if (!tool) throw new Error(`${guide.slug} 指向不存在的工具：${guide.tool}`);
    const meta = tool[lang];
    toolCard = `<aside class="guide-tool">
      <p class="kicker">${esc(t(lang, "guide.freeTool"))}</p>
      <h2>${esc(meta.title)}</h2>
      <p>${esc(meta.excerpt)}</p>
      <a class="hero-cta" href="${langPath(lang, tool.url)}">${esc(t(lang, "guide.openTool"))} →</a>
    </aside>`;
  }
  const hasInlineCta = (guide[lang].body || []).some((block) => block.type === "cta");
  const ctaTarget = guide.ctaTarget || guide.tool || (cta.guideTargets || {})[guide.cluster] || "";
  const ctaBlock = !hasInlineCta && ctaTarget ? ctaHtml(lang, ctaTarget) : "";
  return `${toolCard}${ctaBlock}`;
}

function guideSchema(guide, meta, lang, page) {
  const url = langUrl(lang, page.url);
  const article = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: meta.h1,
    description: meta.description,
    image: ORIGIN + site.ogImage,
    datePublished: guide.updated,
    dateModified: guide.updated,
    mainEntityOfPage: url,
    author: { "@type": "Organization", name: "Loci Lab" },
    publisher: { "@type": "Organization", name: "Loci Lab" }
  };
  const faq = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: (meta.faqs || []).map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a }
    }))
  };
  const safeJson = (value) => JSON.stringify(value).replace(/</g, "\\u003c");
  return { article: safeJson(article), faq: safeJson(faq) };
}

/* ---------- 微信小程序 CTA ----------
   没有 URL Link / 小程序码时只显示真实的搜索路径，不渲染空链接或假二维码。 */
function ctaHtml(lang, targetKey) {
  const target = cta.targets && cta.targets[targetKey];
  if (!target) throw new Error(`cta.json 缺少目标：${targetKey}`);
  // 海外英文/西语页先做纯资源站，不出现微信码、深链或留资入口。
  if (!CTA_LOCALES.includes(lang)) return "";

  const name = esc(cta.miniProgramName);
  const translate = (key) => t(lang, key).replace(/\{name\}/g, name);
  const qrImage = target.qrImage || cta.qrImage || "";
  const urlLink = target.urlLink || cta.urlLink || "";
  const step2Key = target.step2Key || "cta.genericStep2";
  const step3Key = target.step3Key || "cta.step3";
  const titleKey = target.titleKey || "cta.title";
  const bodyKey = target.bodyKey || "cta.body";

  if (qrImage) {
    const qrPath = path.join(SITE_DIR, qrImage.replace(/^\//, ""));
    if (!fs.existsSync(qrPath)) throw new Error(`CTA 二维码不存在：${qrImage}`);
  }
  if (urlLink && !/^https:\/\//.test(urlLink)) {
    throw new Error(`CTA URL Link 必须是 https 地址：${targetKey}`);
  }

  const openLink = urlLink
    ? `<a class="mini-cta-open" href="${esc(urlLink)}" target="_blank" rel="noopener noreferrer">${translate("cta.open")} →</a>`
    : "";
  const qr = qrImage
    ? `<img class="mini-cta-qr" src="${esc(qrImage)}" width="156" height="156" loading="lazy" alt="${translate("cta.qrAlt")}" />`
    : "";

  return [
    `<aside class="mini-cta" data-cta-target="${esc(targetKey)}" data-cta-platform="${esc(cta.platform)}" data-mini-page="${esc(target.page)}">`,
    `<div class="mini-cta-copy">`,
    `<p class="kicker">${translate("cta.kicker")}</p>`,
    `<h2>${translate(titleKey)}</h2>`,
    `<p>${translate(bodyKey)}</p>`,
    openLink,
    `</div>`,
    `<div class="mini-cta-guide">`,
    qr,
    `<ol>`,
    `<li>${translate("cta.step1")}</li>`,
    `<li>${translate(step2Key)}</li>`,
    `<li>${translate(step3Key)}</li>`,
    `</ol>`,
    `</div>`,
    `</aside>`
  ].join("\n");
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
    html = html.replace(
      /<!-- guides:start -->[\s\S]*?<!-- guides:end -->/,
      `<!-- guides:start -->\n        ${guidesHtml(lang)}\n        <!-- guides:end -->`
    );
    html = html.replace(/<!-- hero:featured -->/, () => featuredGuideHtml(lang));
    html = html.replace(/^[ \t]*<!-- home:cta -->[ \t]*$/gm, () => {
      const ctaBlock = ctaHtml(lang, "palace-planner");
      return ctaBlock ? `<section class="section wrap home-cta">${ctaBlock}</section>` : "";
    });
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
    themeColor: site.themeColor,
    guidesHome: langPath(lang, "/") + "#guides",
    year: YEAR
  };

  for (const l of LANGS) {
    vars["cur." + l] = l === lang ? 'aria-current="true"' : "";
  }
  for (const tool of tools) {
    vars["tool." + tool.slug] = langPath(lang, tool.url);
  }

  if (page.guide) {
    const guide = page.guide;
    const meta = guide[lang];
    if (!meta) throw new Error(`${guide.slug} 缺少语言：${lang}`);
    const schema = guideSchema(guide, meta, lang, page);
    vars["guide.title"] = esc(meta.title);
    vars["guide.description"] = esc(meta.description);
    vars["guide.h1"] = esc(meta.h1);
    vars["guide.lede"] = esc(meta.lede);
    vars["guide.cluster"] = esc(t(lang, `cluster.${guide.cluster}`));
    vars["guide.clusterKey"] = esc(guide.cluster);
    vars["guide.updated"] = esc(guide.updated);
    vars["guide.articleSchema"] = schema.article;
    vars["guide.faqSchema"] = schema.faq;
    const slots = {
      toc: guideTocHtml(meta, lang),
      body: renderGuideBlocks(meta.body, lang),
      faq: guideFaqHtml(meta, lang),
      tool: guideToolHtml(guide, lang),
      related: guideRelatedHtml(guide, lang)
    };
    for (const [slot, value] of Object.entries(slots)) {
      // 空槽位也要吃掉整行缩进，否则会在产物里留下纯空白行。
      html = html.replace(
        new RegExp(`^[ \\t]*<!-- guide:${slot} -->[ \\t]*$`, "m"),
        () => value
      );
    }
  }

  // 连占位符所在行的缩进一起替换，避免关闭某语言 CTA 后留下行尾空白。
  html = html.replace(/^[ \t]*<!-- cta:([a-z0-9-]+) -->[ \t]*$/gm, (_, target) => ctaHtml(lang, target));

  /* {{t.key}} */
  html = html.replace(/\{\{t\.([a-zA-Z0-9_.-]+)\}\}/g, (_, key) => t(lang, key));

  /* {{var}} */
  html = html.replace(/\{\{([a-zA-Z0-9_.-]+)\}\}/g, (whole, key) => {
    if (Object.prototype.hasOwnProperty.call(vars, key)) return vars[key];
    return whole; /* 留给 check.js 报错 */
  });

  if (html.includes("<!-- cta:")) throw new Error(`${page.src} 有未替换的 CTA 占位符`);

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
          `    <lastmod>${page.updated || (page.tool && page.tool.updated) || TODAY}</lastmod>`,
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
