(() => {
  const appUrl = "https://space-nova-pwa.netlify.app/app.html";

  // Preserve GA4 pwa_open event tracking for links to NOVA Web App
  function trackAppOpen(event) {
    if (event.defaultPrevented || (event.type === "auxclick" && event.button !== 1)) return;
    const link = event.target.closest?.("a[href]");
    if (!link || link.href !== appUrl || typeof window.gtag !== "function") return;

    const location = link.closest(".media-header")
      ? "header"
      : link.closest(".media-sidebar")
        ? "sidebar"
        : link.closest(".media-footer")
          ? "footer"
          : "content";

    const sameTab =
      event.type === "click" &&
      event.button === 0 &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.shiftKey &&
      !event.altKey &&
      (!link.target || link.target === "_self");

    let navigated = false;
    const navigate = () => {
      if (!sameTab || navigated) return;
      navigated = true;
      window.location.assign(link.href);
    };

    if (sameTab) {
      event.preventDefault();
      window.setTimeout(navigate, 550);
    }

    try {
      window.gtag("event", "pwa_open", {
        send_to: "G-BCL8Q9KKXL",
        link_url: appUrl,
        button_location: location,
        site_language: document.documentElement.lang || "ja",
        event_callback: navigate,
        event_timeout: 500
      });
    } catch (_) {
      navigate();
    }
  }

  document.addEventListener("click", trackAppOpen);
  document.addEventListener("auxclick", trackAppOpen);

  // Mobile Menu Drawer
  const menuToggle = document.querySelector("[data-menu-toggle]");
  const mobileDrawer = document.getElementById("mobileMenu");
  if (menuToggle && mobileDrawer) {
    const closeDrawer = () => {
      mobileDrawer.hidden = true;
      menuToggle.setAttribute("aria-expanded", "false");
    };

    menuToggle.addEventListener("click", () => {
      const nextOpen = mobileDrawer.hidden;
      mobileDrawer.hidden = !nextOpen;
      menuToggle.setAttribute("aria-expanded", String(nextOpen));
      if (nextOpen) {
        const input = mobileDrawer.querySelector('input[type="search"]');
        input?.focus();
      }
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !mobileDrawer.hidden) {
        closeDrawer();
        menuToggle.focus();
      }
    });

    mobileDrawer.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", closeDrawer);
    });
  }

  // Client-side Site Search (on /search/)
  const searchForm = document.getElementById("siteSearchForm");
  const searchInput = document.getElementById("siteSearchInput");
  const searchResults = document.getElementById("searchResults");
  const searchStatus = document.getElementById("searchStatus");

  if (searchForm && searchInput && searchResults && searchStatus) {
    const escapeHtml = (value) =>
      String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");

    let cachedIndex = null;

    async function loadIndex() {
      if (cachedIndex) return cachedIndex;
      const response = await fetch("/search-index.json");
      if (!response.ok) throw new Error("Failed to load search index");
      cachedIndex = await response.json();
      return cachedIndex;
    }

    function renderResults(items, query) {
      const trimmed = query.trim();
      if (!trimmed) {
        searchStatus.textContent = `公開中の全${items.length}件の記事・解説を表示しています。キーワードで絞り込めます。`;
      } else {
        searchStatus.textContent = `「${trimmed}」の検索結果: ${items.length}件`;
      }

      if (items.length === 0) {
        searchResults.innerHTML =
          '<div class="info-panel">該当する記事が見つかりませんでした。別のキーワード（例：火星、ブラックホール、月、はやぶさ2、太陽系）でお試しください。</div>';
        return;
      }

      searchResults.innerHTML = items
        .map((item) => {
          const isPwa = item.sourceType === "pwa";
          const targetAttr = isPwa ? ' target="_blank" rel="noopener noreferrer"' : "";
          const badge = isPwa ? '<span class="badge badge-pwa">PWA解説記事</span>' : "";
          return `
            <article class="article-card">
              <div>
                <div class="card-meta">
                  <span class="badge">${escapeHtml(item.categoryName)}</span>
                  ${badge}
                  <span>${escapeHtml(item.publishedAt)}</span>
                </div>
                <h3><a href="${escapeHtml(item.url)}"${targetAttr}>${escapeHtml(item.title)}</a></h3>
                <p>${escapeHtml(item.description)}</p>
              </div>
              <div class="card-footer">
                <span>${escapeHtml(item.sourcesLabel || "")}</span>
                <a class="card-cta" href="${escapeHtml(item.url)}"${targetAttr}>${isPwa ? "PWAで読む ↗" : "記事を読む →"}</a>
              </div>
            </article>
          `;
        })
        .join("");
    }

    async function executeSearch(query) {
      try {
        const index = await loadIndex();
        const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
        const filtered =
          terms.length === 0
            ? index
            : index.filter((item) => {
                const haystack = [
                  item.title,
                  item.description,
                  item.categoryName,
                  ...(item.tags || [])
                ]
                  .join(" ")
                  .toLowerCase();
                return terms.every((term) => haystack.includes(term));
              });
        renderResults(filtered, query);
      } catch (err) {
        searchStatus.textContent = "検索インデックスの読み込みに失敗しました。";
      }
    }

    const params = new URLSearchParams(window.location.search);
    const initialQuery = params.get("q") || "";
    searchInput.value = initialQuery;
    executeSearch(initialQuery);

    searchForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const q = searchInput.value;
      const nextUrl = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : window.location.pathname;
      window.history.replaceState(null, "", nextUrl);
      executeSearch(q);
    });
  }
})();
