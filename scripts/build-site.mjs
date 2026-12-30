#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const CONTENT_DIR = path.join(ROOT_DIR, "content");
const ARTICLES_DIR = path.join(CONTENT_DIR, "articles");
const DIST_DIR = path.join(ROOT_DIR, "dist");

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function parseScalar(raw) {
  const value = raw.trim();
  if (value === "true") return true;
  if (value === "false") return false;
  if (/^-?\d+$/.test(value)) return Number(value);
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }
  if (value.startsWith("[") && value.endsWith("]")) {
    try {
      return JSON.parse(value);
    } catch {
      return [];
    }
  }
  return value;
}

function parseFrontmatter(rawText) {
  const match = rawText.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    throw new Error("Frontmatter block (---) not found");
  }
  const [, yamlBlock, body] = match;
  const meta = {};
  const lines = yamlBlock.split(/\r?\n/);
  let currentListKey = null;
  let currentObject = null;

  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith("#")) continue;

    if (currentListKey && /^\s+-\s+/.test(line)) {
      const itemContent = line.replace(/^\s+-\s+/, "");
      const kv = itemContent.match(/^([A-Za-z0-9_]+):\s*(.*)$/);
      if (kv) {
        currentObject = { [kv[1]]: parseScalar(kv[2]) };
        meta[currentListKey].push(currentObject);
      } else {
        meta[currentListKey].push(parseScalar(itemContent));
        currentObject = null;
      }
      continue;
    }

    if (currentListKey && currentObject && /^\s{4,}[A-Za-z0-9_]+:\s*/.test(line)) {
      const kv = line.trim().match(/^([A-Za-z0-9_]+):\s*(.*)$/);
      if (kv) {
        currentObject[kv[1]] = parseScalar(kv[2]);
      }
      continue;
    }

    currentListKey = null;
    currentObject = null;

    const kv = line.match(/^([A-Za-z0-9_]+):\s*(.*)$/);
    if (!kv) continue;
    const [, key, rawVal] = kv;
    if (rawVal.trim() === "") {
      meta[key] = [];
      currentListKey = key;
    } else {
      meta[key] = parseScalar(rawVal);
    }
  }

  return { meta, body: body.trim() };
}

function formatInlineMarkdown(text) {
  let out = escapeHtml(text);
  // Links [label](url)
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]+)\)/g, (_, label, url) => {
    const isExternal = /^https?:\/\//.test(url);
    const extra = isExternal ? ' target="_blank" rel="noopener noreferrer"' : "";
    return `<a href="${url}"${extra}>${label}</a>`;
  });
  // Bold **text**
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  // Inline code `code`
  out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
  return out;
}

function markdownToHtml(markdown, inBodyAdHtml = "") {
  const lines = markdown.split(/\r?\n/);
  const htmlParts = [];
  const toc = [];
  let inUl = false;
  let inOl = false;
  let h2Count = 0;
  let adInserted = false;

  const closeLists = () => {
    if (inUl) {
      htmlParts.push("</ul>");
      inUl = false;
    }
    if (inOl) {
      htmlParts.push("</ol>");
      inOl = false;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      closeLists();
      continue;
    }

    if (line.startsWith("## ")) {
      closeLists();
      h2Count += 1;
      if (inBodyAdHtml && !adInserted && h2Count === 3) {
        htmlParts.push(inBodyAdHtml);
        adInserted = true;
      }
      const title = line.slice(3).trim();
      const id = `sec-${h2Count}`;
      toc.push({ id, title });
      htmlParts.push(`<h2 id="${id}">${formatInlineMarkdown(title)}</h2>`);
      continue;
    }

    if (line.startsWith("### ")) {
      closeLists();
      const title = line.slice(4).trim();
      htmlParts.push(`<h3>${formatInlineMarkdown(title)}</h3>`);
      continue;
    }

    if (line.startsWith("- ")) {
      if (inOl) {
        htmlParts.push("</ol>");
        inOl = false;
      }
      if (!inUl) {
        htmlParts.push("<ul>");
        inUl = true;
      }
      htmlParts.push(`<li>${formatInlineMarkdown(line.slice(2).trim())}</li>`);
      continue;
    }

    if (/^\d+\.\s+/.test(line)) {
      if (inUl) {
        htmlParts.push("</ul>");
        inUl = false;
      }
      if (!inOl) {
        htmlParts.push("<ol>");
        inOl = true;
      }
      htmlParts.push(`<li>${formatInlineMarkdown(line.replace(/^\d+\.\s+/, ""))}</li>`);
      continue;
    }

    closeLists();
    htmlParts.push(`<p>${formatInlineMarkdown(line)}</p>`);
  }

  closeLists();
  return { html: htmlParts.join("\n"), toc };
}

function renderAdSlot(siteConfig, slotKey, pageType = "other") {
  const ads = siteConfig.ads || {};
  if (!ads.enabled) return "";
  if (Array.isArray(ads.excludePageTypes) && ads.excludePageTypes.includes(pageType)) return "";
  const slot = ads.slots?.[slotKey];
  if (!slot || !slot.enabled) return "";
  // Only rendered when ads.enabled === true AND slot.enabled === true AND pageType is allowed
  return `
    <aside class="nova-ad-slot" data-ad-slot="${escapeHtml(slotKey)}" aria-label="スポンサーリンク">
      <span class="nova-ad-label">Advertisement</span>
      <div class="nova-ad-container" data-slot-id="${escapeHtml(slot.slotId || "")}" data-format="${escapeHtml(slot.format || "auto")}"></div>
    </aside>
  `;
}

