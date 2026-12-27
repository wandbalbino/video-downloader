'use strict';

const HISTORY_KEY = 'ird_download_history';
const MAX_HISTORY = 20;

const PLATFORM_FOLDERS = {
  instagram: 'Instagram_Reels',
  x: 'X_Videos',
  youtube: 'YouTube_Videos',
  youtube_shorts: 'YouTube_Shorts'
};

function sanitizeSegment(value, fallback = '') {
  if (!value || typeof value !== 'string') return fallback;
  return value
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
    .replace(/\s+/g, '_')
    .replace(/\.+$/g, '')
    .replace(/_+/g, '_')
    .trim()
    .slice(0, 60) || fallback;
}

function buildFilename({ platform, username, shortcode, title, ext, pattern, isAudioOnly }) {
  const folder = PLATFORM_FOLDERS[platform] || 'Instagram_Reels';
  const safeExt = ['mp4', 'webm', 'm4a'].includes(String(ext || '').toLowerCase())
    ? String(ext).toLowerCase()
    : 'mp4';

  const defaultUser = platform === 'x' ? 'x' : (platform?.startsWith('youtube') ? 'youtube' : 'instagram');
  const user = sanitizeSegment(username ? username.replace(/^@/, '') : '', defaultUser);
  const code = sanitizeSegment(shortcode || '', String(Date.now()));
  const safeTitle = title ? sanitizeSegment(title, '') : '';
  const dateStr = new Date().toISOString().slice(0, 10);
  const suffix = isAudioOnly ? '_audio' : '';

  let name;
  switch (pattern) {
    case 'shortcode':
      name = `${code}${suffix}`;
      break;
    case 'date_user_code':
      name = safeTitle ? `${dateStr}_${safeTitle}_${code}${suffix}` : `${dateStr}_${user}_${code}${suffix}`;
      break;
    case 'user_code':
    default:
      name = safeTitle ? `${user}_${safeTitle}_${code}${suffix}` : `${user}_${code}${suffix}`;
      break;
  }

  return `${folder}/${name}.${safeExt}`;
}

async function addToHistory(entry) {
  try {
    const data = await chrome.storage.local.get(HISTORY_KEY);
    const list = Array.isArray(data[HISTORY_KEY]) ? data[HISTORY_KEY] : [];
    const next = [entry, ...list.filter((item) => item.shortcode !== entry.shortcode || item.url !== entry.url)].slice(
      0,
      MAX_HISTORY
    );
    await chrome.storage.local.set({ [HISTORY_KEY]: next });
  } catch {}
}

function startDownload(options) {
  return new Promise((resolve) => {
    chrome.downloads.download(options, (downloadId) => {
      if (chrome.runtime.lastError || !downloadId) {
        resolve({
          ok: false,
          error: chrome.runtime.lastError?.message || 'Falha ao iniciar o download.'
        });
        return;
      }
      resolve({ ok: true, downloadId });
    });
  });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== 'object') return false;

  if (message.type === 'DOWNLOAD_REEL') {
    (async () => {
      const {
        platform,
        url,
        username,
        shortcode,
        title,
        ext,
        isAudioOnly,
        width,
        height,
        mayLackAudio,
        thumbUrl
      } = message.payload || {};

      if (!url || !/^https?:\/\//i.test(url)) {
        sendResponse({ ok: false, error: 'URL de mídia inválida.' });
        return;
      }

      const settings = await chrome.storage.sync.get({ filenamePattern: 'user_code', saveAs: false });
      const filename = buildFilename({
        platform: platform || 'instagram',
        username,
        shortcode,
        title,
        ext,
        isAudioOnly,
        pattern: settings.filenamePattern
      });

      const res = await startDownload({
        url,
        filename,
        saveAs: Boolean(settings.saveAs),
        conflictAction: 'uniquify'
      });

      if (res.ok) {
        await addToHistory({
          id: res.downloadId,
          platform: platform || 'instagram',
          filename,
          username: username || null,
          title: title || null,
          shortcode: shortcode || null,
          ext: ext || 'mp4',
          width: width || 0,
          height: height || 0,
          mayLackAudio: Boolean(mayLackAudio),
          isAudioOnly: Boolean(isAudioOnly),
          thumbUrl: thumbUrl || null,
          url,
          downloadedAt: Date.now()
        });
      }

      sendResponse({ ...res, filename });
    })();
    return true;
  }

  if (message.type === 'GET_HISTORY') {
    chrome.storage.local.get(HISTORY_KEY).then((data) => {
      sendResponse({ ok: true, history: Array.isArray(data[HISTORY_KEY]) ? data[HISTORY_KEY] : [] });
    });
    return true;
  }

  if (message.type === 'CLEAR_HISTORY') {
    chrome.storage.local.set({ [HISTORY_KEY]: [] }).then(() => {
      sendResponse({ ok: true });
    });
    return true;
  }

  return false;
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'download-active-reel') return;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url) return;
    const supported =
      tab.url.includes('instagram.com') ||
      tab.url.includes('x.com') ||
      tab.url.includes('twitter.com') ||
      tab.url.includes('youtube.com');
    if (!supported) return;
    chrome.tabs.sendMessage(tab.id, { type: 'TRIGGER_DOWNLOAD_ACTIVE' }).catch(() => {});
  } catch {}
});
