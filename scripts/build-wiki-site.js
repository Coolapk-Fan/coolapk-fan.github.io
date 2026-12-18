const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const MarkdownIt = require("markdown-it");
const markdownItAnchor = require("markdown-it-anchor");

const repositoryRoot = path.resolve(__dirname, "..");
const wikiOutput = path.join(repositoryRoot, "articles");
const sourceRoot = process.argv[2] ? path.resolve(process.argv[2]) : "";
const publicWikiPath = "/articles";
const publicAssetsPath = "/site-assets";

if (!sourceRoot || !fs.existsSync(sourceRoot)) {
  console.error("Usage: npm run build:wiki -- <path-to-cloned-wiki-repository>");
  process.exit(1);
}

const files = walk(sourceRoot);
const pageFiles = files
  .filter((file) => file.toLowerCase().endsWith(".md"))
  .filter((file) => !/^_(footer|sidebar)\.md$/i.test(path.basename(file)))
  .sort((left, right) => left.localeCompare(right, "zh-CN"));

if (pageFiles.length === 0) {
  throw new Error(`No Wiki Markdown pages found in ${sourceRoot}`);
}

const pages = pageFiles.map((file) => {
  const sourcePath = path.join(sourceRoot, file);
  const title = path.basename(file, path.extname(file));
  const fileName = createPageFileName(title);
  return {
    file,
    sourcePath,
    title,
    fileName,
    href: `${publicWikiPath}/pages/${encodeFileName(fileName)}`,
    source: fs.readFileSync(sourcePath, "utf8").replace(/^\uFEFF/, ""),
  };
});

const pagesByKey = new Map();
for (const page of pages) {
  pagesByKey.set(normalizeTitle(page.title), page);
  pagesByKey.set(normalizeTitle(`${page.title}.md`), page);
}

fs.rmSync(path.join(repositoryRoot, "wiki"), { recursive: true, force: true });
fs.rmSync(wikiOutput, { recursive: true, force: true });
fs.mkdirSync(path.join(wikiOutput, "pages"), { recursive: true });
fs.mkdirSync(path.join(wikiOutput, "assets"), { recursive: true });
fs.mkdirSync(path.join(wikiOutput, "media"), { recursive: true });
fs.copyFileSync(
  path.join(repositoryRoot, "site-assets", "site.css"),
  path.join(wikiOutput, "assets", "site.css"),
);
fs.copyFileSync(
  path.join(repositoryRoot, "site-assets", "search.js"),
  path.join(wikiOutput, "assets", "search.js"),
);

const markdown = new MarkdownIt({
  html: false,
  linkify: true,
  typographer: false,
}).use(markdownItAnchor, {
  slugify: createHeadingSlug,
});

const defaultLinkOpen =
  markdown.renderer.rules.link_open ||
  ((tokens, index, options, env, renderer) =>
    renderer.renderToken(tokens, index, options));
markdown.renderer.rules.link_open = (tokens, index, options, env, renderer) => {
  const token = tokens[index];
  const href = token.attrGet("href");
  if (href) {
    token.attrSet("href", rewriteWikiLink(href));
    if (/^https?:\/\//i.test(token.attrGet("href"))) {
      token.attrSet("target", "_blank");
      token.attrSet("rel", "noopener noreferrer");
    }
  }
  return defaultLinkOpen(tokens, index, options, env, renderer);
};

const defaultImage =
  markdown.renderer.rules.image ||
  ((tokens, index, options, env, renderer) =>
    renderer.renderToken(tokens, index, options));
markdown.renderer.rules.image = (tokens, index, options, env, renderer) => {
  const token = tokens[index];
  const src = token.attrGet("src");
  if (src) {
    token.attrSet("src", copyLocalMedia(src));
  }
  return defaultImage(tokens, index, options, env, renderer);
};

const searchEntries = [];
for (const page of pages) {
  const rendered = markdown.render(page.source);
  const plainText = toPlainText(rendered);
  searchEntries.push({
    title: page.title,
    href: page.href,
    text: plainText,
  });

  const html = renderPage({
    title: page.title,
    body: `<article class="wiki-article">${rendered}</article>`,
    activeHref: page.href,
  });
  fs.writeFileSync(
    path.join(wikiOutput, "pages", page.fileName),
    html,
    "utf8",
  );
}

const homePage = pages.find((page) => page.title.toLowerCase() === "home");
const homeContent = homePage
  ? markdown.render(homePage.source)
  : `<h1>酷安维基</h1><p>欢迎来到酷安维基。</p>`;

fs.writeFileSync(
  path.join(wikiOutput, "index.html"),
  renderPage({
    title: "酷安维基",
    body: `<article class="wiki-article">${homeContent}</article>${renderDirectory(pages)}`,
    activeHref: `${publicWikiPath}/`,
    home: true,
  }),
  "utf8",
);

