const $ = (id) => document.getElementById(id);
// Opened as a file, the page is not the extension and cannot save anything.
if (!globalThis.chrome?.storage) {
  $('save').disabled = true;
  $('status').textContent = "This is only the file. Close this tab, click the puzzle piece in Chrome's toolbar, then Vexel for TikTok. Not in the list? Add the extension first: chrome://extensions, Developer mode, Load unpacked, choose the vidiq-clone\\extension folder.";
  throw new Error('Not opened as the extension.');
}
chrome.storage.local.get(['account', 'on', 'status']).then((s) => { $('account').value = s.account || ''; $('on').checked = s.on !== false; $('status').textContent = s.status || ''; });
$('save').onclick = async () => {
  const account = $('account').value.trim(), on = $('on').checked;
  if (on && !account) { $('status').textContent = 'Write the account first, the same way as in Vexel.'; return; }
  const status = on ? 'On. Vexel opens this Chrome by itself when it has work, and closes it again.' : 'Off.';
  await chrome.storage.local.set({ account, on, status });
  $('status').textContent = status;
};
