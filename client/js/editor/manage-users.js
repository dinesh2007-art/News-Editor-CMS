document.addEventListener('DOMContentLoaded', async () => {
  const { request, refreshCurrentUser, requireRole, el, clearEl, showMessage, roleBadge } =
    window.API;

  const msgBox = document.getElementById('page-message');
  const searchForm = document.getElementById('user-search-form');
  const searchInput = document.getElementById('user-search');
  const resetBtn = document.getElementById('reset-btn');
  const loadingEl = document.getElementById('loading');
  const tableWrap = document.getElementById('table-wrap');
  const tbody = document.getElementById('users-tbody');
  const emptyEl = document.getElementById('empty-state');
  const paginationEl = document.getElementById('pagination');

  await refreshCurrentUser();
  if (window.Nav) window.Nav.renderNavbar();
  const currentUser = requireRole(['editor'], msgBox);
  if (!currentUser) {
    searchForm.classList.add('hidden');
    loadingEl.classList.add('hidden');
    return;
  }

  let currentPage = 1;
  let currentQuery = '';
  const ROLES = ['reader', 'reporter', 'editor'];

  function renderRow(targetUser) {
    const isSelf = targetUser._id === currentUser._id;
    const selfNote = "You can't change your own role.";

    const select = el(
      'select',
      {
        style: 'width:auto;min-width:130px;',
        disabled: isSelf,
        title: isSelf ? selfNote : null,
      },
      ROLES.map((r) => el('option', { value: r, selected: r === targetUser.role, text: r }))
    );

    const saveBtn = el('button', {
      type: 'button',
      className: 'btn btn-primary btn-sm',
      text: 'Update',
      disabled: isSelf,
      title: isSelf ? selfNote : null,
      onClick: async () => {
        showMessage(msgBox, null);
        saveBtn.disabled = true;
        try {
          await request(`/api/users/${encodeURIComponent(targetUser._id)}/role`, {
            method: 'PATCH',
            body: { role: select.value },
          });
          showMessage(msgBox, 'success', `Updated ${targetUser.name}'s role to ${select.value}.`);
          await loadUsers(currentPage);
        } catch (err) {
          showMessage(msgBox, 'error', err.message);
          saveBtn.disabled = false;
        }
      },
    });

    const controls = [el('div', { className: 'btn-row' }, select, saveBtn)];
    if (isSelf) {
      controls.push(el('span', { className: 'form-hint', text: selfNote }));
    }

    return el('tr', {},
      el('td', { text: targetUser.name }),
      el('td', { text: targetUser.email }),
      el('td', {}, roleBadge(targetUser.role)),
      el('td', {}, controls)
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
        text: `Page ${pagination.page} of ${pagination.totalPages} (${pagination.total} users)`,
      })
    );
    paginationEl.appendChild(
      el('div', { className: 'btn-row' },
        el('button', {
          type: 'button',
          className: 'btn btn-secondary btn-sm',
          text: 'Previous',
          disabled: pagination.page <= 1,
          onClick: () => loadUsers(pagination.page - 1),
        }),
        el('button', {
          type: 'button',
          className: 'btn btn-secondary btn-sm',
          text: 'Next',
          disabled: pagination.page >= pagination.totalPages,
          onClick: () => loadUsers(pagination.page + 1),
        })
      )
    );
  }

  async function loadUsers(page = 1) {
    currentPage = page;
    loadingEl.classList.remove('hidden');
    tableWrap.classList.add('hidden');
    emptyEl.classList.add('hidden');
    paginationEl.classList.add('hidden');
    clearEl(tbody);

    try {
      const params = new URLSearchParams({ page: String(page), limit: '20' });
      if (currentQuery) params.set('q', currentQuery);

      const data = await request(`/api/users?${params.toString()}`);
      const users = data.data || [];
      if (users.length === 0) {
        emptyEl.textContent = currentQuery
          ? `No users matched "${currentQuery}".`
          : 'No users found.';
        emptyEl.classList.remove('hidden');
      } else {
        for (const u of users) {
          tbody.appendChild(renderRow(u));
        }
        tableWrap.classList.remove('hidden');
      }
      renderPagination(data.pagination);
    } catch (err) {
      showMessage(msgBox, 'error', err.message);
    } finally {
      loadingEl.classList.add('hidden');
    }
  }

  searchForm.addEventListener('submit', (e) => {
    e.preventDefault();
    currentQuery = searchInput.value.trim();
    loadUsers(1);
  });

  resetBtn.addEventListener('click', () => {
    searchInput.value = '';
    currentQuery = '';
    loadUsers(1);
  });

  await loadUsers(1);
});