function renderHead({ siteConfig, title, description, canonicalPath, ogType = "website", ogImage, jsonLd, pageType = "other", isNoindex = false }) {
  const baseUrl = siteConfig.baseUrl.replace(/\/$/, "");
  const canonicalUrl = `${baseUrl}${canonicalPath}`;
  const imageUrl = ogImage
    ? ogImage.startsWith("http")
      ? ogImage
      : `${baseUrl}${ogImage}`
    : `${baseUrl}${siteConfig.defaultOgImage}`;
  const verification = siteConfig.ads?.verification || {};
  const excluded = Array.isArray(siteConfig.ads?.excludePageTypes) && siteConfig.ads.excludePageTypes.includes(pageType);
  const adSenseHeadScript =
    verification.enabled && verification.clientId && !excluded && !isNoindex
      ? `\n  <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${escapeHtml(verification.clientId)}" crossorigin="anonymous"></script>`
      : "";
  const robotsMeta = isNoindex ? '\n  <meta name="robots" content="noindex, follow">' : "";

  return `<!DOCTYPE html>
<html lang="ja">
<head>
  <!-- Google tag (gtag.js) -->
  <script async src="https://www.googletagmanager.com/gtag/js?id=${escapeHtml(siteConfig.gaMeasurementId)}"></script>
  <script>
    window.dataLayer = window.dataLayer || [];
    function gtag(){dataLayer.push(arguments);}
    gtag('js', new Date());
    gtag('config', '${escapeHtml(siteConfig.gaMeasurementId)}');
  </script>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">${robotsMeta}
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <meta name="author" content="${escapeHtml(siteConfig.siteName)}">
  <meta name="theme-color" content="#01040b">
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}">
  <meta property="og:type" content="${escapeHtml(ogType)}">
  <meta property="og:locale" content="ja_JP">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:url" content="${escapeHtml(canonicalUrl)}">
  <meta property="og:image" content="${escapeHtml(imageUrl)}">
  <meta property="og:site_name" content="${escapeHtml(siteConfig.siteName)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:site" content="@nova_explore">
  <meta name="twitter:title" content="${escapeHtml(title)}">
  <meta name="twitter:description" content="${escapeHtml(description)}">
  <meta name="twitter:image" content="${escapeHtml(imageUrl)}">
  <link rel="icon" type="image/png" href="/favicon.png">
  <link rel="apple-touch-icon" href="/images/optimized/apple-touch-icon.png">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&amp;family=Noto+Sans+JP:wght@400;500;700;800&amp;display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/assets/media.css">${adSenseHeadScript}
  ${jsonLd ? `<script type="application/ld+json">\n${JSON.stringify(jsonLd, null, 2)}\n  </script>` : ""}
</head>`;
}

function renderHeader(activeNav = "home") {
  const navItems = [
    { id: "home", label: "ホーム", href: "/" },
    { id: "latest-news", label: "最新ニュース", href: "/categories/latest-news/" },
    { id: "science", label: "宇宙科学", href: "/#science" },
    { id: "space-exploration", label: "宇宙探査", href: "/categories/space-exploration/" },
    { id: "features", label: "特集", href: "/categories/features/" }
  ];

  return `
  <a class="skip-link" href="#mainContent">本文へ移動</a>
  <header class="media-header">
    <div class="container header-inner">
      <a class="brand" href="/" aria-label="宇宙船NOVA ホーム">
        <img class="brand-logo" src="/images/optimized/NOVA-128.png" width="34" height="34" alt="" aria-hidden="true">
        <span class="brand-text">
          <span class="brand-title">NOVA</span>
          <span class="brand-sub">宇宙科学総合メディア</span>
        </span>
      </a>

      <nav class="primary-nav" aria-label="メインナビゲーション">
        ${navItems
          .map(
            (item) =>
              `<a href="${item.href}"${activeNav === item.id ? ' class="is-active"' : ""}>${escapeHtml(item.label)}</a>`
          )
          .join("\n        ")}
      </nav>

      <div class="header-actions">
        <form class="header-search" action="/search/" method="get" role="search" aria-label="サイト内検索">
          <label class="sr-only" for="headerSearchInput">サイト内検索</label>
          <input id="headerSearchInput" type="search" name="q" placeholder="キーワード検索..." autocomplete="off">
          <button type="submit">検索</button>
        </form>
        <button class="menu-toggle" type="button" data-menu-toggle aria-expanded="false" aria-controls="mobileMenu">メニュー</button>
      </div>
    </div>

    <div class="mobile-drawer" id="mobileMenu" hidden>
      <div class="container drawer-grid">
        <form class="drawer-search" action="/search/" method="get" role="search" aria-label="モバイルサイト内検索">
          <label class="sr-only" for="drawerSearchInput">サイト内検索</label>
          <input id="drawerSearchInput" type="search" name="q" placeholder="宇宙科学・探査・天体を検索..." autocomplete="off">
          <button type="submit">検索</button>
        </form>
        <nav class="drawer-links" aria-label="メニュー一覧">
          <a href="/">ホーム</a>
          <a href="/categories/latest-news/">最新ニュース</a>
          <a href="/categories/solar-system/">太陽系・惑星</a>
          <a href="/categories/stars-galaxies/">恒星・銀河</a>
          <a href="/categories/black-holes/">ブラックホール</a>
          <a href="/categories/cosmology/">宇宙論</a>
          <a href="/categories/space-exploration/">宇宙探査</a>
          <a href="/categories/rockets-tech/">ロケット・宇宙技術</a>
          <a href="/categories/features/">特集</a>
          <a href="/search/">サイト内検索</a>
          <a href="https://space-nova-pwa.netlify.app/app.html">NOVA学習アプリ</a>
          <a href="/support.html">サポート・お問い合わせ</a>
        </nav>
      </div>
    </div>
  </header>`;
}

function renderSidebar({ siteConfig, categories, allArticles, categoryCounts, pageType = "other" }) {
  const recommended = (siteConfig.recommendedSlugs || [])
    .map((slug) => allArticles.find((a) => a.slug === slug))
    .filter(Boolean);

  const sidebarAd = renderAdSlot(siteConfig, "sidebar", pageType);

  return `
    <aside class="media-sidebar" aria-label="サイドバー">
      <section class="sidebar-widget">
        <h2 class="sidebar-title">おすすめ記事</h2>
        <ol class="sidebar-rank-list">
          ${recommended
            .map((article, idx) => {
              const isPwa = article.sourceType === "pwa";
              const target = isPwa ? ' target="_blank" rel="noopener noreferrer"' : "";
              return `
                <li>
                  <a href="${escapeHtml(article.url)}"${target}>
                    <span class="rank-num">${idx + 1}</span>
                    <span>${escapeHtml(article.shortTitle || article.title)}</span>
                  </a>
                </li>
              `;
            })
            .join("")}
        </ol>
      </section>

      <section class="sidebar-widget">
        <h2 class="sidebar-title">記事カテゴリ</h2>
        <ul class="sidebar-cat-list">
          ${categories
            .map(
              (cat) => `
              <li>
                <a href="/categories/${escapeHtml(cat.slug)}/">
                  <span>${escapeHtml(cat.name)}</span>
                  <span>${categoryCounts[cat.id] || 0}</span>
                </a>
              </li>
            `
            )
            .join("")}
        </ul>
      </section>

      <section class="sidebar-widget sidebar-app-box">
        <h2 class="sidebar-title">NOVA学習サービス</h2>
        <p>記事で学んだ宇宙の仕組みを、クイズ・銀河マップ・図鑑で復習できる学習サービスを提供しています。</p>
        <div class="sidebar-app-actions">
          <a class="btn btn-primary" href="${escapeHtml(siteConfig.pwaAppUrl)}">NOVA学習アプリを開く</a>
          <a class="btn btn-secondary" href="${escapeHtml(siteConfig.pwaUrl)}" target="_blank" rel="noopener noreferrer">PWAポータル（全10記事） ↗</a>
        </div>
      </section>

      <section class="sidebar-widget">
        <h2 class="sidebar-title">公式SNS・動画</h2>
        <div class="sidebar-social-list">
          ${Object.values(siteConfig.social)
            .map(
              (item) => `
              <a class="sidebar-social-link" href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">
                <strong>${escapeHtml(item.label)}</strong>
                <span>${escapeHtml(item.handle)}</span>
              </a>
            `
            )
            .join("")}
        </div>
      </section>

      ${sidebarAd}
    </aside>`;
}

