document.addEventListener('DOMContentLoaded', async () => {
  const {
    request,
    refreshCurrentUser,
    requireRole,
    el,
    clearEl,
    showMessage,
    formatDateTime,
    statusBadge,
  } = window.API;

  const msgBox = document.getElementById('page-message');
  const loadingEl = document.getElementById('loading');
  const listEl = document.getElementById('articles-list');
  const emptyEl = document.getElementById('empty-state');
  const paginationEl = document.getElementById('pagination');

  await refreshCurrentUser();
  if (window.Nav) window.Nav.renderNavbar();
  const user = requireRole(['reporter', 'editor'], msgBox);
  if (!user) {
    loadingEl.classList.add('hidden');
    return;
  }
  const isEditor = user.role === 'editor';

  let currentPage = 1;

  async function publishDraft(article, btn) {
    showMessage(msgBox, null);
    btn.disabled = true;
    btn.textContent = 'Publishing...';
    try {
      const res = await request(`/api/articles/${encodeURIComponent(article._id)}/publish`, {
        method: 'POST',
      });
      if (res && res.feedUpdated === false) {
        showMessage(
          msgBox,
          'warning',
          'Published, but the RSS feed could not be updated. Use Regenerate RSS Feed to retry.'
        );
      } else {
        showMessage(msgBox, 'success', `Published "${article.headline}".`);
      }
      await loadMyArticles(currentPage);
    } catch (err) {
      showMessage(msgBox, 'error', err.message);
      btn.disabled = false;
      btn.textContent = 'Publish';
    }
  }

  async function submitArticle(article, btn) {
    showMessage(msgBox, null);
    btn.disabled = true;
    btn.textContent = 'Submitting...';
    try {
      await request(`/api/articles/${encodeURIComponent(article._id)}/submit`, {
        method: 'POST',
      });
      showMessage(msgBox, 'success', `Submitted "${article.headline}" for editorial review.`);
      await loadMyArticles(currentPage);
    } catch (err) {
      showMessage(msgBox, 'error', err.message);
      btn.disabled = false;
      btn.textContent = 'Submit';
    }
  }

  function renderItem(article) {
    const canEdit = isEditor || article.status === 'draft' || article.status === 'returned';
    const actions = [
      el('a', {
        href: `/article.html?id=${encodeURIComponent(article._id)}`,
        className: 'btn btn-secondary btn-sm',
        text: 'View',
      }),
    ];

    if (canEdit) {
      actions.unshift(
        el('a', {
          href: `/article-form.html?id=${encodeURIComponent(article._id)}`,
          className: 'btn btn-secondary btn-sm',
          text: 'Edit',
        })
      );
      if (isEditor) {
        if (article.status === 'draft') {
          const publishBtn = el('button', {
            type: 'button',
            className: 'btn btn-success btn-sm',
            text: 'Publish',
          });
          publishBtn.addEventListener('click', () => publishDraft(article, publishBtn));
          actions.push(publishBtn);
        }
      } else {
        const submitBtn = el('button', {
          type: 'button',
          className: 'btn btn-primary btn-sm',
          text: 'Submit',
        });
        submitBtn.addEventListener('click', () => submitArticle(article, submitBtn));
        actions.push(submitBtn);
      }
    }

    const bodyChildren = [
      el('div', { className: 'meta-row' },
        statusBadge(article.status),
        el('span', {
          className: 'section-label',
          text: article.section ? article.section.name : 'Uncategorized',
        }),
        el('span', { text: `v${article.currentVersion || 1}` }),
        el('span', { text: `Updated ${formatDateTime(article.updatedAt)}` }),
        article.status === 'published'
          ? el('span', { text: `${article.views || 0} views` })
          : null
      ),
      el('h2', {
        style: 'margin:0.4rem 0 0;font-family:var(--font-serif);font-size:1.25rem;',
        text: article.headline,
      }),
    ];

    if (article.status === 'returned' && article.returnNote) {
      bodyChildren.push(
        el('div', { className: 'return-note-box' },
          el('strong', { text: 'Editor return note: ' }),
          el('span', { text: article.returnNote })
        )
      );
    }

    bodyChildren.push(el('div', { className: 'btn-row mt-2' }, actions));

    return el('div', { className: 'card' }, bodyChildren);
  }

  function renderPagination(pagination) {
    clearEl(paginationEl);
    if (!pagination || pagination.totalPages <= 1) {
      paginationEl.classList.add('hidden');
      return;
    }

    paginationEl.classList.remove('hidden');
    paginationEl.appendChild(
      el('span', {
        text: `Page ${pagination.page} of ${pagination.totalPages} (${pagination.total} articles)`,
      })
    );
    paginationEl.appendChild(
      el('div', { className: 'btn-row' },
        el('button', {
          type: 'button',
          className: 'btn btn-secondary btn-sm',
          text: 'Previous',
          disabled: pagination.page <= 1,
          onClick: () => loadMyArticles(pagination.page - 1),
        }),
        el('button', {
          type: 'button',
          className: 'btn btn-secondary btn-sm',
          text: 'Next',
          disabled: pagination.page >= pagination.totalPages,
          onClick: () => loadMyArticles(pagination.page + 1),
        })
      )
    );
  }

  async function loadMyArticles(page = 1) {
    currentPage = page;
    loadingEl.classList.remove('hidden');
    emptyEl.classList.add('hidden');
    paginationEl.classList.add('hidden');
    clearEl(listEl);

    try {
      const data = await request(
        `/api/articles?author=${encodeURIComponent(user._id)}&page=${page}&limit=10`
      );
      const articles = data.data || [];

      if (articles.length === 0) {
        emptyEl.classList.remove('hidden');
      } else {
        for (const article of articles) {
          listEl.appendChild(renderItem(article));
        }
      }
      renderPagination(data.pagination);
    } catch (err) {
      showMessage(msgBox, 'error', err.message);
    } finally {
      loadingEl.classList.add('hidden');
    }
  }

  await loadMyArticles(1);
});
