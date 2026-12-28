document.addEventListener('DOMContentLoaded', async () => {
  const {
    request,
    fetchAvatarObjectUrl,
    refreshCurrentUser,
    requireRole,
    setAuth,
    getToken,
    el,
    clearEl,
    showMessage,
    roleBadge,
    attachPasswordToggle,
    enhanceFileInput,
    renderPasswordChecklist,
    validateStrongPassword,
  } = window.API;

  const msgBox = document.getElementById('page-message');
  const avatarContainer = document.getElementById('avatar-container');
  const avatarForm = document.getElementById('avatar-form');
  const avatarInput = document.getElementById('avatar-input');
  const avatarUploadUI = enhanceFileInput(avatarInput);
  const avatarBtn = document.getElementById('avatar-btn');

  const profileForm = document.getElementById('profile-form');
  const nameInput = document.getElementById('profile-name');
  const emailInput = document.getElementById('profile-email');
  const roleContainer = document.getElementById('profile-role');
  const profileBtn = document.getElementById('profile-btn');

  const passwordForm = document.getElementById('password-form');
  const currentPasswordInput = document.getElementById('current-password');
  const newPasswordInput = document.getElementById('new-password');
  const confirmPasswordInput = document.getElementById('confirm-new-password');
  const newPasswordRules = document.getElementById('new-password-rules');
  const passwordBtn = document.getElementById('password-btn');

  attachPasswordToggle(currentPasswordInput);
  attachPasswordToggle(newPasswordInput);
  attachPasswordToggle(confirmPasswordInput);
  renderPasswordChecklist(newPasswordInput, newPasswordRules);

  let avatarObjectUrl = null;
  window.addEventListener('beforeunload', () => {
    if (avatarObjectUrl) URL.revokeObjectURL(avatarObjectUrl);
  });

  await refreshCurrentUser();
  if (window.Nav) window.Nav.renderNavbar();
  const user = requireRole(null, msgBox);
  if (!user) return;

  function renderInitialFallback(name) {
    clearEl(avatarContainer);
    const initial = (name || '?').trim().charAt(0).toUpperCase() || '?';
    avatarContainer.appendChild(el('span', { className: 'avatar-fallback', text: initial }));
  }

  async function loadAvatar(u) {
    if (!u.avatar || !u.avatar.filename) {
      avatarUploadUI.setFileName('');
      renderInitialFallback(u.name);
      return;
    }
    avatarUploadUI.setFileName(u.avatar.filename);
    try {
      if (avatarObjectUrl) URL.revokeObjectURL(avatarObjectUrl);
      avatarObjectUrl = await fetchAvatarObjectUrl();
      clearEl(avatarContainer);
      avatarContainer.appendChild(
        el('img', {
          className: 'avatar-img',
          src: avatarObjectUrl,
          alt: `${u.name}'s profile photo`,
        })
      );
    } catch (_) {
      renderInitialFallback(u.name);
    }
  }

  function populateProfile(u) {
    nameInput.value = u.name || '';
    emailInput.value = u.email || '';
    clearEl(roleContainer);
    roleContainer.appendChild(roleBadge(u.role));
  }

  populateProfile(user);
  await loadAvatar(user);

  avatarInput.addEventListener('change', () => {
    const file = avatarInput.files && avatarInput.files[0];
    if (!file) {
      const u = window.API.getUser();
      avatarUploadUI.setFileName(u && u.avatar ? u.avatar.filename : '');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      showMessage(msgBox, 'error', 'Profile photo must be 2 MB or smaller.');
      avatarInput.value = '';
      const u = window.API.getUser();
      avatarUploadUI.setFileName(u && u.avatar ? u.avatar.filename : '');
      return;
    }
    showMessage(msgBox, null);
    avatarUploadUI.setFileName(file.name);
    if (avatarObjectUrl) URL.revokeObjectURL(avatarObjectUrl);
    avatarObjectUrl = URL.createObjectURL(file);
    clearEl(avatarContainer);
    avatarContainer.appendChild(
      el('img', {
        className: 'avatar-img',
        src: avatarObjectUrl,
        alt: 'Selected profile photo preview',
      })
    );
  });

  avatarForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    showMessage(msgBox, null);

    const file = avatarInput.files && avatarInput.files[0];
    if (!file) {
      showMessage(msgBox, 'error', 'Please choose an image file.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      showMessage(msgBox, 'error', 'Profile photo must be 2 MB or smaller.');
      return;
    }

    avatarBtn.disabled = true;
    avatarBtn.textContent = 'Uploading...';
    try {
      const fd = new FormData();
      fd.append('avatar', file);
      const data = await request('/api/users/me/avatar', {
        method: 'PUT',
        body: fd,
      });
      setAuth(getToken(), data.user);
      avatarInput.value = '';
      await loadAvatar(data.user);
      showMessage(msgBox, 'success', 'Profile photo updated.');
    } catch (err) {
      showMessage(msgBox, 'error', err.message);
    } finally {
      avatarBtn.disabled = false;
      avatarBtn.textContent = 'Upload Photo';
    }
  });

  profileForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    showMessage(msgBox, null);

    profileBtn.disabled = true;
    profileBtn.textContent = 'Saving...';
    try {
      const data = await request('/api/users/me', {
        method: 'PATCH',
        body: {
          name: nameInput.value.trim(),
          email: emailInput.value.trim(),
        },
      });
      setAuth(getToken(), data.user);
      populateProfile(data.user);
      if (window.Nav) window.Nav.renderNavbar();
      if (!data.user.avatar) renderInitialFallback(data.user.name);
      showMessage(msgBox, 'success', 'Profile details updated.');
    } catch (err) {
      showMessage(msgBox, 'error', err.message);
    } finally {
      profileBtn.disabled = false;
      profileBtn.textContent = 'Save Profile';
    }
  });

  passwordForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    showMessage(msgBox, null);

    const currentPassword = currentPasswordInput.value;
    const newPassword = newPasswordInput.value;
    const confirmPassword = confirmPasswordInput.value;

    const missing = validateStrongPassword(newPassword);
    if (missing.length > 0) {
      showMessage(msgBox, 'error', `New password must include: ${missing.join(', ')}.`);
      return;
    }

    if (newPassword !== confirmPassword) {
      showMessage(msgBox, 'error', 'New passwords do not match.');
      return;
    }

    passwordBtn.disabled = true;
    passwordBtn.textContent = 'Updating...';
    try {
      await request('/api/users/me/password', {
        method: 'PATCH',
        body: { currentPassword, newPassword, confirmPassword },
      });
      passwordForm.reset();
      newPasswordInput.dispatchEvent(new Event('input'));
      showMessage(msgBox, 'success', 'Password updated successfully.');
    } catch (err) {
      showMessage(msgBox, 'error', err.message);
    } finally {
      passwordBtn.disabled = false;
      passwordBtn.textContent = 'Update Password';
    }
  });
});