function renderFooter(siteConfig) {
  return `
  <footer class="media-footer">
    <div class="container footer-inner">
      <div>
        <a class="brand" href="/">
          <img class="brand-logo" src="/images/optimized/NOVA-128.png" width="30" height="30" alt="" aria-hidden="true">
          <span class="brand-title">${escapeHtml(siteConfig.siteName)}</span>
        </a>
        <p class="footer-copy">© 2026 ${escapeHtml(siteConfig.siteName)} — 宇宙科学・宇宙探査の総合情報メディア</p>
      </div>
      <nav class="footer-nav" aria-label="フッターナビゲーション">
        <a href="/">ホーム</a>
        <a href="/search/">サイト内検索</a>
        <a href="/categories/features/">特集</a>
        <a href="/about.html">運営者情報</a>
        <a href="${escapeHtml(siteConfig.pwaAppUrl)}">NOVA学習アプリ</a>
        <a href="/privacy.html">Privacy Policy</a>
        <a href="/terms.html">Terms of Use</a>
        <a href="/support.html">Support / Contact</a>
      </nav>
    </div>
  </footer>
  <script src="/assets/media.js" defer></script>
</body>
</html>`;
}

function renderArticleCard(article, categoryMap) {
  const cat = categoryMap.get(article.category);
  const isPwa = article.sourceType === "pwa";
  const target = isPwa ? ' target="_blank" rel="noopener noreferrer"' : "";
  const badge = isPwa ? '<span class="badge badge-pwa">PWA解説記事</span>' : "";
  return `
    <article class="article-card">
      <div>
        <div class="card-meta">
          <span class="badge">${escapeHtml(cat ? cat.name : article.category)}</span>
          ${badge}
          <span>${escapeHtml(article.publishedAt)}</span>
        </div>
        <h3><a href="${escapeHtml(article.url)}"${target}>${escapeHtml(article.title)}</a></h3>
        <p>${escapeHtml(article.description)}</p>
      </div>
      <div class="card-footer">
        <span>${escapeHtml(article.sourcesLabel || `約${article.readMinutes || 5}分`)}</span>
        <a class="card-cta" href="${escapeHtml(article.url)}"${target}>${isPwa ? "PWAで読む ↗" : "記事を読む →"}</a>
      </div>
    </article>
  `;
}

