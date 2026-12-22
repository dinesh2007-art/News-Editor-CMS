document.addEventListener('DOMContentLoaded', async () => {
  const { request, refreshCurrentUser, requireRole, el, clearEl, showMessage } = window.API;

  const msgBox = document.getElementById('page-message');
  const form = document.getElementById('create-tag-form');
  const nameInput = document.getElementById('tag-name');
  const createBtn = document.getElementById('create-btn');
  const loadingEl = document.getElementById('loading');
  const tableWrap = document.getElementById('table-wrap');
  const tbody = document.getElementById('tags-tbody');
  const emptyEl = document.getElementById('empty-state');

  await refreshCurrentUser();
  if (window.Nav) window.Nav.renderNavbar();
  const user = requireRole(['editor'], msgBox);
  if (!user) {
    form.classList.add('hidden');
    loadingEl.classList.add('hidden');
    return;
  }

  function renderRow(tag) {
    const row = el('tr');
    const nameField = el('input', { type: 'text', value: tag.name, maxlength: 60 });

    const saveBtn = el('button', {
      type: 'button',
      className: 'btn btn-primary btn-sm',
      text: 'Save',
      onClick: async () => {
        showMessage(msgBox, null);
        saveBtn.disabled = true;
        try {
          await request(`/api/tags/${encodeURIComponent(tag._id)}`, {
            method: 'PATCH',
            body: { name: nameField.value.trim() },
          });
          showMessage(msgBox, 'success', 'Tag updated.');
          await loadTags();
        } catch (err) {
          showMessage(msgBox, 'error', err.message);
          saveBtn.disabled = false;
        }
      },
    });

    const delBtn = el('button', {
      type: 'button',
      className: 'btn btn-danger btn-sm',
      text: 'Delete',
      onClick: async () => {
        if (!window.confirm(`Delete tag "${tag.name}"?`)) return;
        showMessage(msgBox, null);
        delBtn.disabled = true;
        try {
          await request(`/api/tags/${encodeURIComponent(tag._id)}`, {
            method: 'DELETE',
          });
          showMessage(msgBox, 'success', `Deleted tag "${tag.name}".`);
          await loadTags();
        } catch (err) {
          showMessage(msgBox, 'error', err.message);
          delBtn.disabled = false;
        }
      },
    });

    row.appendChild(el('td', {}, nameField));
    row.appendChild(el('td', { text: tag.slug }));
    row.appendChild(el('td', {}, el('div', { className: 'btn-row' }, saveBtn, delBtn)));
    return row;
  }

  async function loadTags() {
    loadingEl.classList.remove('hidden');
    tableWrap.classList.add('hidden');
    emptyEl.classList.add('hidden');
    clearEl(tbody);

    try {
      const data = await request('/api/tags');
      const tags = data.data || [];
      if (tags.length === 0) {
        emptyEl.classList.remove('hidden');
      } else {
        for (const tag of tags) {
          tbody.appendChild(renderRow(tag));
        }
        tableWrap.classList.remove('hidden');
      }
    } catch (err) {
      showMessage(msgBox, 'error', err.message);
    } finally {
      loadingEl.classList.add('hidden');
    }
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    showMessage(msgBox, null);
    createBtn.disabled = true;
    createBtn.textContent = 'Adding...';
    try {
      await request('/api/tags', {
        method: 'POST',
        body: { name: nameInput.value.trim() },
      });
      form.reset();
      showMessage(msgBox, 'success', 'Tag created.');
      await loadTags();
    } catch (err) {
      showMessage(msgBox, 'error', err.message);
    } finally {
      createBtn.disabled = false;
      createBtn.textContent = 'Add Tag';
    }
  });

  await loadTags();
});
