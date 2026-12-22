document.addEventListener('DOMContentLoaded', async () => {
  const {
    request,
    fetchImageObjectUrl,
    refreshCurrentUser,
    requireRole,
    el,
    clearEl,
    showMessage,
    formatDateTime,
    statusBadge,
    getQueryParam,
    flashMessage,
  } = window.API;

  const msgBox = document.getElementById('page-message');
  const statusBanner = document.getElementById('status-banner');
  const loadingEl = document.getElementById('loading');
  const form = document.getElementById('article-form');
  const pageTitle = document.getElementById('page-title');
  const pageSubtitle = document.getElementById('page-subtitle');

  const headlineInput = document.getElementById('headline');
  const sectionSelect = document.getElementById('section');
  const bodyInput = document.getElementById('body');
  const tagsContainer = document.getElementById('tags-container');
  const imageInput = document.getElementById('image');
  const imagePreviewContainer = document.getElementById('image-preview-container');
  const saveBtn = document.getElementById('save-btn');
  const submitReviewBtn = document.getElementById('submit-review-btn');
  const revisionsSection = document.getElementById('revisions-section');
  const revisionsList = document.getElementById('revisions-list');

  let imageObjectUrl = null;
  window.addEventListener('beforeunload', () => {
    if (imageObjectUrl) URL.revokeObjectURL(imageObjectUrl);
  });

  await refreshCurrentUser();
  if (window.Nav) window.Nav.renderNavbar();
  const user = requireRole(['reporter'], msgBox);
  if (!user) {
    form.classList.add('hidden');
    return;
  }

  function setImagePreview(src) {
    clearEl(imagePreviewContainer);
    if (!src) return;
    imagePreviewContainer.appendChild(
      el('img', {
        className: 'image-preview',
        src,
        alt: 'Current article image preview',
      })
    );
  }

  let articleId = getQueryParam('id');
  let currentArticle = null;

  function setFormDisabled(disabled) {
    headlineInput.disabled = disabled;
    sectionSelect.disabled = disabled;
    bodyInput.disabled = disabled;
    imageInput.disabled = disabled;
    saveBtn.disabled = disabled;
    for (const cb of tagsContainer.querySelectorAll('input[type="checkbox"]')) {
      cb.disabled = disabled;
    }
  }

  async function loadTaxonomy() {
    const [sectionsRes, tagsRes] = await Promise.all([
      request('/api/sections'),
      request('/api/tags'),
    ]);

    for (const sec of sectionsRes.data || []) {
      sectionSelect.appendChild(el('option', { value: sec._id, text: sec.name }));
    }

    clearEl(tagsContainer);
    const tags = tagsRes.data || [];
    if (tags.length === 0) {
      tagsContainer.appendChild(el('span', { className: 'form-hint', text: 'No tags available yet.' }));
    } else {
      for (const tag of tags) {
        const cb = el('input', { type: 'checkbox', value: tag._id, id: `tag-${tag._id}` });
        tagsContainer.appendChild(
          el('label', { className: 'checkbox-item', for: `tag-${tag._id}` }, cb, tag.name)
        );
      }
    }
  }

  function getSelectedTagIds() {
    return Array.from(tagsContainer.querySelectorAll('input[type="checkbox"]:checked')).map(
      (cb) => cb.value
    );
  }

  function setSelectedTagIds(tagIds) {
    const set = new Set((tagIds || []).map((t) => (typeof t === 'object' ? t._id : t)));
    for (const cb of tagsContainer.querySelectorAll('input[type="checkbox"]')) {
      cb.checked = set.has(cb.value);
    }
  }

  async function loadRevisions(id) {
    try {
      const data = await request(`/api/articles/${encodeURIComponent(id)}/revisions`);
      const revisions = data.data || [];
      if (revisions.length === 0) {
        revisionsSection.classList.add('hidden');
        return;
      }
      clearEl(revisionsList);
      for (const rev of revisions) {
        revisionsList.appendChild(
          el('div', { className: 'revision-item' },
            el('div', { className: 'meta-row' },
              el('strong', { text: `Version ${rev.version}` }),
              el('span', { text: formatDateTime(rev.createdAt) }),
              rev.editedBy ? el('span', { text: `by ${rev.editedBy.name}` }) : null,
              rev.image ? el('span', { text: '(with image)' }) : null
            ),
            el('div', { className: 'mt-1', text: rev.headline })
          )
        );
      }
      revisionsSection.classList.remove('hidden');
    } catch (_) {
      revisionsSection.classList.add('hidden');
    }
  }

  async function loadExistingArticle(id) {
    loadingEl.classList.remove('hidden');
    form.classList.add('hidden');
    try {
      const data = await request(`/api/articles/${encodeURIComponent(id)}`);
      const article = data.article;
      currentArticle = article;

      pageTitle.textContent = 'Edit Article';
      pageSubtitle.textContent = `Version ${article.currentVersion || 1}`;
      saveBtn.textContent = 'Save Changes';

      headlineInput.value = article.headline;
      bodyInput.value = article.body;
      sectionSelect.value = article.section ? article.section._id : '';
      setSelectedTagIds(article.tags);

      clearEl(statusBanner);
      statusBanner.className = 'mb-2';
      statusBanner.appendChild(
        el('div', { className: 'meta-row mb-1' },
          el('strong', { text: 'Status:' }),
          statusBadge(article.status)
        )
      );

      if (article.status === 'returned' && article.returnNote) {
        statusBanner.appendChild(
          el('div', { className: 'return-note-box' },
            el('strong', { text: 'Editor return note: ' }),
            el('span', { text: article.returnNote })
          )
        );
      }

      const canEdit = article.status === 'draft' || article.status === 'returned';
      setFormDisabled(!canEdit);

      if (canEdit) {
        submitReviewBtn.classList.remove('hidden');
      } else {
        submitReviewBtn.classList.add('hidden');
        statusBanner.appendChild(
          el('div', {
            className: 'alert alert-info mt-1',
            text: `Articles in '${article.status}' status cannot be edited directly.`,
          })
        );
      }

      if (article.image && article.image.filename) {
        try {
          if (imageObjectUrl) URL.revokeObjectURL(imageObjectUrl);
          imageObjectUrl = await fetchImageObjectUrl(article._id);
          setImagePreview(imageObjectUrl);
        } catch (_) {
          setImagePreview(null);
        }
      } else {
        setImagePreview(null);
      }

      form.classList.remove('hidden');
      await loadRevisions(article._id);
    } catch (err) {
      showMessage(msgBox, 'error', err.message);
    } finally {
      loadingEl.classList.add('hidden');
    }
  }

  imageInput.addEventListener('change', () => {
    const file = imageInput.files && imageInput.files[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      showMessage(msgBox, 'error', 'Selected image exceeds the 2 MB limit.');
      imageInput.value = '';
      return;
    }
    showMessage(msgBox, null);
    if (imageObjectUrl) URL.revokeObjectURL(imageObjectUrl);
    imageObjectUrl = URL.createObjectURL(file);
    setImagePreview(imageObjectUrl);
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    showMessage(msgBox, null);

    const payload = {
      headline: headlineInput.value.trim(),
      body: bodyInput.value.trim(),
      section: sectionSelect.value,
      tags: getSelectedTagIds(),
    };

    const imageFile = imageInput.files && imageInput.files[0];
    if (imageFile && imageFile.size > 2 * 1024 * 1024) {
      showMessage(msgBox, 'error', 'Image must be 2 MB or smaller.');
      return;
    }

    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving...';

    try {
      let savedArticle;
      if (!articleId) {
        const res = await request('/api/articles', {
          method: 'POST',
          body: payload,
        });
        savedArticle = res.article;
        articleId = savedArticle._id;
        window.history.replaceState({}, '', `/article-form.html?id=${encodeURIComponent(articleId)}`);
      } else {
        const res = await request(`/api/articles/${encodeURIComponent(articleId)}`, {
          method: 'PATCH',
          body: payload,
        });
        savedArticle = res.article;
      }

      if (imageFile) {
        const fd = new FormData();
        fd.append('image', imageFile);
        const imgRes = await request(`/api/articles/${encodeURIComponent(articleId)}/image`, {
          method: 'PUT',
          body: fd,
        });
        savedArticle = imgRes.article;
        imageInput.value = '';
      }

      currentArticle = savedArticle;
      showMessage(msgBox, 'success', 'Article saved.');
      await loadExistingArticle(articleId);
    } catch (err) {
      showMessage(msgBox, 'error', err.message);
      if (!currentArticle || currentArticle.status === 'draft' || currentArticle.status === 'returned') {
        saveBtn.disabled = false;
        saveBtn.textContent = articleId ? 'Save Changes' : 'Save Draft';
      }
    }
  });

  submitReviewBtn.addEventListener('click', async () => {
    if (!articleId) return;
    showMessage(msgBox, null);
    submitReviewBtn.disabled = true;
    submitReviewBtn.textContent = 'Submitting...';

    try {
      await request(`/api/articles/${encodeURIComponent(articleId)}/submit`, {
        method: 'POST',
      });
      flashMessage('success', 'Article submitted for editorial review.');
      window.location.href = '/my-articles.html';
    } catch (err) {
      showMessage(msgBox, 'error', err.message);
      submitReviewBtn.disabled = false;
      submitReviewBtn.textContent = 'Submit for Review';
    }
  });

  try {
    await loadTaxonomy();
    if (articleId) {
      await loadExistingArticle(articleId);
    }
  } catch (err) {
    showMessage(msgBox, 'error', err.message);
  }
});