function buildHomePage({ siteConfig, categories, categoryMap, allArticles, categoryCounts, videos }) {
  const baseUrl = siteConfig.baseUrl.replace(/\/$/, "");
  const featuredArticles = allArticles.filter((a) => a.featured);
  const leadArticle = featuredArticles[0] || allArticles[0];
  const subFeatured = featuredArticles.slice(1, 4);

  const newsArticles = allArticles.filter((a) => a.category === "latest-news");
  const scienceArticles = allArticles.filter((a) =>
    ["solar-system", "stars-galaxies", "black-holes", "cosmology"].includes(a.category)
  );
  const explorationArticles = allArticles.filter((a) =>
    ["space-exploration", "rockets-tech"].includes(a.category)
  );

  const topListAd = renderAdSlot(siteConfig, "topList", "home");

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${baseUrl}/#organization`,
        name: siteConfig.siteName,
        url: `${baseUrl}/`,
        logo: `${baseUrl}/images/optimized/apple-touch-icon.png`,
        email: siteConfig.contactEmail,
        sameAs: Object.values(siteConfig.social).map((s) => s.url)
      },
      {
        "@type": "WebSite",
        "@id": `${baseUrl}/#website`,
        url: `${baseUrl}/`,
        name: siteConfig.siteName,
        description: siteConfig.description,
        inLanguage: "ja",
        publisher: { "@id": `${baseUrl}/#organization` },
        potentialAction: {
          "@type": "SearchAction",
          target: `${baseUrl}/search/?q={search_term_string}`,
          "query-input": "required name=search_term_string"
        }
      }
    ]
  };

  const leadIsPwa = leadArticle?.sourceType === "pwa";
  const leadTarget = leadIsPwa ? ' target="_blank" rel="noopener noreferrer"' : "";

  return `${renderHead({
    siteConfig,
    title: `${siteConfig.siteName} | 宇宙科学・宇宙探査の総合情報メディア`,
    description: siteConfig.description,
    canonicalPath: "/",
    ogType: "website",
    jsonLd,
    pageType: "home"
  })}
<body>
  ${renderHeader("home")}

  <section class="media-hero">
    <div class="container">
      <div class="media-hero-box">
        <div>
          <p class="eyebrow">Space Science Media Portal</p>
          <h1>宇宙を知りたいとき、最初に開くメディアへ。</h1>
          <p class="media-hero-desc">NASA・JAXA・ESA・国立天文台などの一次情報に基づき、最新の宇宙ニュース、科学解説、宇宙探査、動画、学習アプリをひとつに統合しています。</p>
        </div>
        <a class="btn btn-secondary" href="/search/">記事を検索する</a>
      </div>
      <div class="category-pills" aria-label="カテゴリショートカット">
        ${categories
          .map(
            (cat) =>
              `<a class="category-pill" href="/categories/${escapeHtml(cat.slug)}/">${escapeHtml(cat.name)} <span>(${categoryCounts[cat.id] || 0})</span></a>`
          )
          .join("")}
      </div>
    </div>
  </section>

  <div class="container media-layout">
    <main id="mainContent" class="media-main">
      <!-- 1. 注目ニュース・特集記事 -->
      <section aria-labelledby="sec-featured">
        <div class="media-section-header">
          <h2 id="sec-featured">注目ニュース・特集記事</h2>
          <a class="section-more" href="/categories/features/">特集一覧へ →</a>
        </div>
        <div class="featured-grid">
          ${
            leadArticle
              ? `
            <article class="featured-lead">
              <div>
                <img class="featured-lead-img" src="${escapeHtml(leadArticle.image || "/images/optimized/og-image.jpg")}" width="1200" height="630" alt="${escapeHtml(leadArticle.imageAlt || leadArticle.title)}">
                ${leadArticle.image && leadArticle.imageCredit ? `<small class="featured-image-credit">画像出典 ${escapeHtml(leadArticle.imageCredit)}</small>` : ""}
                <div class="card-meta">
                  <span class="badge">${escapeHtml(categoryMap.get(leadArticle.category)?.name || leadArticle.category)}</span>
                  ${leadIsPwa ? '<span class="badge badge-pwa">PWA解説記事</span>' : ""}
                  <span>${escapeHtml(leadArticle.publishedAt)}</span>
                </div>
                <h3><a href="${escapeHtml(leadArticle.url)}"${leadTarget}>${escapeHtml(leadArticle.title)}</a></h3>
                <p>${escapeHtml(leadArticle.description)}</p>
              </div>
              <div class="card-footer">
                <span>${escapeHtml(leadArticle.sourcesLabel || "宇宙船NOVA編集部")}</span>
                <a class="card-cta" href="${escapeHtml(leadArticle.url)}"${leadTarget}>${leadIsPwa ? "PWAで読む ↗" : "特集を読む →"}</a>
              </div>
            </article>
          `
              : ""
          }
          <div class="featured-sublist">
            ${subFeatured.map((a) => renderArticleCard(a, categoryMap)).join("")}
          </div>
        </div>
      </section>

      <!-- 2. 最新の宇宙ニュース -->
      <section id="latest-news" aria-labelledby="sec-news">
        <div class="media-section-header">
          <h2 id="sec-news">最新の宇宙ニュース</h2>
          <a class="section-more" href="/categories/latest-news/">すべて見る →</a>
        </div>
        ${
          newsArticles.length > 0
            ? `<div class="cards-grid">${newsArticles.slice(0, 4).map((a) => renderArticleCard(a, categoryMap)).join("")}</div>`
            : `
          <div class="info-panel">
            <strong>最新ニュースの公開準備を進めています。</strong><br>
            NOVAでは一次情報（NASA・JAXA・ESA・国立天文台など）に基づく確認済みトピックのみを公開対象としています。新規ニュース記事が追加され次第、こちらに順次掲載されます。
            <div class="info-panel-links">
              <a class="btn btn-secondary" href="/articles/about-nova-media/">編集方針を見る</a>
              <a class="btn btn-secondary" href="https://x.com/nova_explore" target="_blank" rel="noopener noreferrer">公式Xで速報を見る ↗</a>
            </div>
          </div>
        `
        }
      </section>

      ${topListAd}

      <!-- 3. 宇宙科学の解説記事 -->
      <section id="science" aria-labelledby="sec-science">
        <div class="media-section-header">
          <h2 id="sec-science">宇宙科学の解説記事</h2>
          <a class="section-more" href="/categories/solar-system/">科学カテゴリを見る →</a>
        </div>
        <div class="cards-grid">
          ${scienceArticles.slice(0, 6).map((a) => renderArticleCard(a, categoryMap)).join("")}
        </div>
      </section>

      <!-- 4. 宇宙探査関連の記事 -->
      <section id="exploration" aria-labelledby="sec-exploration">
        <div class="media-section-header">
          <h2 id="sec-exploration">宇宙探査関連の記事</h2>
          <a class="section-more" href="/categories/space-exploration/">宇宙探査一覧へ →</a>
        </div>
        <div class="cards-grid">
          ${explorationArticles.slice(0, 4).map((a) => renderArticleCard(a, categoryMap)).join("")}
        </div>
      </section>

      <!-- 5. NOVAのYouTube動画 -->
      <section id="youtube" aria-labelledby="sec-youtube">
        <div class="media-section-header">
          <h2 id="sec-youtube">NOVAのYouTube動画</h2>
          <a class="section-more" href="${escapeHtml(siteConfig.social.youtube.url)}" target="_blank" rel="noopener noreferrer">チャンネルへ ↗</a>
        </div>
        <div class="youtube-panel">
          <div>
            <h3>映像とストーリーで宇宙を旅する「宇宙船NOVA」</h3>
            <p>太陽系の惑星からブラックホール、深宇宙の果てまで、科学的な知見をもとに映像でわかりやすく解説する動画シリーズをYouTubeで配信しています。</p>
            <a class="btn btn-primary" href="${escapeHtml(siteConfig.social.youtube.url)}" target="_blank" rel="noopener noreferrer">YouTubeチャンネルを見る ↗</a>
          </div>
          <div class="youtube-topics">
            ${(videos || [])
              .filter((v) => v.status === "published" && v.youtubeId)
              .slice(0, 3)
              .map(
                (v) => `
              <a class="youtube-topic" href="${escapeHtml(v.url)}" target="_blank" rel="noopener noreferrer">
                <strong>${escapeHtml(v.title)} ↗</strong>
                <span>${escapeHtml(v.description)}</span>
              </a>
            `
              )
              .join("")}
          </div>
        </div>
      </section>

      <!-- 6. カテゴリ別記事一覧 -->
      <section id="categories" aria-labelledby="sec-categories">
        <div class="media-section-header">
          <h2 id="sec-categories">カテゴリ別記事一覧</h2>
          <a class="section-more" href="/search/">全記事を検索 →</a>
        </div>
        <div class="category-grid">
          ${categories
            .map(
              (cat) => `
              <a class="category-card" href="/categories/${escapeHtml(cat.slug)}/">
                <div class="category-card-top">
                  <h3>${escapeHtml(cat.name)}</h3>
                  <span class="category-count">${categoryCounts[cat.id] || 0}件</span>
                </div>
                <p>${escapeHtml(cat.description)}</p>
              </a>
            `
            )
            .join("")}
        </div>
      </section>
    </main>

    ${renderSidebar({ siteConfig, categories, allArticles, categoryCounts, pageType: "home" })}
  </div>

  ${renderFooter(siteConfig)}`;
}

