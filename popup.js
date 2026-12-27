'use strict';

const statusDot = document.getElementById('statusDot');
const statusTitle = document.getElementById('statusTitle');
const statusMeta = document.getElementById('statusMeta');
const platformBadge = document.getElementById('platformBadge');
const formatRow = document.getElementById('formatRow');
const formatSelect = document.getElementById('formatSelect');
const downloadBtn = document.getElementById('downloadBtn');
const btnLabel = document.getElementById('btnLabel');
const btnIcon = document.getElementById('btnIcon');
const copyCmdBtn = document.getElementById('copyCmdBtn');
const feedback = document.getElementById('feedback');
const toggleFloating = document.getElementById('toggleFloating');
const toggleSaveAs = document.getElementById('toggleSaveAs');
const filenamePattern = document.getElementById('filenamePattern');
const historyList = document.getElementById('historyList');
const clearHistoryBtn = document.getElementById('clearHistoryBtn');

const ICON_DL = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/></svg>`;
const ICON_SPIN = `<svg class="spin" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 3a9 9 0 1 0 9 9"/></svg>`;

const PLATFORM_META = {
  instagram: { label: 'Instagram', tag: 'IG', cls: 'ig', btnLabel: 'Baixar Reels na tela' },
  x: { label: 'X.com', tag: 'X', cls: 'x', btnLabel: 'Baixar vídeo do X' },
  youtube: { label: 'YouTube', tag: 'YT', cls: 'yt', btnLabel: 'Baixar vídeo do YouTube' },
  youtube_shorts: { label: 'Shorts', tag: 'SHORTS', cls: 'yt', btnLabel: 'Baixar Short na tela' }
};

let activeTabId = null;
let lastSuggestedCommand = null;

function showFeedback(text, type = 'ok') {
  feedback.textContent = text;
  feedback.className = `feedback ${type}`;
  feedback.hidden = false;
}

function formatTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

function applyPlatformTheme(platform) {
  const meta = PLATFORM_META[platform] || PLATFORM_META.instagram;
  platformBadge.textContent = meta.label;
  platformBadge.className = `platform-badge ${meta.cls}`;
  platformBadge.hidden = false;

  downloadBtn.classList.remove('x', 'yt');
  if (meta.cls === 'x') downloadBtn.classList.add('x');
  if (meta.cls === 'yt') downloadBtn.classList.add('yt');
  btnLabel.textContent = meta.btnLabel;
}

function populateFormats(options) {
  formatSelect.innerHTML = '';
  if (!Array.isArray(options) || options.length === 0) {
    formatRow.hidden = true;
    return;
  }
  for (const opt of options) {
    const el = document.createElement('option');
    el.value = opt.id;
    el.textContent = opt.label || opt.id;
    formatSelect.appendChild(el);
  }
  formatRow.hidden = options.length <= 1;
}

function setSuggestedCommand(cmd) {
  lastSuggestedCommand = cmd || null;
  copyCmdBtn.hidden = !lastSuggestedCommand;
}

async function loadHistory() {
  try {
    const res = await chrome.runtime.sendMessage({ type: 'GET_HISTORY' });
    const items = res?.history || [];
    historyList.innerHTML = '';

    if (items.length === 0) {
      clearHistoryBtn.hidden = true;
      const li = document.createElement('li');
      li.className = 'history-empty';
      li.textContent = 'Nenhum download ainda.';
      historyList.appendChild(li);
      return;
    }

    clearHistoryBtn.hidden = false;
    for (const item of items.slice(0, 8)) {
      const meta = PLATFORM_META[item.platform] || PLATFORM_META.instagram;
      const li = document.createElement('li');
      li.className = 'history-item';

      const left = document.createElement('div');
      left.className = 'history-left';

      const tag = document.createElement('span');
      tag.className = `history-tag ${meta.cls}`;
      tag.textContent = meta.tag;

      const name = document.createElement('span');
      name.className = 'history-name';
      const label = item.title
        ? item.title
        : (item.username ? `@${item.username}` : (item.shortcode || 'Vídeo'));
      name.textContent = label;
      name.title = item.filename || label;

      left.appendChild(tag);
      left.appendChild(name);

      const time = document.createElement('span');
      time.className = 'history-time';
      time.textContent = formatTime(item.downloadedAt);

      li.appendChild(left);
      li.appendChild(time);
      historyList.appendChild(li);
    }
  } catch {}
}

async function loadSettings() {
  const settings = await chrome.storage.sync.get({
    showFloatingButton: true,
    saveAs: false,
    filenamePattern: 'user_code'
  });
  toggleFloating.checked = settings.showFloatingButton !== false;
  toggleSaveAs.checked = Boolean(settings.saveAs);
  filenamePattern.value = settings.filenamePattern || 'user_code';
}

