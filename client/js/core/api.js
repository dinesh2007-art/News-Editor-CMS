(function () {
  const TOKEN_KEY = 'news_editor_token';
  const USER_KEY = 'news_editor_user';

  function getToken() {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch (_) {
      return null;
    }
  }

  function getUser() {
    try {
      const raw = localStorage.getItem(USER_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function setAuth(token, user) {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  }

  function clearAuth() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  }

  async function request(path, options = {}) {
    const headers = Object.assign({}, options.headers || {});
    const token = getToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const fetchOptions = Object.assign({}, options, { headers });
    if (
      fetchOptions.body &&
      !(fetchOptions.body instanceof FormData) &&
      typeof fetchOptions.body !== 'string'
    ) {
      headers['Content-Type'] = 'application/json';
      fetchOptions.body = JSON.stringify(fetchOptions.body);
    }

    const res = await fetch(path, fetchOptions);
    if (res.status === 204) {
      return null;
    }

    const contentType = res.headers.get('content-type') || '';
    const isJson = contentType.includes('application/json');
    const data = isJson ? await res.json() : await res.text();

    if (!res.ok) {
      let message =
        (isJson && data && data.error) || `Request failed with status ${res.status}`;
      if (isJson && data && Array.isArray(data.details) && data.details.length > 0) {
        const detailText = data.details
          .map((d) => (d.field ? `${d.field}: ${d.message}` : d.message))
          .join('; ');
        message = `${message} (${detailText})`;
      }
      const err = new Error(message);
      err.status = res.status;
      err.data = data;
      throw err;
    }

    return data;
  }

  async function fetchImageObjectUrl(articleId) {
    const token = getToken();
    const headers = token ? { Authorization: `Bearer ${token}` } : {};
    const res = await fetch(`/api/articles/${encodeURIComponent(articleId)}/image`, {
      headers,
    });
    if (!res.ok) {
      throw new Error('Could not load image');
    }
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  }

  async function fetchAvatarObjectUrl() {
    const token = getToken();
    if (!token) throw new Error('Not authenticated');
    const res = await fetch('/api/users/me/avatar', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      throw new Error('No profile photo');
    }
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  }

  const PASSWORD_RULES = [
    { key: 'length', label: '8+ characters', test: (v) => v.length >= 8 },
    { key: 'lower', label: 'Lowercase letter', test: (v) => /[a-z]/.test(v) },
    { key: 'upper', label: 'Uppercase letter', test: (v) => /[A-Z]/.test(v) },
    { key: 'digit', label: 'Number', test: (v) => /[0-9]/.test(v) },
    { key: 'special', label: 'Special character', test: (v) => /[^A-Za-z0-9]/.test(v) },
  ];

  function validateStrongPassword(value) {
    const missing = PASSWORD_RULES.filter((r) => !r.test(value)).map((r) => r.label);
    return missing;
  }

  function renderPasswordChecklist(input, listEl) {
    if (!input || !listEl) return;
    const items = PASSWORD_RULES.map((rule) => {
      const li = el('li', { text: rule.label });
      listEl.appendChild(li);
      return { rule, li };
    });

    function update() {
      const val = input.value || '';
      for (const { rule, li } of items) {
        if (rule.test(val)) {
          li.className = 'rule-ok';
          li.textContent = `✓ ${rule.label}`;
        } else {
          li.className = '';
          li.textContent = rule.label;
        }
      }
    }

    input.addEventListener('input', update);
    update();
  }

  function attachPasswordToggle(input) {
    if (!input || input.dataset.toggleAttached === '1') return;
    input.dataset.toggleAttached = '1';

    const parent = input.parentNode;
    const wrapper = el('div', { className: 'password-field' });
    parent.insertBefore(wrapper, input);
    wrapper.appendChild(input);

    const btn = el('button', {
      type: 'button',
      className: 'password-toggle',
      text: 'Show',
      'aria-label': 'Show password',
    });

    btn.addEventListener('click', () => {
      const isHidden = input.type === 'password';
      input.type = isHidden ? 'text' : 'password';
      btn.textContent = isHidden ? 'Hide' : 'Show';
      btn.setAttribute('aria-label', isHidden ? 'Hide password' : 'Show password');
    });

    wrapper.appendChild(btn);
  }

  function createUploadIconSvg() {
    const svgNs = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNs, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('class', 'file-upload-icon');
    svg.setAttribute('aria-hidden', 'true');

    const pathArrow = document.createElementNS(svgNs, 'path');
    pathArrow.setAttribute('d', 'M12 16V4m0 0-4.5 4.5M12 4l4.5 4.5');
    const pathTray = document.createElementNS(svgNs, 'path');
    pathTray.setAttribute('d', 'M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2');

    svg.appendChild(pathArrow);
    svg.appendChild(pathTray);
    return svg;
  }

  function enhanceFileInput(input) {
    if (!input || !input.id || input.dataset.enhanced === '1') {
      return { setFileName: () => {} };
    }
    input.dataset.enhanced = '1';

    const parent = input.parentNode;
    const dropzone = el('div', { className: 'file-dropzone' });
    parent.insertBefore(dropzone, input);

    input.classList.add('sr-only');
    dropzone.appendChild(input);

    const triggerLabel = el(
      'label',
      { for: input.id, className: 'file-upload-btn' },
      createUploadIconSvg(),
      el('span', { text: 'Choose a file' })
    );
    const fileNameEl = el('span', { className: 'file-name', text: 'No file chosen' });

    dropzone.appendChild(triggerLabel);
    dropzone.appendChild(fileNameEl);

    function setFileName(name) {
      fileNameEl.textContent = name && String(name).trim() ? String(name) : 'No file chosen';
    }

    input.addEventListener('change', () => {
      const file = input.files && input.files[0];
      if (file) {
        setFileName(file.name);
      } else {
        setFileName('');
      }
    });

    return { setFileName };
  }

  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value === null || value === undefined || value === false) continue;
      if (key === 'className') {
        node.className = value;
      } else if (key === 'text') {
        node.textContent = String(value);
      } else if (key.startsWith('on') && typeof value === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else {
        node.setAttribute(key, value === true ? '' : String(value));
      }
    }
    for (const child of children.flat()) {
      if (child === null || child === undefined || child === false) continue;
      if (typeof child === 'string' || typeof child === 'number') {
        node.appendChild(document.createTextNode(String(child)));
      } else {
        node.appendChild(child);
      }
    }
    return node;
  }

  function clearEl(node) {
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function showMessage(container, type, message) {
    if (!container) return;
    if (!message) {
      container.className = 'hidden';
      container.textContent = '';
      return;
    }
    container.className = `alert alert-${type}`;
    container.textContent = String(message);
  }

  function formatDate(value) {
    if (!value) return '—';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  }

  function formatDateTime(value) {
    if (!value) return '—';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function statusBadge(status) {
    return el('span', {
      className: `badge badge-${status}`,
      text: status,
    });
  }

  function roleBadge(role) {
    return el('span', {
      className: `badge badge-${role}`,
      text: role,
    });
  }

  function getQueryParam(name) {
    return new URLSearchParams(window.location.search).get(name);
  }

  function flashMessage(type, message) {
    try {
      sessionStorage.setItem('news_editor_flash', JSON.stringify({ type, message }));
    } catch (_) {
      // ignore storage errors
    }
  }

  function consumeFlash() {
    try {
      const raw = sessionStorage.getItem('news_editor_flash');
      if (!raw) return null;
      sessionStorage.removeItem('news_editor_flash');
      return JSON.parse(raw);
    } catch (_) {
      return null;
    }
  }

  async function refreshCurrentUser() {
    if (!getToken()) return null;
    try {
      const data = await request('/api/auth/me');
      localStorage.setItem(USER_KEY, JSON.stringify(data.user));
      return data.user;
    } catch (err) {
      if (err.status === 401) {
        clearAuth();
      }
      return null;
    }
  }

  function requireRole(allowedRoles, messageBox) {
    const user = getUser();
    const token = getToken();
    if (!token || !user) {
      flashMessage('warning', 'Please log in to access that page.');
      window.location.replace('/login.html');
      return null;
    }
    if (allowedRoles && !allowedRoles.includes(user.role)) {
      if (messageBox) {
        showMessage(messageBox, 'error', 'You do not have permission to view this page.');
      }
      return null;
    }
    return user;
  }

  window.API = {
    getToken,
    getUser,
    setAuth,
    clearAuth,
    request,
    fetchImageObjectUrl,
    fetchAvatarObjectUrl,
    validateStrongPassword,
    renderPasswordChecklist,
    attachPasswordToggle,
    enhanceFileInput,
    refreshCurrentUser,
    requireRole,
    el,
    clearEl,
    showMessage,
    formatDate,
    formatDateTime,
    statusBadge,
    roleBadge,
    getQueryParam,
    flashMessage,
    consumeFlash,
  };
})();
