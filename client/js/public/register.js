document.addEventListener('DOMContentLoaded', () => {
  const {
    request,
    setAuth,
    showMessage,
    flashMessage,
    getUser,
    attachPasswordToggle,
    renderPasswordChecklist,
    validateStrongPassword,
  } = window.API;
  const form = document.getElementById('register-form');
  const msgBox = document.getElementById('page-message');
  const submitBtn = document.getElementById('submit-btn');
  const passwordInput = document.getElementById('password');
  const confirmInput = document.getElementById('confirmPassword');
  const rulesList = document.getElementById('password-rules');

  attachPasswordToggle(passwordInput);
  attachPasswordToggle(confirmInput);
  renderPasswordChecklist(passwordInput, rulesList);

  if (getUser()) {
    window.location.replace('/');
    return;
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    showMessage(msgBox, null);

    const name = document.getElementById('name').value.trim();
    const email = document.getElementById('email').value.trim();
    const password = passwordInput.value;
    const confirmPassword = confirmInput.value;

    const missing = validateStrongPassword(password);
    if (missing.length > 0) {
      showMessage(msgBox, 'error', `Password must include: ${missing.join(', ')}.`);
      return;
    }

    if (password !== confirmPassword) {
      showMessage(msgBox, 'error', 'Passwords do not match.');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Creating account...';

    try {
      const data = await request('/api/auth/register', {
        method: 'POST',
        body: { name, email, password, confirmPassword },
      });

      setAuth(data.token, data.user);
      flashMessage('success', 'Account created. Welcome to News Desk!');
      window.location.href = '/';
    } catch (err) {
      showMessage(msgBox, 'error', err.message);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Register';
    }
  });
});
