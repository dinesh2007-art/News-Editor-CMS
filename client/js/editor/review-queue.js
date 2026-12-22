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
  const listEl = document.getElementById('queue-list');
  const emptyEl = document.getElementById('empty-state');
  const paginationEl = document.getElementById('pagination');
  const regenBtn = document.getElementById('regen-feed-btn');

  await refreshCurrentUser();
  if (window.Nav) window.Nav.renderNavbar();
  const user = requireRole(['editor'], msgBox);
  if (!user) {
    loadingEl.classList.add('hidden');
    regenBtn.disabled = true;
    return;
  }

  let currentPage = 1;

  regenBtn.addEventListener('click', async () => {
    showMessage(msgBox, null);
    regenBtn.disabled = true;
    regenBtn.textContent = 'Regenerating...';
    try {
      const res = await request('/api/feed/generate', { method: 'POST' });
      showMessage(msgBox, 'success', `RSS feed regenerated (${res.itemCount} published articles).`);
    } catch (err) {
      showMessage(msgBox, 'error', err.message);
    } finally {
      regenBtn.disabled = false;
      regenBtn.textContent = 'Regenerate RSS Feed';
    }
  });

  async function publishArticle(article, approveBtn) {
    showMessage(msgBox, null);
    approveBtn.disabled = true;
    approveBtn.textContent = 'Publishing...';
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
      await loadQueue(currentPage);
    } catch (err) {
      showMessage(msgBox, 'error', err.message);
      approveBtn.disabled = false;
      approveBtn.textContent = 'Approve & Publish';
    }
  }

  async function returnArticle(article, noteInput, returnBtn) {
    showMessage(msgBox, null);
    const note = noteInput.value.trim();
    if (!note) {
      showMessage(msgBox, 'error', 'A return note is required when returning an article.');
      noteInput.focus();
      return;
    }

    returnBtn.disabled = true;
    returnBtn.textContent = 'Returning...';
    try {
      await request(`/api/articles/${encodeURIComponent(article._id)}/return`, {
        method: 'POST',
        body: { note },
      });
      showMessage(msgBox, 'success', `Returned "${article.headline}" to the reporter.`);
      await loadQueue(currentPage);
    } catch (err) {
      showMessage(msgBox, 'error', err.message);
      returnBtn.disabled = false;
      returnBtn.textContent = 'Send Return';
    }
  }

  function renderQueueItem(article) {
    const returnForm = el('div', { className: 'hidden mt-2' });
    const noteInput = el('textarea', {
      rows: 2,
      maxlength: 1000,
      placeholder: 'Explain what needs to be revised before publishing...',
      style: 'min-height:70px;',
    });
    const sendReturnBtn = el('button', {
      type: 'button',
      className: 'btn btn-danger btn-sm',
      text: 'Send Return',
    });
    const cancelReturnBtn = el('button', {
      type: 'button',
      className: 'btn btn-secondary btn-sm',
      text: 'Cancel',
      onClick: () => returnForm.classList.add('hidden'),
    });
    sendReturnBtn.addEventListener('click', () => returnArticle(article, noteInput, sendReturnBtn));

    returnForm.appendChild(
      el('div', { className: 'form-group' },
        el('label', { text: 'Return note (required)' }),
        noteInput
      )
    );
    returnForm.appendChild(el('div', { className: 'btn-row' }, sendReturnBtn, cancelReturnBtn));

    const approveBtn = el('button', {
      type: 'button',
      className: 'btn btn-success btn-sm',
      text: 'Approve & Publish',
    });
    approveBtn.addEventListener('click', () => publishArticle(article, approveBtn));

    const toggleReturnBtn = el('button', {
      type: 'button',
      className: 'btn btn-danger btn-sm',
      text: 'Return with Note',
      onClick: () => {
        returnForm.classList.toggle('hidden');
        if (!returnForm.classList.contains('hidden')) noteInput.focus();
      },
    });

    const excerpt = article.body.length > 220
      ? `${article.body.slice(0, 220).trim()}...`
      : article.body;

    return el('div', { className: 'card' },
      el('div', { className: 'meta-row' },
        statusBadge(article.status),
        el('span', {
          className: 'section-label',
          text: article.section ? article.section.name : 'Uncategorized',
        }),
        el('span', { text: `By ${article.author ? article.author.name : 'Unknown'}` }),
        el('span', { text: `v${article.currentVersion || 1}` }),
        el('span', { text: `Updated ${formatDateTime(article.updatedAt)}` })
      ),
      el('h2', {
        style: 'margin:0.4rem 0;font-family:var(--font-serif);font-size:1.3rem;',
        text: article.headline,
      }),
      el('p', { className: 'article-excerpt', text: excerpt }),
      el('div', { className: 'btn-row mt-2' },
        el('a', {
          href: `/article.html?id=${encodeURIComponent(article._id)}`,
          className: 'btn btn-secondary btn-sm',
          text: 'Preview Full Article',
        }),
        el('a', {
          href: `/article-form.html?id=${encodeURIComponent(article._id)}`,
          className: 'btn btn-secondary btn-sm',
          text: 'Edit',
        }),
        approveBtn,
        toggleReturnBtn
      ),
      returnForm
    );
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
        text: `Page ${pagination.page} of ${pagination.totalPages} (${pagination.total} submitted)`,
      })
    );
    paginationEl.appendChild(
      el('div', { className: 'btn-row' },
        el('button', {
          type: 'button',
          className: 'btn btn-secondary btn-sm',
          text: 'Previous',
          disabled: pagination.page <= 1,
          onClick: () => loadQueue(pagination.page - 1),
        }),
        el('button', {
          type: 'button',
          className: 'btn btn-secondary btn-sm',
          text: 'Next',
          disabled: pagination.page >= pagination.totalPages,
          onClick: () => loadQueue(pagination.page + 1),
        })
      )
    );
  }

  async function loadQueue(page = 1) {
    currentPage = page;
    loadingEl.classList.remove('hidden');
    emptyEl.classList.add('hidden');
    paginationEl.classList.add('hidden');
    clearEl(listEl);

    try {
      const data = await request(`/api/articles?status=submitted&page=${page}&limit=10`);
      const articles = data.data || [];

      if (articles.length === 0) {
        emptyEl.classList.remove('hidden');
      } else {
        for (const article of articles) {
          listEl.appendChild(renderQueueItem(article));
        }
      }
      renderPagination(data.pagination);
    } catch (err) {
      showMessage(msgBox, 'error', err.message);
    } finally {
      loadingEl.classList.add('hidden');
    }
  }

  await loadQueue(1);
});
