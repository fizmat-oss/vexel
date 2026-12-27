// Vexel opens this page in a Chrome profile from this PC (chrome.exe --profile-directory=... <this page>#@account):
// it saves the account, switches the extension on and loads its newest files, so nobody has to click in Chrome.
// Websites cannot open it: the page is not listed in web_accessible_resources.
const account = decodeURIComponent(location.hash.slice(1)), say = (t) => { document.getElementById('status').textContent = t; };
(async () => {
  if (!/^@[\w.]{2,30}$/.test(account)) return say('No TikTok account was given. Nothing was changed.');
  await chrome.storage.local.set({ account, on: true, status: `${new Date().toLocaleString()}: on for ${account}, set up by Vexel.` });
  // Right away: the old version must not start a post in the meantime (a reload would lose it). It closes this tab too.
  chrome.runtime.reload();
})();
