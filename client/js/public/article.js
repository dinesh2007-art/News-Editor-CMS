document.addEventListener('DOMContentLoaded', async () => {
  const {
    request,
    fetchImageObjectUrl,
    getUser,
    el,
    clearEl,
    showMessage,
    formatDateTime,
    statusBadge,
    roleBadge,
    getQueryParam,
  } = window.API;

  const articleId = getQueryParam('id');
  const msgBox = document.getElementById('page-message');
  const loadingEl = document.getElementById('loading');
  const articleEl = document.getElementById('article-container');

  const commentsSection = document.getElementById('comments-section');
  const commentMsg = document.getElementById('comment-message');
  const commentAuthPrompt = document.getElementById('comment-auth-prompt');
  const commentForm = document.getElementById('comment-form');
  const commentBody = document.getElementById('comment-body');
  const commentSubmit = document.getElementById('comment-submit');
  const commentsLoading = document.getElementById('comments-loading');
  const commentsList = document.getElementById('comments-list');
  const commentsEmpty = document.getElementById('comments-empty');
  const commentsPagination = document.getElementById('comments-pagination');

  let imageObjectUrl = null;
  window.addEventListener('beforeunload', () => {
    if (imageObjectUrl) URL.revokeObjectURL(imageObjectUrl);
  });

  if (!articleId) {
    loadingEl.classList.add('hidden');
    showMessage(msgBox, 'error', 'Missing article ID.');
    return;
  }

  async function loadArticle() {
    try {
      const data = await request(`/api/articles/${encodeURIComponent(articleId)}`);
      const article = data.article;
      document.title = `${article.headline} — News Desk`;

      clearEl(articleEl);
      const user = getUser();

      const headerChildren = [
        el('div', { className: 'meta-row' },
          el('span', {
            className: 'section-label',
            text: article.section ? article.section.name : 'Uncategorized',
          }),
          article.status !== 'published' ? statusBadge(article.status) : null
        ),
        el('h1', { text: article.headline }),
        el('div', { className: 'meta-row' },
          el('span', { text: `By ${article.author ? article.author.name : 'Unknown'}` }),
          article.publishedAt
            ? el('span', { text: `Published ${formatDateTime(article.publishedAt)}` })
            : el('span', { text: `Updated ${formatDateTime(article.updatedAt)}` }),
          article.status === 'published'
            ? el('span', { text: `${article.views || 0} views` })
            : null
        ),
      ];

      if (article.status === 'returned' && article.returnNote) {
        headerChildren.push(
          el('div', { className: 'return-note-box' },
            el('strong', { text: 'Editor return note: ' }),
            el('span', { text: article.returnNote })
          )
        );
      }

      const canShowEdit =
        user &&
        (user.role === 'editor' ||
          (user.role === 'reporter' &&
            article.author &&
            article.author._id === user._id &&
            (article.status === 'draft' || article.status === 'returned')));

      if (canShowEdit) {
        headerChildren.push(
          el('div', { className: 'mt-2' },
            el('a', {
              href: `/article-form.html?id=${encodeURIComponent(article._id)}`,
              className: 'btn btn-secondary btn-sm',
              text: 'Edit Article',
            })
          )
        );
      }

      articleEl.appendChild(el('header', { className: 'article-detail-header' }, headerChildren));

      if (article.image && article.image.filename) {
        const img = el('img', {
          className: 'article-hero-img',
          alt: article.headline,
        });
        if (article.status === 'published') {
          img.src = `/api/articles/${encodeURIComponent(article._id)}/image`;
          articleEl.appendChild(img);
        } else {
          try {
            imageObjectUrl = await fetchImageObjectUrl(article._id);
            img.src = imageObjectUrl;
            articleEl.appendChild(img);
          } catch (_) {
            // Skip broken preview silently if image missing
          }
        }
      }

      articleEl.appendChild(el('div', { className: 'article-body', text: article.body }));

      if (Array.isArray(article.tags) && article.tags.length > 0) {
        articleEl.appendChild(
          el(
            'div',
            { className: 'tag-list mt-2' },
            article.tags.map((t) => el('span', { className: 'tag-chip', text: t.name }))
          )
        );
      }

      articleEl.appendChild(
        el('div', { className: 'mt-3' },
          el('a', { href: '/', className: 'btn btn-secondary btn-sm', text: '← Back to Home' })
        )
      );

      articleEl.classList.remove('hidden');

      if (article.status === 'published') {
        setupComments();
        await loadComments(1);
      }
    } catch (err) {
      showMessage(msgBox, 'error', err.message);
    } finally {
      loadingEl.classList.add('hidden');
    }
  }

  function setupComments() {
    commentsSection.classList.remove('hidden');
    const user = getUser();

    if (user) {
      commentForm.classList.remove('hidden');
      commentAuthPrompt.classList.add('hidden');
    } else {
      commentForm.classList.add('hidden');
      clearEl(commentAuthPrompt);
      commentAuthPrompt.classList.remove('hidden');
      commentAuthPrompt.appendChild(
        document.createTextNode('Please ')
      );
      commentAuthPrompt.appendChild(
        el('a', { href: '/login.html', text: 'log in' })
      );
      commentAuthPrompt.appendChild(
        document.createTextNode(' to post a comment.')
      );
    }
  }

  function renderCommentsPagination(pagination) {
    clearEl(commentsPagination);
    if (!pagination || pagination.totalPages <= 1) {
      commentsPagination.classList.add('hidden');
      return;
    }

    commentsPagination.classList.remove('hidden');
    commentsPagination.appendChild(
      el('span', {
        text: `Page ${pagination.page} of ${pagination.totalPages} (${pagination.total} comments)`,
      })
    );
    commentsPagination.appendChild(
      el('div', { className: 'btn-row' },
        el('button', {
          type: 'button',
          className: 'btn btn-secondary btn-sm',
          text: 'Previous',
          disabled: pagination.page <= 1,
          onClick: () => loadComments(pagination.page - 1),
        }),
        el('button', {
          type: 'button',
          className: 'btn btn-secondary btn-sm',
          text: 'Next',
          disabled: pagination.page >= pagination.totalPages,
          onClick: () => loadComments(pagination.page + 1),
        })
      )
    );
  }

  async function loadComments(page = 1) {
    commentsLoading.classList.remove('hidden');
    commentsEmpty.classList.add('hidden');
    commentsPagination.classList.add('hidden');
    clearEl(commentsList);

    try {
      const data = await request(
        `/api/articles/${encodeURIComponent(articleId)}/comments?page=${page}&limit=20`
      );
      const comments = data.data || [];

      if (comments.length === 0) {
        commentsEmpty.classList.remove('hidden');
      } else {
        for (const comment of comments) {
          const item = el(
            'div',
            { className: 'comment-item' },
            el('div', { className: 'meta-row' },
              el('strong', { text: comment.author ? comment.author.name : 'Unknown' }),
              comment.author && comment.author.role ? roleBadge(comment.author.role) : null,
              el('span', { text: formatDateTime(comment.createdAt) })
            ),
            el('p', { className: 'comment-body', text: comment.body })
          );
          commentsList.appendChild(item);
        }
      }
      renderCommentsPagination(data.pagination);
    } catch (err) {
      showMessage(commentMsg, 'error', err.message);
    } finally {
      commentsLoading.classList.add('hidden');
    }
  }

  commentForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    showMessage(commentMsg, null);
    const body = commentBody.value.trim();
    if (!body) {
      showMessage(commentMsg, 'error', 'Comment cannot be empty.');
      return;
    }

    commentSubmit.disabled = true;
    commentSubmit.textContent = 'Posting...';

    try {
      await request(`/api/articles/${encodeURIComponent(articleId)}/comments`, {
        method: 'POST',
        body: { body },
      });
      commentBody.value = '';
      showMessage(commentMsg, 'success', 'Comment posted.');
      await loadComments(1);
    } catch (err) {
      showMessage(commentMsg, 'error', err.message);
    } finally {
      commentSubmit.disabled = false;
      commentSubmit.textContent = 'Post Comment';
    }
  });

  await loadArticle();
});