function buildCategoryPage({ siteConfig, category, categories, categoryMap, allArticles, categoryCounts }) {
  const baseUrl = siteConfig.baseUrl.replace(/\/$/, "");
  const items = allArticles.filter((a) => a.category === category.id);
  const categoryAd = items.length > 0 ? renderAdSlot(siteConfig, "categoryList", "category") : "";

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        name: `${category.name} | ${siteConfig.siteName}`,
        description: category.description,
        url: `${baseUrl}/categories/${category.slug}/`
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "ホーム", item: `${baseUrl}/` },
          { "@type": "ListItem", position: 2, name: category.name, item: `${baseUrl}/categories/${category.slug}/` }
        ]
      }
    ]
  };

  return `${renderHead({
    siteConfig,
    title: `${category.name} | ${siteConfig.siteName}`,
    description: category.description,
    canonicalPath: `/categories/${category.slug}/`,
    ogType: "website",
    jsonLd,
    pageType: "category",
    isNoindex: items.length === 0
  })}
<body>
  ${renderHeader(category.id)}

  <div class="container media-layout">
    <main id="mainContent" class="media-main">
      <section>
        <nav class="breadcrumb" aria-label="パンくずリスト">
          <a href="/">ホーム</a>
          <span aria-hidden="true">/</span>
          <span>${escapeHtml(category.name)}</span>
        </nav>
        <div class="media-section-header">
          <h1>${escapeHtml(category.name)}</h1>
          <span class="category-count">${items.length}件</span>
        </div>
        <p class="media-hero-desc">${escapeHtml(category.description)}</p>
      </section>

      ${categoryAd}

      <section>
        ${
          items.length > 0
            ? `<div class="cards-grid">${items.map((a) => renderArticleCard(a, categoryMap)).join("")}</div>`
            : `
          <div class="info-panel">
            <strong>このカテゴリの公開記事はまだありません。</strong><br>
            現在、一次情報に基づく検証済み記事の執筆・編集を進めています。他のカテゴリやサイト内検索もあわせてご覧ください。
            <div class="info-panel-links">
              <a class="btn btn-secondary" href="/">トップページへ戻る</a>
              <a class="btn btn-secondary" href="/search/">全記事を検索する</a>
            </div>
          </div>
        `
        }
      </section>
    </main>

    ${renderSidebar({ siteConfig, categories, allArticles, categoryCounts, pageType: items.length > 0 ? "category" : "empty-category" })}
  </div>

  ${renderFooter(siteConfig)}`;
}

function renderYoutubeBlock(videos, fallbackUrl, fallbackTitle) {
  const validVideos = (videos || []).filter(Boolean);
  if (validVideos.length > 0) {
    return `
      <section class="article-box" aria-labelledby="youtubeRelatedHeading">
        <h2 id="youtubeRelatedHeading">関連YouTube動画</h2>
        <div class="youtube-videos-grid">
          ${validVideos
            .map((v) => {
              const hasEmbed = /^[A-Za-z0-9_-]{11}$/.test(String(v.youtubeId || ""));
              const watchUrl = v.url || (hasEmbed ? `https://www.youtube.com/watch?v=${v.youtubeId}` : "https://www.youtube.com/@nova_space_journey");
              return `
                <div class="youtube-video-card">
                  ${
                    hasEmbed
                      ? `<div class="youtube-embed"><iframe src="https://www.youtube-nocookie.com/embed/${escapeHtml(v.youtubeId)}" title="${escapeHtml(v.title)}" loading="lazy" allowfullscreen></iframe></div>`
                      : ""
                  }
                  <h3>${escapeHtml(v.title)}</h3>
                  ${v.description ? `<p>${escapeHtml(v.description)}</p>` : ""}
                  <a class="btn btn-secondary" href="${escapeHtml(watchUrl)}" target="_blank" rel="noopener noreferrer">YouTubeで見る ↗</a>
                </div>
              `;
            })
            .join("")}
        </div>
      </section>
    `;
  }
  if (!fallbackUrl) return "";
  return `
    <section class="article-box" aria-labelledby="youtubeRelatedHeading">
      <h2 id="youtubeRelatedHeading">関連YouTube動画</h2>
      <p>${escapeHtml(fallbackTitle || "宇宙船NOVAの公式YouTubeチャンネルで関連映像を公開しています。")}</p>
      <a class="btn btn-secondary" href="${escapeHtml(fallbackUrl)}" target="_blank" rel="noopener noreferrer">YouTubeで見る ↗</a>
    </section>
  `;
}

function buildArticlePage({ siteConfig, article, categories, categoryMap, allArticles, categoryCounts, videoMap }) {
  const baseUrl = siteConfig.baseUrl.replace(/\/$/, "");
  const category = categoryMap.get(article.category);
  const inBodyAd = renderAdSlot(siteConfig, "articleInBody", "article");
  const bottomAd = renderAdSlot(siteConfig, "articleBottom", "article");
  const { html: bodyHtml, toc } = markdownToHtml(article.bodyMarkdown, inBodyAd);

  const related = (article.relatedSlugs || [])
    .map((slug) => allArticles.find((a) => a.slug === slug))
    .filter(Boolean);

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        headline: article.title,
        description: article.description,
        datePublished: article.publishedAt,
        dateModified: article.updatedAt || article.publishedAt,
        image: article.image ? `${baseUrl}${article.image}` : `${baseUrl}${siteConfig.defaultOgImage}`,
        author: { "@type": "Organization", name: article.author || siteConfig.siteName },
        publisher: {
          "@type": "Organization",
          name: siteConfig.siteName,
          logo: { "@type": "ImageObject", url: `${baseUrl}/images/optimized/apple-touch-icon.png` }
        },
        mainEntityOfPage: `${baseUrl}${article.url}`
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "ホーム", item: `${baseUrl}/` },
          {
            "@type": "ListItem",
            position: 2,
            name: category ? category.name : article.category,
            item: `${baseUrl}/categories/${category ? category.slug : article.category}/`
          },
          { "@type": "ListItem", position: 3, name: article.shortTitle || article.title, item: `${baseUrl}${article.url}` }
        ]
      }
    ]
  };

  return `${renderHead({
    siteConfig,
    title: `${article.title} | ${siteConfig.siteName}`,
    description: article.description,
    canonicalPath: article.url,
    ogType: "article",
    ogImage: article.image,
    jsonLd,
    pageType: "article"
  })}
