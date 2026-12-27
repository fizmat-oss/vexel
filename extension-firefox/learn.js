// Firefox only: on TikTok's home page (including SPA redirect right after signup/login), finds the signed-in account
// from TikTok's own "Profile" link in the side menu and sends it to background.js immediately.
(() => {
  const isHome = () => /^\/(foryou|explore)?$/.test(location.pathname);
  const profileLink = () => document.querySelector('a[data-e2e="nav-profile"]') || [...document.querySelectorAll('a[href^="/@"]')].find((a) => /^profile$/i.test(a.textContent.trim()));
  let reported = '';
  let homeMisses = 0;

  const check = () => {
    if (/^\/login\b/i.test(location.pathname) && !reported) {
      reported = '__login__';
      chrome.runtime.sendMessage({ learnFailed: { title: document.title.slice(0, 80), login: true, links: 0 } }).catch(() => {});
      return;
    }
    if (!isHome()) return;
    const m = /^\/@([\w.]{2,30})/.exec(profileLink()?.getAttribute('href') || '');
    if (m && m[1] !== reported) {
      reported = m[1];
      chrome.runtime.sendMessage({ me: m[1] }).catch(() => {});
      return;
    }
    if (!reported && ++homeMisses === 25) {
      chrome.runtime.sendMessage({
        learnFailed: {
          title: document.title.slice(0, 80),
          login: !!document.querySelector('[data-e2e="top-login-button"], #header-login-button'),
          links: document.querySelectorAll('a[href^="/@"]').length,
        },
      }).catch(() => {});
    }
  };

  addEventListener('load', () => {
    check();
    // Poll gently so SPA navigation after /signup or /login -> /foryou is picked up without reloading the page.
    const t = setInterval(() => {
      check();
      if (reported && homeMisses > 60) clearInterval(t);
    }, 2000);
    setTimeout(() => clearInterval(t), 15 * 60000);
  });
})();
