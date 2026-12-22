document.addEventListener('DOMContentLoaded', async () => {
  const { request, el, clearEl, showMessage, formatDate } = window.API;

  const msgBox = document.getElementById('page-message');
  const form = document.getElementById('filter-form');
  const resetBtn = document.getElementById('reset-btn');
  const listEl = document.getElementById('articles-list');
  const loadingEl = document.getElementById('loading');
  const emptyEl = document.getElementById('empty-state');
  const paginationEl = document.getElementById('pagination');

  const sectionSelect = document.getElementById('section');
  const tagSelect = document.getElementById('tag');
  const authorSelect = document.getElementById('author');

  const PAGE_LIMIT = 9;
  let currentPage = 1;

  function populateSelect(select, items, valueKey, labelKey) {
    for (const item of items) {
      select.appendChild(el('option', { value: item[valueKey], text: item[labelKey] }));
    }
  }

  async function loadFilters() {
    try {
      const [sectionsRes, tagsRes, authorsRes] = await Promise.all([
        request('/api/sections'),
        request('/api/tags'),
        request('/api/authors'),
      ]);
      populateSelect(sectionSelect, sectionsRes.data || [], 'slug', 'name');
      populateSelect(tagSelect, tagsRes.data || [], 'slug', 'name');
      populateSelect(authorSelect, authorsRes.data || [], '_id', 'name');
    } catch (err) {
      showMessage(msgBox, 'error', `Failed to load filter options: ${err.message}`);
    }
  }

  function buildQueryParams(page) {
    const params = new URLSearchParams();
    params.set('status', 'published');
    params.set('page', String(page));
    params.set('limit', String(PAGE_LIMIT));

    const q = document.getElementById('q').value.trim();
    const section = sectionSelect.value;
    const tag = tagSelect.value;
    const author = authorSelect.value;
    const publishedFrom = document.getElementById('publishedFrom').value;
    const publishedTo = document.getElementById('publishedTo').value;
    const sort = document.getElementById('sort').value;
    const order = document.getElementById('order').value;

    if (q) params.set('q', q);
    if (section) params.set('section', section);
    if (tag) params.set('tag', tag);
    if (author) params.set('author', author);
    if (publishedFrom) params.set('publishedFrom', `${publishedFrom}T00:00:00.000Z`);
    if (publishedTo) params.set('publishedTo', `${publishedTo}T23:59:59.999Z`);
    if (sort) params.set('sort', sort);
    if (order) params.set('order', order);

    return params;
  }

  function excerpt(text, maxLen = 150) {
    if (!text) return '';
    return text.length > maxLen ? `${text.slice(0, maxLen).trim()}...` : text;
  }

  function renderArticleCard(article) {
    const articleUrl = `/article.html?id=${encodeURIComponent(article._id)}`;
    const children = [];

    if (article.image && article.image.filename) {
      children.push(
        el('a', { href: articleUrl },
          el('img', {
            className: 'article-card-img',
            src: `/api/articles/${encodeURIComponent(article._id)}/image`,
            alt: article.headline,
            loading: 'lazy',
          })
        )
      );
    }

    children.push(
      el('div', {
        className: 'section-label',
        text: article.section ? article.section.name : 'Uncategorized',
      }),
      el('h2', {}, el('a', { href: articleUrl, text: article.headline })),
      el('p', { className: 'article-excerpt', text: excerpt(article.body) })
    );

    if (Array.isArray(article.tags) && article.tags.length > 0) {
      children.push(
        el(
          'div',
          { className: 'tag-list' },
          article.tags.map((t) => el('span', { className: 'tag-chip', text: t.name }))
        )
      );
    }

    children.push(
      el(
        'div',
        { className: 'meta-row' },
        el('span', { text: article.author ? article.author.name : 'Unknown' }),
        el('span', { text: formatDate(article.publishedAt) }),
        el('span', { text: `${article.views || 0} views` })
      )
    );

    return el('article', { className: 'card article-card' }, children);
  }

  function renderPagination(pagination) {
    clearEl(paginationEl);
    if (!pagination || pagination.totalPages <= 1) {
      paginationEl.classList.add('hidden');
      return;
    }

    paginationEl.classList.remove('hidden');
    const summary = el('span', {
      text: `Page ${pagination.page} of ${pagination.totalPages} (${pagination.total} articles)`,
    });

    const prevBtn = el('button', {
      type: 'button',
      className: 'btn btn-secondary btn-sm',
      text: 'Previous',
      disabled: pagination.page <= 1,
      onClick: () => loadArticles(pagination.page - 1),
    });

    const nextBtn = el('button', {
      type: 'button',
      className: 'btn btn-secondary btn-sm',
      text: 'Next',
      disabled: pagination.page >= pagination.totalPages,
      onClick: () => loadArticles(pagination.page + 1),
    });

    paginationEl.appendChild(summary);
    paginationEl.appendChild(el('div', { className: 'btn-row' }, prevBtn, nextBtn));
  }

  async function loadArticles(page = 1) {
    currentPage = page;
    showMessage(msgBox, null);
    loadingEl.classList.remove('hidden');
    emptyEl.classList.add('hidden');
    paginationEl.classList.add('hidden');
    clearEl(listEl);

    try {
      const params = buildQueryParams(currentPage);
      const data = await request(`/api/articles?${params.toString()}`);
      const articles = data.data || [];

      if (articles.length === 0) {
        emptyEl.classList.remove('hidden');
      } else {
        for (const article of articles) {
          listEl.appendChild(renderArticleCard(article));
        }
      }
      renderPagination(data.pagination);
    } catch (err) {
      showMessage(msgBox, 'error', err.message);
    } finally {
      loadingEl.classList.add('hidden');
    }
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    loadArticles(1);
  });

  resetBtn.addEventListener('click', () => {
    form.reset();
    loadArticles(1);
  });

  await loadFilters();
  await loadArticles(1);
});