<body>
  ${renderHeader(article.category)}

  <div class="container media-layout">
    <main id="mainContent" class="media-main">
      <article class="article-shell">
        <nav class="breadcrumb" aria-label="パンくずリスト">
          <a href="/">ホーム</a>
          <span aria-hidden="true">/</span>
          <a href="/categories/${escapeHtml(category ? category.slug : article.category)}/">${escapeHtml(category ? category.name : article.category)}</a>
          <span aria-hidden="true">/</span>
          <span>${escapeHtml(article.shortTitle || article.title)}</span>
        </nav>

        <header class="article-header">
          <span class="badge">${escapeHtml(category ? category.name : article.category)}</span>
          <h1>${escapeHtml(article.title)}</h1>
          <div class="article-meta-row">
            <span>NOVA公開日: <time datetime="${escapeHtml(article.publishedAt)}">${escapeHtml(article.publishedAt)}</time></span>
            <span>更新日: <time datetime="${escapeHtml(article.updatedAt || article.publishedAt)}">${escapeHtml(article.updatedAt || article.publishedAt)}</time></span>
            ${
              article.sourcePublishedAt
                ? `<span>一次情報発表日: <time datetime="${escapeHtml(article.sourcePublishedAt)}">${escapeHtml(article.sourcePublishedAt)}</time></span>`
                : ""
            }
            <span>読了目安: 約${escapeHtml(article.readMinutes || 5)}分</span>
            <span>執筆: ${escapeHtml(article.author || "宇宙船NOVA編集部")}</span>
            <span>編集: ${escapeHtml(article.editor || "宇宙船NOVA 科学コンテンツ編集チーム")}</span>
          </div>
        </header>

        ${
          article.image
            ? `
          <figure class="article-figure">
            <img src="${escapeHtml(article.image)}" width="1200" height="675" alt="${escapeHtml(article.imageAlt || article.title)}">
            ${
              article.imageCredit
                ? `<figcaption>${article.imageIsReference ? "<strong>【参考画像】</strong> " : ""}画像出典: ${escapeHtml(article.imageCredit)}${
                    article.imageLicenseUrl
                      ? `（<a href="${escapeHtml(article.imageLicenseUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(article.imageLicense)}</a>）`
                      : article.imageLicense ? `（${escapeHtml(article.imageLicense)}）` : ""
                  }${
                    article.imageSourceUrl
                      ? ` — <a href="${escapeHtml(article.imageSourceUrl)}" target="_blank" rel="noopener noreferrer">公式元画像 ↗</a>`
                      : ""
                  }</figcaption>`
                : ""
            }
          </figure>
        `
            : ""
        }

        <div class="article-lead">
          <p>${escapeHtml(article.description)}</p>
        </div>

        ${
          toc.length > 0
            ? `
          <nav class="article-toc" aria-label="目次">
            <h2>目次</h2>
            <ol>
              ${toc.map((item) => `<li><a href="#${escapeHtml(item.id)}">${escapeHtml(item.title)}</a></li>`).join("")}
            </ol>
          </nav>
        `
            : ""
        }

        <div class="article-prose">
          ${bodyHtml}
        </div>

        ${
          Array.isArray(article.sources) && article.sources.length > 0
            ? `
          <section class="article-box article-sources" aria-labelledby="sourcesHeading">
            <h2 id="sourcesHeading">参考文献・一次情報</h2>
            <ul>
              ${article.sources
                .map(
                  (src) =>
                    `<li><a href="${escapeHtml(src.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(src.label)} ↗</a></li>`
                )
                .join("")}
            </ul>
          </section>
        `
            : ""
        }

        ${renderYoutubeBlock(
          (article.youtubeVideoIds || []).map((id) => videoMap.get(id)),
          article.youtubeUrl,
          article.youtubeTitle
        )}

        ${bottomAd}

        ${
          related.length > 0
            ? `
          <section class="article-box" aria-labelledby="relatedHeading">
            <h2 id="relatedHeading">関連記事</h2>
            <div class="cards-grid">
              ${related.map((item) => renderArticleCard(item, categoryMap)).join("")}
            </div>
          </section>
        `
            : ""
        }
      </article>
    </main>

    ${renderSidebar({ siteConfig, categories, allArticles, categoryCounts, pageType: "article" })}
  </div>

  ${renderFooter(siteConfig)}`;
}

function buildSearchPage({ siteConfig, categories, categoryCounts, allArticles }) {
  const baseUrl = siteConfig.baseUrl.replace(/\/$/, "");
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SearchResultsPage",
    name: `サイト内検索 | ${siteConfig.siteName}`,
    url: `${baseUrl}/search/`
  };

  return `${renderHead({
    siteConfig,
    title: `サイト内検索 | ${siteConfig.siteName}`,
    description: "宇宙船NOVA公式サイト内の科学解説・宇宙探査・特集記事をキーワードで検索できます。",
    canonicalPath: "/search/",
    ogType: "website",
    jsonLd,
    pageType: "search",
    isNoindex: true
  })}
<body>
  ${renderHeader("search")}

  <div class="container media-layout">
    <main id="mainContent" class="media-main">
      <section>
        <nav class="breadcrumb" aria-label="パンくずリスト">
          <a href="/">ホーム</a>
          <span aria-hidden="true">/</span>
          <span>サイト内検索</span>
        </nav>
        <div class="media-section-header">
          <h1>サイト内検索</h1>
        </div>
        <form class="search-box" id="siteSearchForm" role="search">
          <label class="sr-only" for="siteSearchInput">検索キーワード</label>
          <input id="siteSearchInput" type="search" name="q" placeholder="例：火星、ブラックホール、はやぶさ2、太陽系..." autocomplete="off">
          <button type="submit">検索</button>
        </form>
        <p class="search-status" id="searchStatus">読み込み中...</p>
        <div class="cards-grid" id="searchResults"></div>
      </section>
    </main>

    ${renderSidebar({ siteConfig, categories, allArticles, categoryCounts, pageType: "search" })}
  </div>

  ${renderFooter(siteConfig)}`;
}

