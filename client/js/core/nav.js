(function () {
  function renderNavbar() {
    const header = document.getElementById('site-header');
    if (!header) return;

    const { el, clearEl, getUser, clearAuth, roleBadge, flashMessage } = window.API;
    const user = getUser();
    const currentPath = window.location.pathname;

    function navLink(href, label) {
      const isActive =
        href === '/'
          ? currentPath === '/' || currentPath === '/index.html'
          : currentPath === href;
      return el('a', {
        href,
        className: isActive ? 'active' : '',
        text: label,
      });
    }

    const links = [
      navLink('/', 'Home'),
      el('a', { href: '/api/feed.xml', target: '_blank', rel: 'noopener', text: 'RSS Feed' }),
    ];

    if (user && user.role === 'reporter') {
      links.push(navLink('/my-articles.html', 'My Articles'));
      links.push(navLink('/article-form.html', 'New Article'));
    }

    if (user && user.role === 'editor') {
      links.push(navLink('/my-articles.html', 'My Articles'));
      links.push(navLink('/article-form.html', 'Write Article'));
      links.push(navLink('/review-queue.html', 'Review Queue'));
      links.push(navLink('/manage-sections.html', 'Sections'));
      links.push(navLink('/manage-tags.html', 'Tags'));
      links.push(navLink('/manage-users.html', 'Users'));
    }

    if (!user) {
      links.push(navLink('/login.html', 'Login'));
      links.push(navLink('/register.html', 'Register'));
    } else {
      links.push(navLink('/profile.html', 'Profile'));
      const logoutBtn = el('button', {
        type: 'button',
        className: 'btn btn-secondary btn-sm',
        text: 'Logout',
        onClick: () => {
          clearAuth();
          flashMessage('success', 'You have been logged out.');
          window.location.href = '/';
        },
      });
      links.push(
        el(
          'span',
          { className: 'nav-user' },
          el('span', { text: user.name }),
          roleBadge(user.role),
          logoutBtn
        )
      );
    }

    const brand = el(
      'a',
      { href: '/', className: 'brand' },
      el('span', { className: 'brand-mark', 'aria-hidden': 'true' }),
      'News Desk'
    );

    clearEl(header);
    header.className = 'site-header';
    header.appendChild(
      el('div', { className: 'nav-inner' }, brand, el('nav', { className: 'nav-links' }, links))
    );
  }

  function renderFlashIfPresent() {
    const flash = window.API.consumeFlash();
    if (!flash) return;
    const msgBox = document.getElementById('page-message');
    if (msgBox) {
      window.API.showMessage(msgBox, flash.type, flash.message);
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    renderNavbar();
    renderFlashIfPresent();
  });

  window.Nav = { renderNavbar };
})();