fs.writeFileSync(
  path.join(wikiOutput, "search-index.json"),
  JSON.stringify(searchEntries),
  "utf8",
);
copyMediaFiles(files);
fs.writeFileSync(path.join(repositoryRoot, ".nojekyll"), "", "utf8");
fs.writeFileSync(path.join(repositoryRoot, "index.html"), renderLanding(searchEntries), "utf8");

console.log(`Generated ${pages.length} Wiki pages in ${wikiOutput}`);

function walk(directory, relativeDirectory = "") {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const relativePath = path.join(relativeDirectory, entry.name);
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === ".git") return [];
      return walk(absolutePath, relativePath);
    }
    return [relativePath];
  });
}

function normalizeTitle(value) {
  let decoded = value;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    // Keep the original value when a Wiki link contains malformed escaping.
  }
  return decoded
    .replace(/\\/g, "/")
    .replace(/^.*\//, "")
    .replace(/\.md$/i, "")
    .normalize("NFKC")
    .trim()
    .toLocaleLowerCase("zh-CN");
}

function rewriteWikiLink(href) {
  let targetPath = href;
  let suffix = "";
  let absoluteUrl;

  try {
    absoluteUrl = new URL(href);
  } catch {
    absoluteUrl = null;
  }

  if (absoluteUrl) {
    if (
      absoluteUrl.hostname.toLowerCase() !== "github.com" ||
      !absoluteUrl.pathname.startsWith("/Coolapk-Fan/wiki/wiki/")
    ) {
      return href;
    }
    targetPath = absoluteUrl.pathname.slice("/Coolapk-Fan/wiki/wiki/".length);
    suffix = `${absoluteUrl.search}${absoluteUrl.hash}`;
  } else {
    if (href.startsWith("#") || href.startsWith("//")) return href;
    const queryIndex = href.search(/[?#]/);
    if (queryIndex >= 0) {
      targetPath = href.slice(0, queryIndex);
      suffix = href.slice(queryIndex);
    }
    targetPath = targetPath.replace(/^\/wiki\//, "").replace(/^\.?\//, "");
  }

  const page = pagesByKey.get(normalizeTitle(targetPath));
  return page ? `${page.href}${suffix}` : href;
}

function copyLocalMedia(src) {
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(src)) return src;
  let cleanPath = src.split(/[?#]/, 1)[0];
  try {
    cleanPath = decodeURIComponent(cleanPath);
  } catch {
    return src;
  }
  cleanPath = cleanPath.replace(/^\/+/, "");
  const resolvedPath = path.resolve(sourceRoot, cleanPath);
  if (!resolvedPath.startsWith(`${sourceRoot}${path.sep}`) || !fs.existsSync(resolvedPath)) {
    return src;
  }
  const relativePath = path.relative(sourceRoot, resolvedPath);
  const destination = path.join(wikiOutput, "media", relativePath);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(resolvedPath, destination);
  return `${publicWikiPath}/media/${encodePath(relativePath)}`;
}

function copyMediaFiles(sourceFiles) {
  for (const file of sourceFiles) {
    if (file.toLowerCase().endsWith(".md")) continue;
    const destination = path.join(wikiOutput, "media", file);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(path.join(sourceRoot, file), destination);
  }
}

function encodeFileName(name) {
  return encodeURIComponent(name).replace(/[!'()*]/g, (character) =>
    `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function createPageFileName(title) {
  const readableSlug = Array.from(
    title
      .normalize("NFKC")
      .toLocaleLowerCase("zh-CN")
      .replace(/[^\p{L}\p{N}-]+/gu, "-")
      .replace(/^-+|-+$/g, ""),
  )
    .slice(0, 72)
    .join("");
  const uniqueSuffix = crypto.createHash("sha1").update(title).digest("hex").slice(0, 8);
  return `${readableSlug || "page"}-${uniqueSuffix}.html`;
}

function encodePath(value) {
  return value.split(path.sep).map(encodeFileName).join("/");
}

function createHeadingSlug(text) {
  return text
    .toLocaleLowerCase("en")
    .trim()
    .replace(/[^\p{L}\p{N}_\-\s]/gu, "")
    .replace(/\s+/g, "-");
}

function toPlainText(html) {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (character) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });
}

function renderDirectory(pageList) {
  const entries = pageList
    .map(
      (page) =>
        `<li><a href="${page.href}">${escapeHtml(page.title)}</a></li>`,
    )
    .join("");
  return `<section class="directory" id="wiki-directory"><div class="section-heading"><span class="section-kicker">WIKI INDEX</span><h2>全部页面</h2><span class="page-count">${pageList.length} 篇</span></div><ul class="directory-list">${entries}</ul></section>`;
}

function renderSidebar(activeHref) {
  const entries = pages
    .map(
      (page) =>
        `<li><a class="${page.href === activeHref ? "active" : ""}" href="${page.href}">${escapeHtml(page.title)}</a></li>`,
    )
    .join("");
  return `<aside class="wiki-sidebar"><div class="sidebar-title"><span class="pixel-dot"></span>维基目录</div><ul>${entries}</ul></aside>`;
}

function renderSearch() {
  return `<div class="search-wrap"><label class="sr-only" for="wiki-search">搜索维基</label><input id="wiki-search" type="search" data-wiki-search placeholder="搜索页面标题或内容…" autocomplete="off"><span class="search-shortcut">⌕</span><div class="search-results" data-search-results hidden></div></div>`;
}

function renderPage({ title, body, activeHref, home = false }) {
  const safeTitle = escapeHtml(title);
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#18354b">
  <meta name="description" content="酷安维基 - 人人可编辑的酷安百科全书">
  <title>${safeTitle} - 酷安维基</title>
  <link rel="stylesheet" href="${publicAssetsPath}/site.css">
</head>
<body>
  <header class="site-header">
    <div class="header-inner">
      <a class="brand" href="${publicWikiPath}/"><span class="brand-mark">酷</span><span><strong>酷安维基</strong><small>人人可编辑的酷安百科全书</small></span></a>
      <nav class="top-nav"><a class="${home ? "selected" : ""}" href="${publicWikiPath}/">首页</a><a href="${publicWikiPath}/#wiki-directory">目录</a><a href="https://github.com/Coolapk-Fan/wiki/wiki">原始 Wiki</a></nav>
    </div>
  </header>
  <div class="masthead"><div class="masthead-inner"><div><span class="eyebrow">COOLAPK COMMUNITY ENCYCLOPEDIA</span><h1>${home ? "酷安维基" : safeTitle}</h1><p>记录酷安社区与产品的知识、历史和故事。</p></div><div class="masthead-stamp">人人<br>可编辑</div></div></div>
  <main class="page-layout">
    ${renderSidebar(activeHref)}
    <section class="main-column">
      ${renderSearch()}
      <div class="paper-card">${body}</div>
      <footer class="site-footer"><p>本页面内容来自 <a href="https://github.com/Coolapk-Fan/wiki/wiki">Coolapk-Fan/wiki</a>，由 GitHub Actions 定期同步。</p><p class="copilot-credit">Generated with the assistance of GitHub Copilot.</p></footer>
    </section>
  </main>
  <script src="${publicAssetsPath}/search.js" defer></script>
</body>
</html>`;
}

function createExcerpt(text, maxLength) {
  const characters = Array.from(text.trim());
  if (characters.length <= maxLength) return characters.join("");
  return `${characters.slice(0, maxLength).join("").trimEnd()}…`;
}

function renderArticlePreviews(entries) {
  const previews = entries
    .map(({ title, href, text }) => {
      const excerpt =
        createExcerpt(text, 180) || "暂时没有可预览的文本内容。";
      return `<article class="article-preview"><h3><a href="${escapeHtml(href)}">${escapeHtml(title)}</a></h3><p>${escapeHtml(excerpt)}</p></article>`;
    })
    .join("");
  return `<section class="landing-previews" id="article-previews"><div class="section-heading"><div><span class="section-kicker">ARTICLE PREVIEWS</span><h2>文章预览</h2></div><span class="page-count">${entries.length} 篇</span></div><div class="article-preview-list">${previews}</div></section>`;
}

function renderLanding(entries) {
  const body = `<section class="landing-card"><span class="section-kicker">WELCOME BACK</span><h2>酷安维基，重新出发。</h2><p>一个人人可编辑的酷安百科全书。这里收录社区规范、产品知识、版本记录与酷安故事。</p><div class="landing-actions"><a class="button button-primary" href="${publicWikiPath}/">进入维基 <span aria-hidden="true">→</span></a><a class="button button-secondary" href="https://github.com/Coolapk-Fan/wiki/wiki">访问原始 Wiki</a></div><div class="landing-stats"><div><strong>${entries.length}</strong><span>篇 Wiki 页面</span></div><div><strong>定时</strong><span>自动同步更新</span></div><div><strong>开放</strong><span>社区共同维护</span></div></div></section><section class="landing-search"><div class="section-heading"><div><span class="section-kicker">FIND SOMETHING</span><h2>你想了解什么？</h2></div></div>${renderSearch()}</section>${renderArticlePreviews(entries)}<p class="landing-note">这是酷安维基的静态镜像站。编辑和贡献请前往 <a href="https://github.com/Coolapk-Fan/wiki/wiki">GitHub Wiki</a>。</p>`;
  const html = renderPage({
    title: "酷安维基",
    body,
    activeHref: `${publicWikiPath}/`,
    home: true,
  }).replace(
    `<section class="main-column">`,
    `<section class="main-column landing-column">`,
  );
  return html;
}