function buildSitemapXml({ siteConfig, categories, categoryCounts, publishedLocalArticles }) {
  const baseUrl = siteConfig.baseUrl.replace(/\/$/, "");
  const urls = [
    { loc: `${baseUrl}/` },
    { loc: `${baseUrl}/about.html` },
    ...categories
      .filter((cat) => (categoryCounts[cat.id] || 0) > 0)
      .map((cat) => ({ loc: `${baseUrl}/categories/${cat.slug}/` })),
    ...publishedLocalArticles.map((article) => ({
      loc: `${baseUrl}${article.url}`,
      lastmod: article.updatedAt || article.publishedAt
    })),
    { loc: `${baseUrl}/privacy.html`, lastmod: "2026-12-23" },
    { loc: `${baseUrl}/terms.html`, lastmod: "2026-12-23" },
    { loc: `${baseUrl}/support.html`, lastmod: "2026-12-07" }
  ];

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map(
    (entry) => `  <url>
    <loc>${escapeHtml(entry.loc)}</loc>${entry.lastmod ? `\n    <lastmod>${escapeHtml(entry.lastmod)}</lastmod>` : ""}
  </url>`
  )
  .join("\n")}
</urlset>
`;
}

function buildLegalOrErrorPage({ siteConfig, sourceFile, canonicalPath, title, description, pageType = "legal", isNoindex = false }) {
  const rawHtml = fs.readFileSync(path.join(ROOT_DIR, sourceFile), "utf8");
  const mainMatch = rawHtml.match(/<main\b[^>]*>[\s\S]*?<\/main>/i);
  if (!mainMatch) {
    throw new Error(`<main> not found in ${sourceFile}`);
  }
  const mainHtml = mainMatch[0].replace(/^<main\b/i, '<main id="mainContent"');
  const headHtml = renderHead({
    siteConfig,
    title,
    description,
    canonicalPath,
    ogType: "website",
    pageType,
    isNoindex
  });
  return `${headHtml}