function isSupportedUrl(url) {
  if (!url) return false;
  return (
    url.includes('instagram.com') ||
    url.includes('x.com') ||
    url.includes('twitter.com') ||
    url.includes('youtube.com')
  );
}

async function inspectActiveTab() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !isSupportedUrl(tab.url)) {
      statusDot.className = 'status-dot warn';
      statusTitle.textContent = 'Site não suportado';
      statusMeta.textContent = 'Abra Instagram, X.com ou YouTube.';
      platformBadge.hidden = true;
      downloadBtn.disabled = true;
      return;
    }

    activeTabId = tab.id;
    const res = await chrome.tabs.sendMessage(tab.id, { type: 'GET_ACTIVE_REEL_INFO' });

    if (!res?.ok || !res.found) {
      if (res?.platform) applyPlatformTheme(res.platform);
      statusDot.className = 'status-dot warn';
      statusTitle.textContent = 'Nenhum vídeo visível';
      statusMeta.textContent = 'Abra ou role até um vídeo/Short na tela.';
      downloadBtn.disabled = true;
      return;
    }

    const info = res.info || {};
    applyPlatformTheme(info.platform || 'instagram');

    statusDot.className = info.hasCipheredOnly ? 'status-dot warn' : 'status-dot ready';
    statusTitle.textContent = info.title
      ? info.title
      : (info.username ? `@${info.username}` : 'Vídeo detectado');

    const parts = [];
    if (info.username && info.title) parts.push(`@${info.username}`);
    if (info.shortcode) parts.push(info.shortcode);
    if (info.width && info.height) parts.push(`${info.width}×${info.height}`);
    if (info.hasDirectUrl) parts.push('pronto');
    else if (info.hasCipheredOnly) parts.push('protegido (yt-dlp)');
    statusMeta.textContent = parts.length > 0 ? parts.join(' • ') : 'Pronto para baixar';

    populateFormats(info.options);
    setSuggestedCommand(info.suggestedCommand);
    downloadBtn.disabled = false;
  } catch {
    statusDot.className = 'status-dot warn';
    statusTitle.textContent = 'Recarregue a página';
    statusMeta.textContent = 'Pressione F5 na aba para ativar a extensão.';
    downloadBtn.disabled = true;
  }
}

downloadBtn.addEventListener('click', async () => {
  if (!activeTabId) return;
  downloadBtn.disabled = true;
  btnIcon.innerHTML = ICON_SPIN;
  const originalLabel = btnLabel.textContent;
  btnLabel.textContent = 'Baixando...';
  feedback.hidden = true;

  try {
    const selectedFormat = !formatRow.hidden ? formatSelect.value : null;
    const res = await chrome.tabs.sendMessage(activeTabId, {
      type: 'TRIGGER_DOWNLOAD_ACTIVE',
      formatId: selectedFormat
    });
    if (res?.ok) {
      const warn = res.media?.mayLackAudio ? ' (aviso: vídeo sem áudio muxado)' : '';
      showFeedback(`Download iniciado${res.filename ? `: ${res.filename}` : ''}${warn}`, 'ok');
      if (Array.isArray(res.media?.options) && res.media.options.length > 0 && formatRow.hidden) {
        populateFormats(res.media.options);
      }
      await loadHistory();
    } else {
      if (res?.suggestedCommand) setSuggestedCommand(res.suggestedCommand);
      showFeedback(res?.error || 'Não foi possível baixar este vídeo.', 'err');
    }
  } catch {
    showFeedback('Recarregue a aba (F5) e tente novamente.', 'err');
  } finally {
    btnIcon.innerHTML = ICON_DL;
    btnLabel.textContent = originalLabel;
    downloadBtn.disabled = false;
  }
});

copyCmdBtn.addEventListener('click', async () => {
  if (!lastSuggestedCommand) return;
  try {
    await navigator.clipboard.writeText(lastSuggestedCommand);
    showFeedback('Comando yt-dlp copiado para a área de transferência!', 'ok');
  } catch {
    showFeedback(`Copie manualmente: ${lastSuggestedCommand}`, 'err');
  }
});

toggleFloating.addEventListener('change', async () => {
  const enabled = toggleFloating.checked;
  await chrome.storage.sync.set({ showFloatingButton: enabled });
  if (activeTabId) {
    chrome.tabs.sendMessage(activeTabId, { type: 'SET_FLOATING_VISIBILITY', enabled }).catch(() => {});
  }
});

toggleSaveAs.addEventListener('change', async () => {
  await chrome.storage.sync.set({ saveAs: toggleSaveAs.checked });
});

filenamePattern.addEventListener('change', async () => {
  await chrome.storage.sync.set({ filenamePattern: filenamePattern.value });
});

clearHistoryBtn.addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'CLEAR_HISTORY' });
  await loadHistory();
});

loadSettings();
loadHistory();
inspectActiveTab();
