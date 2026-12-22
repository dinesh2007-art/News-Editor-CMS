document.addEventListener('DOMContentLoaded', () => {
  const { request, setAuth, showMessage, flashMessage, getUser, attachPasswordToggle } = window.API;
  const form = document.getElementById('login-form');
  const msgBox = document.getElementById('page-message');
  const submitBtn = document.getElementById('submit-btn');
  const passwordInput = document.getElementById('password');

  attachPasswordToggle(passwordInput);

  if (getUser()) {
    window.location.replace('/');
    return;
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    showMessage(msgBox, null);

    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;

    submitBtn.disabled = true;
    submitBtn.textContent = 'Signing in...';

    try {
      const data = await request('/api/auth/login', {
        method: 'POST',
        body: { email, password },
      });

      setAuth(data.token, data.user);
      flashMessage('success', `Welcome back, ${data.user.name}.`);

      if (data.user.role === 'editor') {
        window.location.href = '/review-queue.html';
      } else if (data.user.role === 'reporter') {
        window.location.href = '/my-articles.html';
      } else {
        window.location.href = '/';
      }
    } catch (err) {
      showMessage(msgBox, 'error', err.message);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Sign In';
    }
  });
});
