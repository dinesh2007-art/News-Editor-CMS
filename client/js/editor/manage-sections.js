document.addEventListener('DOMContentLoaded', async () => {
  const { request, refreshCurrentUser, requireRole, el, clearEl, showMessage } = window.API;

  const msgBox = document.getElementById('page-message');
  const form = document.getElementById('create-section-form');
  const nameInput = document.getElementById('section-name');
  const descInput = document.getElementById('section-desc');
  const createBtn = document.getElementById('create-btn');
  const loadingEl = document.getElementById('loading');
  const tableWrap = document.getElementById('table-wrap');
  const tbody = document.getElementById('sections-tbody');
  const emptyEl = document.getElementById('empty-state');

  await refreshCurrentUser();
  if (window.Nav) window.Nav.renderNavbar();
  const user = requireRole(['editor'], msgBox);
  if (!user) {
    form.classList.add('hidden');
    loadingEl.classList.add('hidden');
    return;
  }

  function renderRow(section) {
    const row = el('tr');
    const nameField = el('input', { type: 'text', value: section.name, maxlength: 80 });
    const descField = el('input', { type: 'text', value: section.description || '', maxlength: 300 });

    const saveBtn = el('button', {
      type: 'button',
      className: 'btn btn-primary btn-sm',
      text: 'Save',
      onClick: async () => {
        showMessage(msgBox, null);
        saveBtn.disabled = true;
        try {
          await request(`/api/sections/${encodeURIComponent(section._id)}`, {
            method: 'PATCH',
            body: { name: nameField.value.trim(), description: descField.value.trim() },
          });
          showMessage(msgBox, 'success', 'Section updated.');
          await loadSections();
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
        if (!window.confirm(`Delete section "${section.name}"?`)) return;
        showMessage(msgBox, null);
        delBtn.disabled = true;
        try {
          await request(`/api/sections/${encodeURIComponent(section._id)}`, {
            method: 'DELETE',
          });
          showMessage(msgBox, 'success', `Deleted section "${section.name}".`);
          await loadSections();
        } catch (err) {
          showMessage(msgBox, 'error', err.message);
          delBtn.disabled = false;
        }
      },
    });

    row.appendChild(el('td', {}, nameField));
    row.appendChild(el('td', { text: section.slug }));
    row.appendChild(el('td', {}, descField));
    row.appendChild(el('td', {}, el('div', { className: 'btn-row' }, saveBtn, delBtn)));
    return row;
  }

  async function loadSections() {
    loadingEl.classList.remove('hidden');
    tableWrap.classList.add('hidden');
    emptyEl.classList.add('hidden');
    clearEl(tbody);

    try {
      const data = await request('/api/sections');
      const sections = data.data || [];
      if (sections.length === 0) {
        emptyEl.classList.remove('hidden');
      } else {
        for (const section of sections) {
          tbody.appendChild(renderRow(section));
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
      await request('/api/sections', {
        method: 'POST',
        body: { name: nameInput.value.trim(), description: descInput.value.trim() },
      });
      form.reset();
      showMessage(msgBox, 'success', 'Section created.');
      await loadSections();
    } catch (err) {
      showMessage(msgBox, 'error', err.message);
    } finally {
      createBtn.disabled = false;
      createBtn.textContent = 'Add Section';
    }
  });

  await loadSections();
});
