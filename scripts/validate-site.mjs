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

const errors = [];
const warnings = [];

function fail(msg) {
  errors.push(msg);
}

function warn(msg) {
  warnings.push(msg);
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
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
  if (!match) return null;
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
      if (kv) currentObject[kv[1]] = parseScalar(kv[2]);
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

function collectFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectFiles(full, out);
    else out.push(full);
  }
  return out;
}

function resolveDistTarget(rawRef, htmlFile) {
  const cleanRef = rawRef.split("#")[0].split("?")[0];
  if (!cleanRef) return null;
  if (cleanRef.startsWith("/")) {
    const rel = cleanRef.slice(1);
    const direct = path.join(DIST_DIR, rel);
    if (fs.existsSync(direct) && fs.statSync(direct).isFile()) return direct;
    const asIndex = path.join(DIST_DIR, rel, "index.html");
    if (fs.existsSync(asIndex)) return asIndex;
    return null;
  }
  const baseDir = path.dirname(htmlFile);
  const direct = path.join(baseDir, cleanRef);
  if (fs.existsSync(direct) && fs.statSync(direct).isFile()) return direct;
  const asIndex = path.join(baseDir, cleanRef, "index.html");
  if (fs.existsSync(asIndex)) return asIndex;
  return null;
}

function main() {
  const siteConfig = readJson(path.join(CONTENT_DIR, "site-config.json"));
  const categoriesData = readJson(path.join(CONTENT_DIR, "categories.json"));
  const pwaData = readJson(path.join(CONTENT_DIR, "pwa-articles.json"));
  const videosData = fs.existsSync(path.join(CONTENT_DIR, "videos.json"))
    ? readJson(path.join(CONTENT_DIR, "videos.json"))
    : { videos: [] };

  const validCategoryIds = new Set((categoriesData.categories || []).map((c) => c.id));
  const pwaSlugs = new Set((pwaData.articles || []).map((a) => a.slug));
  const validVideoIds = new Set((videosData.videos || []).map((v) => v.id));

  const seenLocalSlugs = new Map();
  const seenTitles = new Map();
  const seenBodies = new Map();
  for (const pa of pwaData.articles || []) {
    if (pa.title) seenTitles.set(String(pa.title).trim(), `PWA:${pa.slug}`);
  }
  const draftSlugs = [];
  const publishedSlugs = [];

  // 1. Validate Markdown Articles
  if (fs.existsSync(ARTICLES_DIR)) {
    const mdFiles = fs.readdirSync(ARTICLES_DIR).filter((f) => f.endsWith(".md"));
    for (const file of mdFiles) {
      const fullPath = path.join(ARTICLES_DIR, file);
      const raw = fs.readFileSync(fullPath, "utf8");
      const parsed = parseFrontmatter(raw);
      if (!parsed) {
        fail(`[${file}] Frontmatter (---) が不正または存在しません。`);
        continue;
      }
      const { meta, body } = parsed;

      for (const reqField of ["slug", "title", "description", "category", "publishedAt", "status", "author"]) {
        if (!meta[reqField] || String(meta[reqField]).trim() === "") {
          fail(`[${file}] 必須項目 '${reqField}' が不足しています。`);
        }
      }

      if (meta.slug) {
        if (!/^[a-z0-9-]+$/.test(String(meta.slug))) {
          fail(`[${file}] slug '${meta.slug}' は半角英小文字・数字・ハイフンのみ使用できます。`);
        }
        if (seenLocalSlugs.has(meta.slug)) {
          fail(`[${file}] slug '${meta.slug}' が ${seenLocalSlugs.get(meta.slug)} と重複しています。`);
        } else {
          seenLocalSlugs.set(meta.slug, file);
        }
        if (pwaSlugs.has(meta.slug)) {
          fail(`[${file}] slug '${meta.slug}' は PWA既存記事と重複しています（無条件複製禁止）。`);
        }
      }

      if (meta.category && !validCategoryIds.has(meta.category)) {
        fail(`[${file}] category '${meta.category}' は categories.json に存在しません。`);
      }

      if (meta.publishedAt && !/^\d{4}-\d{2}-\d{2}$/.test(String(meta.publishedAt))) {
        fail(`[${file}] publishedAt '${meta.publishedAt}' は YYYY-MM-DD 形式で指定してください。`);
      }

      if (!["draft", "published"].includes(String(meta.status))) {
        fail(`[${file}] status '${meta.status}' は 'draft' または 'published' を指定してください。`);
      }

      if (Array.isArray(meta.youtubeVideoIds)) {
        for (const vid of meta.youtubeVideoIds) {
          if (!validVideoIds.has(vid)) {
            fail(`[${file}] youtubeVideoIds '${vid}' は content/videos.json に存在しません。`);
          }
        }
      }

      if (meta.image && String(meta.image).startsWith("/")) {
        const imgPath = path.join(ROOT_DIR, String(meta.image).slice(1));
        if (!fs.existsSync(imgPath)) {
          if (meta.status === "published") {
            fail(`[${file}] 画像ファイルが見つかりません: ${meta.image}`);
          } else if (file !== "_draft-template.md") {
            warn(`[${file}] 下書き記事の画像ファイルが未配置です: ${meta.image}`);
          }
        }
      }

      if (meta.status === "published" && meta.slug !== "about-nova-media") {
        if (!meta.sourcePublishedAt || !/^\d{4}-\d{2}(-\d{2})?$/.test(String(meta.sourcePublishedAt))) {
          fail(`[${file}] 公開科学記事には sourcePublishedAt (YYYY-MM-DD または YYYY-MM) が必須です。`);
        }
        if (String(meta.image || "") === "/images/optimized/og-image.jpg") {
          warn(`[${file}] 共通キービジュアルではなく個別のテーマ画像を推奨します。`);
        }
        if (meta.image && (!meta.imageCredit || !meta.imageSourceUrl || !meta.imageLicense)) {
          fail(`[${file}] 画像を設定した公開科学記事には imageCredit / imageSourceUrl / imageLicense が必須です。`);
        }
        if (meta.imageLicenseUrl && !/^https:\/\//i.test(meta.imageLicenseUrl)) {
          fail(`[${file}] imageLicenseUrl には配布元の HTTPS URL を指定してください。`);
        }
      }

      if (meta.status === "published") {
        publishedSlugs.push(meta.slug);
        if (meta.title) {
          const normTitle = String(meta.title).trim();
          if (seenTitles.has(normTitle)) {
            fail(`[${file}] 記事タイトルが '${seenTitles.get(normTitle)}' と重複しています。`);
          } else {
            seenTitles.set(normTitle, file);
          }
        }
        const normBody = body.replace(/\s+/g, " ").trim();
        if (seenBodies.has(normBody)) {
          fail(`[${file}] 記事本文が '${seenBodies.get(normBody)}' と完全に重複しています。`);
        } else {
          seenBodies.set(normBody, file);
        }
        if (!Array.isArray(meta.sources) || meta.sources.length === 0) {
          fail(`[${file}] 公開記事には sources（一次情報リンク）が1件以上必須です。`);
        } else {
          for (const src of meta.sources) {
            if (!src.label || !src.url || !/^https?:\/\//.test(src.url)) {
              fail(`[${file}] sources の label または url が不正です: ${JSON.stringify(src)}`);
            } else if (/^https?:\/\/[^/]+\/?$/.test(src.url)) {
              warn(`[${file}] 参考文献URLがトップページのみです（個別記事/リリースURLを推奨）: ${src.url}`);
            }
          }
        }
        const h2Count = (body.match(/^##\s+/gm) || []).length;
        if (h2Count < 2) {
          fail(`[${file}] 公開記事には見出し (## ) が2つ以上必要です (現在 ${h2Count})。`);
        }
        if (body.length < 600) {
          warn(`[${file}] 本文が600文字未満です (${body.length} 文字)。価値の低いコンテンツ判定を避けるため加筆を推奨します。`);
        }
      } else if (meta.status === "draft") {
        draftSlugs.push(meta.slug);
      }
    }
  }

  // 2. Validate dist/ output
  if (!fs.existsSync(DIST_DIR)) {
    fail("dist/ ディレクトリが存在しません。先に build-site.mjs を実行してください。");
  } else {
    const searchIndex = readJson(path.join(DIST_DIR, "search-index.json"));
    const sitemapXml = fs.readFileSync(path.join(DIST_DIR, "sitemap.xml"), "utf8");
    const sitemapUrls = [...sitemapXml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
    const sitemapSet = new Set(sitemapUrls);
    const expectedSitemap = new Set();
    const baseUrl = siteConfig.baseUrl.replace(/\/$/, "");
    if (sitemapSet.size !== sitemapUrls.length) fail("sitemap.xml に重複URLがあります。");
    if (!siteConfig.ads?.verification?.adsTxtEnabled && fs.existsSync(path.join(DIST_DIR, "ads.txt"))) {
      fail("ads.txt が無効時に出力されています。");
    }

    for (const draftSlug of draftSlugs) {
      if (fs.existsSync(path.join(DIST_DIR, "articles", draftSlug))) {
        fail(`下書き記事 '${draftSlug}' が dist/articles/ に出力されています。`);
      }
      if (searchIndex.some((item) => item.slug === draftSlug)) {
        fail(`下書き記事 '${draftSlug}' が search-index.json に含まれています。`);
      }
      if (sitemapXml.includes(`/articles/${draftSlug}/`)) {
        fail(`下書き記事 '${draftSlug}' が sitemap.xml に含まれています。`);
      }
    }

    for (const pubSlug of publishedSlugs) {
      if (!sitemapXml.includes(`/articles/${pubSlug}/`)) {
        fail(`公開記事 '${pubSlug}' が sitemap.xml に含まれていません（孤立ページ）。`);
      }
      if (!searchIndex.some((item) => item.slug === pubSlug)) {
        fail(`公開記事 '${pubSlug}' が search-index.json に含まれていません。`);
      }
    }

    const noAdPages = new Set([
      "search/index.html",
      "404.html",
      "privacy.html",
      "terms.html",
      "support.html"
    ]);

    const allFiles = collectFiles(DIST_DIR);
    for (const file of allFiles) {
      const rel = path.relative(DIST_DIR, file);
      if (/(^|\/)(content|scripts|_archive|\.[^/]+)(\/|$)|\.(md|pdf|docx|toml|sh)$/i.test(rel)) {
        fail(`内部ファイルが公開成果物に含まれています: ${rel}`);
      }
    }
    const htmlFiles = allFiles.filter((file) => file.endsWith(".html"));
    const htmlByPath = new Map(htmlFiles.map((file) => [file, fs.readFileSync(file, "utf8")]));
    for (const htmlFile of htmlFiles) {
      const rel = path.relative(DIST_DIR, htmlFile);
      const html = htmlByPath.get(htmlFile);

      // Skip redirect-only NOVA.html and Google verification file for full SEO checks
      if (rel !== "NOVA.html" && !rel.startsWith("google")) {
        if (!/<title>[^<]+<\/title>/i.test(html)) fail(`[${rel}] <title> が不足しています。`);
        if (!/<meta name="description" content="[^"]+"/i.test(html)) fail(`[${rel}] meta description が不足しています。`);
        if (!/<h1[\s>]/i.test(html)) fail(`[${rel}] <h1> が不足しています。`);
        const expectedUrl = `${baseUrl}/${rel.replace(/(^|\/)index\.html$/, "$1")}`;
        const canonicals = [...html.matchAll(/<link rel="canonical" href="([^"]+)"/gi)];
        if (canonicals.length !== 1 || canonicals[0][1] !== expectedUrl) {
          fail(`[${rel}] canonical URL が配信パスと一致していません。`);
        }
        if (!/<meta name="robots" content="noindex\b/i.test(html)) expectedSitemap.add(expectedUrl);
        for (const field of ["og:title", "og:description", "og:image", "og:url", "twitter:card"]) {
          if (!html.includes(`="${field}" content="`)) fail(`[${rel}] ${field} が不足しています。`);
        }
      }

      // Ad-disabled check OR Ad-excluded page check (search, 404, legal, support)
      if (!siteConfig.ads?.enabled || noAdPages.has(rel)) {
        if (/nova-ad-slot/i.test(html)) {
          fail(`[${rel}] 広告非表示対象または広告無効時に広告枠が出力されています。`);
        }
      }
      if ((!siteConfig.ads?.enabled && !siteConfig.ads?.verification?.enabled) || noAdPages.has(rel)) {
        if (/adsbygoogle|googlesyndication|google-adsense-account|doubleclick\.net/i.test(html)) {
          fail(`[${rel}] 広告非表示対象または審査コード無効時にAdSenseコードが出力されています。`);
        }
      }

      // Internal link & asset check
      const attrRegex = /\b(?:href|src)="([^"]+)"/g;
      let m;
      while ((m = attrRegex.exec(html)) !== null) {
        const ref = m[1].replaceAll("&amp;", "&");
        if (
          ref.startsWith("mailto:") ||
          ref.startsWith("data:")
        ) {
          continue;
        }
        if (/^(https?:)?\/\//i.test(ref) && !ref.startsWith(`${baseUrl}/`)) continue;
        const localRef = ref.startsWith(`${baseUrl}/`) ? ref.slice(baseUrl.length) : ref;
        const resolved = localRef.startsWith("#") ? htmlFile : resolveDistTarget(localRef, htmlFile);
        if (!resolved) {
          fail(`[${rel}] 壊れた内部リンク/アセット参照: ${ref}`);
        }
        const fragment = localRef.split("#")[1];
        if (fragment && htmlByPath.has(resolved) && !htmlByPath.get(resolved).includes(`id="${fragment}"`)) {
          fail(`[${rel}] 内部リンクの移動先IDがありません: ${ref}`);
        }
      }
    }
    for (const url of expectedSitemap) {
      if (!sitemapSet.has(url)) fail(`sitemap.xml に公開ページがありません: ${url}`);
    }
    for (const url of sitemapSet) {
      if (!expectedSitemap.has(url)) fail(`sitemap.xml に対象外のURLがあります: ${url}`);
    }
  }

  for (const w of warnings) console.warn(`[WARN] ${w}`);
  if (errors.length > 0) {
    for (const e of errors) console.error(`[ERROR] ${e}`);
    console.error(`\n[validate-site] 検証失敗: ${errors.length}件のエラー`);
    process.exit(1);
  }
  console.log(`[validate-site] 検証成功: エラー0件 (警告${warnings.length}件)`);
}

main();