<body>
  ${renderHeader("")}
  <div class="container legal-shell">
    ${mainHtml}
  </div>
  ${renderFooter(siteConfig)}`;
}

function copyStaticAssets(localArticles) {
  const rootFiles = [
    "NOVA.css",
    "NOVA.js",
    "NOVA.html",
    "favicon.png",
    "favicon.ico",
    "google198c5b890cd0d0a9.html",
    "robots.txt",
    "_redirects",
    "_headers",
    "assets/media.css",
    "assets/media.js",
    "images/optimized/NOVA-128.png",
    "images/optimized/apple-touch-icon.png",
    "images/optimized/og-image.jpg",
    "images/optimized/ArchiveView-360.jpg",
    "images/optimized/ArchiveView-660.jpg",
    "images/optimized/FocusTimerView-360.jpg",
    "images/optimized/FocusTimerView-660.jpg",
    "images/optimized/GalaxyView-360.jpg",
    "images/optimized/GalaxyView-660.jpg",
    "images/optimized/HomeView-360.jpg",
    "images/optimized/HomeView-660.jpg",
    "images/optimized/IntroView-360.jpg",
    "images/optimized/IntroView-660.jpg",
    "images/optimized/LaunchView-360.jpg",
    "images/optimized/LaunchView-660.jpg",
    "images/optimized/MissionView-360.jpg",
    "images/optimized/MissionView-660.jpg",
    "images/optimized/ProfileView-360.jpg",
    "images/optimized/ProfileView-660.jpg",
    "images/optimized/QuizView-360.jpg",
    "images/optimized/QuizView-660.jpg",
    "images/optimized/StatsView-360.jpg",
    "images/optimized/StatsView-660.jpg"
  ];

  const localImages = localArticles.map(({ image }) => image).filter((image) => image && image.startsWith("/"));
  for (const image of localImages) {
    if (!/^\/images\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]+\.(?:jpe?g|png|webp|avif)$/i.test(image)) {
      throw new Error(`公開用画像パスが不正です: ${image}`);
    }
  }
  for (const file of new Set([...rootFiles, ...localImages.map((image) => image.slice(1))])) {
    const destination = path.join(DIST_DIR, file);
    ensureDir(path.dirname(destination));
    fs.copyFileSync(path.join(ROOT_DIR, file), destination);
  }
}

function isCalendarDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsedDate = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsedDate.getTime()) && parsedDate.toISOString().slice(0, 10) === value;
}

function main() {
  const siteConfig = readJson(path.join(CONTENT_DIR, "site-config.json"));
  const { initialReleaseDate } = siteConfig;
  const overrideDate = process.env.NOVA_PUBLISH_DATE;
  if (overrideDate !== undefined && !isCalendarDate(overrideDate)) {
    throw new Error("NOVA_PUBLISH_DATEには実在する日付をYYYY-MM-DD形式で指定してください。");
  }
  if (initialReleaseDate != null && !isCalendarDate(initialReleaseDate)) {
    throw new Error("initialReleaseDateには実在する日付をYYYY-MM-DD形式で指定してください。");
  }
  if (process.env.CONTEXT === "production") {
    if (!initialReleaseDate || overrideDate !== undefined) {
      throw new Error("本番ではsite-config.jsonのinitialReleaseDateを確定し、NOVA_PUBLISH_DATEを解除してください。");
    }
    const todayInTokyo = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(new Date());
    if (initialReleaseDate > todayInTokyo) {
      throw new Error("本番公開日は日本標準時の当日以前を指定してください。");
    }
  }
  const categoriesData = readJson(path.join(CONTENT_DIR, "categories.json"));
  const pwaData = readJson(path.join(CONTENT_DIR, "pwa-articles.json"));
  const videosPath = path.join(CONTENT_DIR, "videos.json");
  const videosData = fs.existsSync(videosPath) ? readJson(videosPath) : { videos: [] };
  const videoMap = new Map(
    (videosData.videos || [])
      .filter((v) => v.status === "published")
      .map((v) => [v.id, v])
  );

  const categories = [...categoriesData.categories].sort((a, b) => a.order - b.order);
  const categoryMap = new Map(categories.map((c) => [c.id, c]));

  // Read local Markdown articles
  const localArticles = [];
  if (fs.existsSync(ARTICLES_DIR)) {
    const mdFiles = fs.readdirSync(ARTICLES_DIR).filter((f) => f.endsWith(".md"));
    for (const file of mdFiles) {
      const raw = fs.readFileSync(path.join(ARTICLES_DIR, file), "utf8");
      const { meta, body } = parseFrontmatter(raw);
      if (meta.status !== "published") {
        console.log(`[skip draft] ${file} (status=${meta.status || "unknown"})`);
        continue;
      }
      const publishedAt = overrideDate || (initialReleaseDate && initialReleaseDate > meta.publishedAt ? initialReleaseDate : meta.publishedAt);
      if ((overrideDate || initialReleaseDate) && meta.sourcePublishedAt && publishedAt < meta.sourcePublishedAt) {
        throw new Error(`${file}: NOVA公開日が出典の発表日より前です。`);
      }
      const updatedAt = overrideDate || (meta.updatedAt > publishedAt ? meta.updatedAt : publishedAt);
      localArticles.push({
        ...meta,
        publishedAt,
        updatedAt,
        sourceType: "official",
        url: `/articles/${meta.slug}/`,
        bodyMarkdown: body,
        sourcesLabel: Array.isArray(meta.sources) ? `${meta.sources.length}件の一次情報` : "宇宙船NOVA編集部"
      });
    }
  }

  // Merge local published articles + PWA linked articles (no duplication)
  const pwaArticles = (pwaData.articles || []).map((a) => ({
    ...a,
    url: a.externalUrl,
    sourceType: "pwa"
  }));

  const allArticles = [...localArticles, ...pwaArticles].sort((a, b) =>
    String(b.publishedAt || "").localeCompare(String(a.publishedAt || ""))
  );

  const categoryCounts = {};
  for (const cat of categories) {
    categoryCounts[cat.id] = allArticles.filter((a) => a.category === cat.id).length;
  }

  // Clean & rebuild dist/
  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  ensureDir(DIST_DIR);
  copyStaticAssets(localArticles);

  // 1. Top Page
  const homeHtml = buildHomePage({
    siteConfig,
    categories,
    categoryMap,
    allArticles,
    categoryCounts,
    videos: videosData.videos || []
  }).replace(/^[ \t]+$/gm, "");
  fs.writeFileSync(path.join(DIST_DIR, "index.html"), homeHtml, "utf8");

  // 2. Category Pages
  for (const category of categories) {
    const catDir = path.join(DIST_DIR, "categories", category.slug);
    ensureDir(catDir);
    const html = buildCategoryPage({
      siteConfig,
      category,
      categories,
      categoryMap,
      allArticles,
      categoryCounts
    });
    fs.writeFileSync(path.join(catDir, "index.html"), html, "utf8");
  }

  // 3. Published Local Article Pages
  for (const article of localArticles) {
    const artDir = path.join(DIST_DIR, "articles", article.slug);
    ensureDir(artDir);
    const html = buildArticlePage({
      siteConfig,
      article,
      categories,
      categoryMap,
      allArticles,
      categoryCounts,
      videoMap
    });
    fs.writeFileSync(path.join(artDir, "index.html"), html, "utf8");
  }

  // 4. Search Page & Search Index
  const searchDir = path.join(DIST_DIR, "search");
  ensureDir(searchDir);
  fs.writeFileSync(
    path.join(searchDir, "index.html"),
    buildSearchPage({ siteConfig, categories, categoryCounts, allArticles }),
    "utf8"
  );

  const searchIndex = allArticles.map((a) => ({
    slug: a.slug,
    title: a.title,
    description: a.description,
    category: a.category,
    categoryName: categoryMap.get(a.category)?.name || a.category,
    tags: a.tags || [],
    publishedAt: a.publishedAt,
    sourceType: a.sourceType,
    url: a.url,
    sourcesLabel: a.sourcesLabel || ""
  }));
  fs.writeFileSync(path.join(DIST_DIR, "search-index.json"), JSON.stringify(searchIndex, null, 2), "utf8");

  // 5. Unified About, Legal & 404 Pages (preserving original <main> legal text verbatim)
  const unifiedPages = [
    {
      sourceFile: "about.html",
      canonicalPath: "/about.html",
      title: `運営者情報・メディアについて | ${siteConfig.siteName}`,
      description: "宇宙船NOVA公式サイトの運営者情報、編集方針、科学的信頼性の基準、関連サービスおよびお問い合わせ窓口をご案内します。",
      pageType: "about"
    },
    {
      sourceFile: "privacy.html",
      canonicalPath: "/privacy.html",
      title: `Privacy Policy | ${siteConfig.siteName}`,
      description: "NOVAのプライバシーポリシーです。学習データ、アクセス解析、アプリ内課金、データ管理について説明します。",
      pageType: "legal"
    },
    {
      sourceFile: "terms.html",
      canonicalPath: "/terms.html",
      title: `Terms of Use | ${siteConfig.siteName}`,
      description: "NOVAの利用規約です。公式サイトおよびアプリ利用、学習コンテンツ、アプリ内課金について説明します。",
      pageType: "legal"
    },
    {
      sourceFile: "support.html",
      canonicalPath: "/support.html",
      title: `Support | ${siteConfig.siteName}`,
      description: "NOVAのサポートページです。Web版の使い方、お問い合わせ、不具合報告、各プラットフォームの公開状況についてご案内します。",
      pageType: "support"
    },
    {
      sourceFile: "404.html",
      canonicalPath: "/404.html",
      title: `ページが見つかりません | ${siteConfig.siteName}`,
      description: "お探しのページは見つかりませんでした。宇宙船NOVA公式サイトのトップページへお戻りください。",
      pageType: "not-found",
      isNoindex: true
    }
  ];
  for (const page of unifiedPages) {
    fs.writeFileSync(
      path.join(DIST_DIR, page.sourceFile),
      buildLegalOrErrorPage({ siteConfig, ...page }),
      "utf8"
    );
  }

  // Optional ads.txt generation (only when ads.verification.adsTxtEnabled === true)
  if (siteConfig.ads?.verification?.adsTxtEnabled && siteConfig.ads?.verification?.clientId) {
    const pubId = String(siteConfig.ads.verification.clientId).replace(/^ca-/, "");
    fs.writeFileSync(
      path.join(DIST_DIR, "ads.txt"),
      `google.com, ${pubId}, DIRECT, f08c47fec0942fa0\n`,
      "utf8"
    );
  }

  // 6. Sitemap
  const sitemapXml = buildSitemapXml({
    siteConfig,
    categories,
    categoryCounts,
    publishedLocalArticles: localArticles
  });
  fs.writeFileSync(path.join(DIST_DIR, "sitemap.xml"), sitemapXml, "utf8");

  console.log(
    `[build-site] Generated dist/: 1 home, ${categories.length} categories, ${localArticles.length} official articles, ${pwaArticles.length} PWA-linked articles, 1 search page.`
  );
}

main();
