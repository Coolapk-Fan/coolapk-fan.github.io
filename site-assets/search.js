(() => {
  const inputs = document.querySelectorAll("[data-wiki-search]");
  if (!inputs.length) return;

  let indexPromise;
  const loadIndex = () => {
    if (!indexPromise) {
      indexPromise = fetch("/articles/search-index.json").then((response) => {
        if (!response.ok) throw new Error("Unable to load Wiki search index");
        return response.json();
      });
    }
    return indexPromise;
  };

  for (const input of inputs) {
    const results = input.parentElement.querySelector("[data-search-results]");
    let activeQuery = "";

    input.addEventListener("input", async () => {
      const query = input.value.trim().toLocaleLowerCase();
      activeQuery = query;
      results.replaceChildren();
      results.hidden = query.length < 2;
      if (results.hidden) return;

      const status = document.createElement("p");
      status.className = "search-status";
      status.textContent = "正在搜索…";
      results.append(status);

      try {
        const pages = await loadIndex();
        if (activeQuery !== query) return;
        const matches = pages
          .map((page) => ({
            ...page,
            titleMatch: page.title.toLocaleLowerCase().includes(query),
            textMatch: page.text.toLocaleLowerCase().includes(query),
          }))
          .filter((page) => page.titleMatch || page.textMatch)
          .sort((left, right) => Number(right.titleMatch) - Number(left.titleMatch))
          .slice(0, 12);

        results.replaceChildren();
        if (!matches.length) {
          status.textContent = "没有找到匹配内容";
          results.append(status);
          return;
        }

        for (const page of matches) {
          const link = document.createElement("a");
          link.className = "search-result";
          link.href = page.href;
          const title = document.createElement("strong");
          title.textContent = page.title;
          const excerpt = document.createElement("span");
          excerpt.textContent = page.text.slice(0, 130);
          link.append(title, excerpt);
          results.append(link);
        }
      } catch {
        results.replaceChildren();
        status.textContent = "搜索暂时不可用，请稍后重试";
        results.append(status);
      }
    });

    input.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        input.value = "";
        results.replaceChildren();
        results.hidden = true;
      }
    });
  }
})();
