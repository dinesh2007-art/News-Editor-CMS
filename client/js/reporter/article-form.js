document.addEventListener('DOMContentLoaded', async () => {
  const {
    request,
    fetchImageObjectUrl,
    enhanceFileInput,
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
  const imageUploadUI = enhanceFileInput(imageInput);
  const imagePreviewContainer = document.getElementById('image-preview-container');
  const saveBtn = document.getElementById('save-btn');
  const submitReviewBtn = document.getElementById('submit-review-btn');
  const publishBtn = document.getElementById('publish-btn');
  const revisionsSection = document.getElementById('revisions-section');
  const revisionsList = document.getElementById('revisions-list');

  let imageObjectUrl = null;
  window.addEventListener('beforeunload', () => {
    if (imageObjectUrl) URL.revokeObjectURL(imageObjectUrl);
  });

  await refreshCurrentUser();
  if (window.Nav) window.Nav.renderNavbar();
  const user = requireRole(['reporter', 'editor'], msgBox);
  if (!user) {
    form.classList.add('hidden');
    return;
  }
  const isEditor = user.role === 'editor';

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
  let lastSavedSnapshot = null;

  function normalizeTags(tagList) {
    return Array.from(
      new Set((tagList || []).map((t) => (typeof t === 'object' ? t._id : String(t))))
    ).sort();
  }

  function snapshotFromArticle(article) {
    if (!article) return null;
    return {
      headline: (article.headline || '').trim(),
      body: (article.body || '').trim(),
      section: article.section ? (typeof article.section === 'object' ? article.section._id : String(article.section)) : '',
      tags: normalizeTags(article.tags),
    };
  }

  function getCurrentPayload() {
    return {
      headline: headlineInput.value.trim(),
      body: bodyInput.value.trim(),
      section: sectionSelect.value,
      tags: normalizeTags(getSelectedTagIds()),
    };
  }

  function hasContentChanges(payload) {
    if (!articleId || !lastSavedSnapshot) return true;
    if (payload.headline !== lastSavedSnapshot.headline) return true;
    if (payload.body !== lastSavedSnapshot.body) return true;
    if (payload.section !== lastSavedSnapshot.section) return true;
    if (payload.tags.length !== lastSavedSnapshot.tags.length) return true;
    return payload.tags.some((id, idx) => id !== lastSavedSnapshot.tags[idx]);
  }

  function hasPendingImage() {
    return Boolean(imageInput.files && imageInput.files.length > 0);
  }

  function setActionButtonsDisabled(disabled) {
    saveBtn.disabled = disabled;
    submitReviewBtn.disabled = disabled;
    publishBtn.disabled = disabled;
  }

  function restoreActionButtons() {
    const canEdit =
      isEditor ||
      !currentArticle ||
      currentArticle.status === 'draft' ||
      currentArticle.status === 'returned';
    saveBtn.disabled = !canEdit;
    saveBtn.textContent = articleId ? 'Save Changes' : 'Save Draft';
    submitReviewBtn.disabled = !canEdit;
    submitReviewBtn.textContent = 'Submit for Review';
    publishBtn.disabled = false;
    publishBtn.textContent = 'Publish';
  }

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
    tagsContainer.className = 'tag-pills';
    const tags = tagsRes.data || [];
    if (tags.length === 0) {
      tagsContainer.appendChild(el('span', { className: 'form-hint', text: 'No tags available yet.' }));
    } else {
      for (const tag of tags) {
        const cb = el('input', {
          type: 'checkbox',
          className: 'sr-only',
          value: tag._id,
          id: `tag-${tag._id}`,
        });
        tagsContainer.appendChild(
          el('label', { className: 'tag-pill', for: `tag-${tag._id}` }, cb, el('span', { text: tag.name }))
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
      lastSavedSnapshot = snapshotFromArticle(article);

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

      const isOwner = Boolean(article.author && article.author._id === user._id);
      const canEdit = isEditor || article.status === 'draft' || article.status === 'returned';
      setFormDisabled(!canEdit);

      if (isEditor && !isOwner) {
        const authorName = article.author && article.author.name ? article.author.name : 'a reporter';
        statusBanner.appendChild(
          el('div', {
            className: 'alert alert-info mt-1',
            text: `You are editing ${authorName}'s article.`,
          })
        );
      }

      if (isEditor) {
        submitReviewBtn.classList.add('hidden');
        if (article.status === 'draft' && isOwner) {
          publishBtn.classList.remove('hidden');
        } else {
          publishBtn.classList.add('hidden');
        }
      } else {
        publishBtn.classList.add('hidden');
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
      }

      if (article.image && article.image.filename) {
        imageUploadUI.setFileName(article.image.filename);
        try {
          if (imageObjectUrl) URL.revokeObjectURL(imageObjectUrl);
          imageObjectUrl = await fetchImageObjectUrl(article._id);
          setImagePreview(imageObjectUrl);
        } catch (_) {
          setImagePreview(null);
        }
      } else {
        imageUploadUI.setFileName('');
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
    if (!file) {
      imageUploadUI.setFileName(
        currentArticle && currentArticle.image ? currentArticle.image.filename : ''
      );
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      showMessage(msgBox, 'error', 'Selected image exceeds the 2 MB limit.');
      imageInput.value = '';
      imageUploadUI.setFileName(
        currentArticle && currentArticle.image ? currentArticle.image.filename : ''
      );
      return;
    }
    showMessage(msgBox, null);
    imageUploadUI.setFileName(file.name);
    if (imageObjectUrl) URL.revokeObjectURL(imageObjectUrl);
    imageObjectUrl = URL.createObjectURL(file);
    setImagePreview(imageObjectUrl);
  });

  async function saveArticle({ reloadAfter = true } = {}) {
    const payload = getCurrentPayload();
    const imageFile = imageInput.files && imageInput.files[0];

    if (imageFile && imageFile.size > 2 * 1024 * 1024) {
      throw new Error('Image must be 2 MB or smaller.');
    }

    let savedArticle = currentArticle;
    let lastFeedUpdated;
    if (!articleId) {
      const res = await request('/api/articles', {
        method: 'POST',
        body: payload,
      });
      savedArticle = res.article;
      articleId = savedArticle._id;
      window.history.replaceState({}, '', `/article-form.html?id=${encodeURIComponent(articleId)}`);
    } else if (hasContentChanges(payload)) {
      const res = await request(`/api/articles/${encodeURIComponent(articleId)}`, {
        method: 'PATCH',
        body: payload,
      });
      savedArticle = res.article;
      if (res.feedUpdated !== undefined) lastFeedUpdated = res.feedUpdated;
    }

    if (imageFile) {
      const fd = new FormData();
      fd.append('image', imageFile);
      const imgRes = await request(`/api/articles/${encodeURIComponent(articleId)}/image`, {
        method: 'PUT',
        body: fd,
      });
      savedArticle = imgRes.article;
      if (imgRes.feedUpdated !== undefined) lastFeedUpdated = imgRes.feedUpdated;
      imageInput.value = '';
    }

    currentArticle = savedArticle;
    lastSavedSnapshot = snapshotFromArticle(savedArticle);

    if (reloadAfter) {
      await loadExistingArticle(articleId);
    }

    return { article: savedArticle, feedUpdated: lastFeedUpdated };
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    showMessage(msgBox, null);

    setActionButtonsDisabled(true);
    saveBtn.textContent = 'Saving...';

    try {
      const { feedUpdated } = await saveArticle({ reloadAfter: true });
      if (feedUpdated === false) {
        showMessage(
          msgBox,
          'warning',
          'Article saved, but the RSS feed could not be updated. Use Regenerate RSS Feed to retry.'
        );
      } else {
        showMessage(msgBox, 'success', 'Article saved.');
      }
      restoreActionButtons();
    } catch (err) {
      showMessage(msgBox, 'error', err.message);
      restoreActionButtons();
    }
  });

  publishBtn.addEventListener('click', async () => {
    if (!articleId || !isEditor) return;
    showMessage(msgBox, null);

    const payload = getCurrentPayload();
    const needsSave = hasContentChanges(payload) || hasPendingImage();

    setActionButtonsDisabled(true);

    try {
      if (needsSave) {
        if (!form.reportValidity()) {
          restoreActionButtons();
          return;
        }
        saveBtn.textContent = 'Saving...';
        publishBtn.textContent = 'Saving...';
        await saveArticle({ reloadAfter: false });
      }

      publishBtn.textContent = 'Publishing...';
      const res = await request(`/api/articles/${encodeURIComponent(articleId)}/publish`, {
        method: 'POST',
      });
      if (res && res.feedUpdated === false) {
        flashMessage(
          'warning',
          'Published, but the RSS feed could not be updated. Use Regenerate RSS Feed to retry.'
        );
      } else {
        flashMessage('success', `Published "${res.article.headline}".`);
      }
      window.location.href = '/my-articles.html';
    } catch (err) {
      showMessage(msgBox, 'error', err.message);
      restoreActionButtons();
    }
  });

  submitReviewBtn.addEventListener('click', async () => {
    if (!articleId) return;
    showMessage(msgBox, null);

    const payload = getCurrentPayload();
    const needsSave = hasContentChanges(payload) || hasPendingImage();

    setActionButtonsDisabled(true);

    try {
      if (needsSave) {
        if (!form.reportValidity()) {
          restoreActionButtons();
          return;
        }
        saveBtn.textContent = 'Saving...';
        submitReviewBtn.textContent = 'Saving...';
        await saveArticle({ reloadAfter: false });
      }

      submitReviewBtn.textContent = 'Submitting...';
      await request(`/api/articles/${encodeURIComponent(articleId)}/submit`, {
        method: 'POST',
      });
      flashMessage('success', 'Article submitted for editorial review.');
      window.location.href = '/my-articles.html';
    } catch (err) {
      showMessage(msgBox, 'error', err.message);
      restoreActionButtons();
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
