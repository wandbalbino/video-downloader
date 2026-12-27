(() => {
  'use strict';

  if (window.__INSTA_REELS_DOWNLOADER_CONTENT__) return;
  window.__INSTA_REELS_DOWNLOADER_CONTENT__ = true;

  const CHANNEL = 'insta-reels-downloader';
  const PENDING = new Map();
  let reqCounter = 0;
  let targetCounter = 0;
  let showFloatingButton = true;
  let isDownloading = false;
  let currentActiveVideo = null;
  let currentRectTimer = null;
  let toastTimer = null;
  let statusResetTimer = null;

  function detectPlatform() {
    const h = window.location.hostname.toLowerCase();
    if (h.includes('instagram.com')) return 'instagram';
    if (h === 'x.com' || h.endsWith('.x.com') || h.includes('twitter.com')) return 'x';
    if (h.includes('youtube.com')) {
      return /^\/shorts\//.test(window.location.pathname) ? 'youtube_shorts' : 'youtube';
    }
    return 'instagram';
  }

  function isYouTubeVideoPage() {
    const p = window.location.pathname;
    return p.startsWith('/watch') || p.startsWith('/shorts/') || p.startsWith('/live/') || p.startsWith('/embed/');
  }

  const ICON_DOWNLOAD = `
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M12 3v12"/>
      <path d="m7 10 5 5 5-5"/>
      <path d="M5 20h14"/>
    </svg>`;
  const ICON_SPINNER = `
    <svg class="ird-spin" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true">
      <path d="M12 3a9 9 0 1 0 9 9"/>
    </svg>`;
  const ICON_CHECK = `
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="m5 13 4 4L19 7"/>
    </svg>`;
  const ICON_ERROR = `
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9"/>
      <path d="M12 8v5"/>
      <path d="M12 16h.01"/>
    </svg>`;

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const msg = event.data;
    if (!msg || msg.channel !== CHANNEL || msg.direction !== 'from-page') return;
    const pending = PENDING.get(msg.requestId);
    if (!pending) return;
    clearTimeout(pending.timer);
    PENDING.delete(msg.requestId);
    pending.resolve(msg.data);
  });

  function sendToPage(type, payload = {}, timeoutMs = 15000) {
    return new Promise((resolve) => {
      const requestId = `ird_${Date.now()}_${++reqCounter}`;
      const timer = setTimeout(() => {
        PENDING.delete(requestId);
        resolve({ ok: false, error: 'Tempo esgotado ao buscar informações do vídeo.' });
      }, timeoutMs);
      PENDING.set(requestId, { resolve, timer });
      window.postMessage(
        { channel: CHANNEL, direction: 'to-page', requestId, type, payload },
        window.location.origin
      );
    });
  }

  function isVideoVisible(video) {
    if (!video) return false;
    const rect = video.getBoundingClientRect();
    if (rect.width < 120 || rect.height < 120) return false;
    const style = window.getComputedStyle(video);
    if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) {
      return false;
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const visibleW = Math.max(0, Math.min(rect.right, vw) - Math.max(rect.left, 0));
    const visibleH = Math.max(0, Math.min(rect.bottom, vh) - Math.max(rect.top, 0));
    return visibleW * visibleH >= 120 * 120;
  }

  function findActiveVideo() {
    const platform = detectPlatform();

    if (platform === 'youtube' || platform === 'youtube_shorts') {
      if (!isYouTubeVideoPage()) return null;
      if (platform === 'youtube_shorts') {
        const activeShortVid = document.querySelector('ytd-reel-video-renderer[is-active] video');
        if (isVideoVisible(activeShortVid)) return activeShortVid;
      } else {
        const mainVid = document.querySelector('#movie_player video.html5-main-video');
        if (isVideoVisible(mainVid)) return mainVid;
      }
    }

    const videos = Array.from(document.querySelectorAll('video'));
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let best = null;
    let bestScore = 0;

    for (const video of videos) {
      const rect = video.getBoundingClientRect();
      if (rect.width < 120 || rect.height < 120) continue;

      const style = window.getComputedStyle(video);
      if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) {
        continue;
      }

      const visibleW = Math.max(0, Math.min(rect.right, vw) - Math.max(rect.left, 0));
      const visibleH = Math.max(0, Math.min(rect.bottom, vh) - Math.max(rect.top, 0));
      const visibleArea = visibleW * visibleH;
      if (visibleArea < 120 * 120) continue;

      const totalArea = rect.width * rect.height;
      const ratio = visibleArea / Math.max(1, totalArea);
      if (ratio < 0.25) continue;

      const centerDist = Math.abs(rect.top + rect.height / 2 - vh / 2);
      const centerBonus = Math.max(0, 1 - centerDist / vh) * 0.25;
      const playingBonus = !video.paused && !video.ended ? 0.15 : 0;
      const score = visibleArea * (1 + centerBonus + playingBonus);

      if (score > bestScore) {
        bestScore = score;
        best = video;
      }
    }

    return best;
  }

  function extractIgShortcodeFromPath(pathname) {
    if (!pathname) return null;
    const m = pathname.match(/^\/(?:reel|reels|p|tv)\/([A-Za-z0-9_-]{6,20})(?:\/|$|\?)/);
    return m ? m[1] : null;
  }

  const IG_RESERVED = new Set([
    'reel', 'reels', 'p', 'tv', 'explore', 'stories', 'direct', 'accounts',
    'about', 'legal', 'privacy', 'terms', 'directory', 'audio', 'tags', 'locations'
  ]);

  const X_RESERVED = new Set([
    'home', 'explore', 'notifications', 'messages', 'bookmarks', 'lists',
    'communities', 'premium', 'verified-choose', 'settings', 'search', 'compose',
    'i', 'intent', 'share', 'hashtag', 'tos', 'privacy'
  ]);

  function extractDomHints(videoEl) {
    const platform = detectPlatform();
    let shortcode = null;
    let username = null;

    if (platform === 'youtube' || platform === 'youtube_shorts') {
      const p = window.location.pathname;
      const sm = p.match(/^\/shorts\/([A-Za-z0-9_-]{8,15})/);
      const lm = p.match(/^\/live\/([A-Za-z0-9_-]{8,15})/);
      const em = p.match(/^\/embed\/([A-Za-z0-9_-]{8,15})/);
      const vm = new URLSearchParams(window.location.search).get('v');
      shortcode = sm?.[1] || lm?.[1] || em?.[1] || vm || null;
      return { platform, shortcode, username: null };
    }

    if (platform === 'x') {
      const article = videoEl?.closest?.('article') || null;
      if (article) {
        const statusLink = article.querySelector('a[href*="/status/"]');
        if (statusLink) {
          const href = statusLink.getAttribute('href') || '';
          const sm = href.match(/^\/([A-Za-z0-9_]{1,20})\/status\/(\d{8,25})/);
          if (sm) {
            if (!X_RESERVED.has(sm[1].toLowerCase())) username = sm[1];
            shortcode = sm[2];
          } else {
            const tm = href.match(/\/status\/(\d{8,25})/);
            if (tm) shortcode = tm[1];
          }
        }
      }
      if (!shortcode) {
        const pm = window.location.pathname.match(/^\/([A-Za-z0-9_]{1,20})\/status\/(\d{8,25})/);
        if (pm) {
          if (!username && !X_RESERVED.has(pm[1].toLowerCase())) username = pm[1];
          shortcode = pm[2];
        }
      }
      return { platform, shortcode, username };
    }

    // Instagram
    if (videoEl) {
      let node = videoEl;
      for (let i = 0; i < 12 && node && node !== document.body; i++) {
        if (!shortcode) {
          const postLinks = node.querySelectorAll?.('a[href*="/reel/"], a[href*="/reels/"], a[href*="/p/"]') || [];
          for (const a of postLinks) {
            const href = a.getAttribute('href') || '';
            const code = extractIgShortcodeFromPath(href.split('?')[0]);
            if (code) {
              shortcode = code;
              break;
            }
          }
        }
        if (!username) {
          const userLinks = node.querySelectorAll?.('a[href^="/"]') || [];
          for (const a of userLinks) {
            const href = (a.getAttribute('href') || '').split('?')[0];
            const m = href.match(/^\/([A-Za-z0-9._]{2,30})\/$/);
            if (!m) continue;
            const candidate = m[1];
            if (IG_RESERVED.has(candidate.toLowerCase())) continue;
            const txt = (a.textContent || '').trim();
            if (txt && (txt === candidate || txt === `@${candidate}` || a.closest('header'))) {
              username = candidate;
              break;
            }
          }
        }
        if (shortcode && username) break;
        node = node.parentElement;
      }
    }

    if (!shortcode) {
      shortcode = extractIgShortcodeFromPath(window.location.pathname);
    }

    return { platform, shortcode, username };
  }

  function tagVideoElement(videoEl) {
    if (!videoEl) return null;
    const id = String(++targetCounter);
    videoEl.setAttribute('data-ird-target', id);
    return id;
  }

  function untagVideoElement(videoEl) {
    if (!videoEl) return;
    videoEl.removeAttribute('data-ird-target');
  }

  async function browserBlobFallback(url, filenameBase, ext = 'mp4') {
    const res = await fetch(url, { credentials: 'omit' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objUrl;
    a.download = `${filenameBase}.${ext}`;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(objUrl);
    }, 3000);
  }

  const btn = document.createElement('button');
  btn.id = 'ird-floating-btn';
  btn.type = 'button';
  btn.title = 'Baixar este vídeo (Alt+Shift+D)';
  btn.setAttribute('aria-label', 'Baixar vídeo na tela');
  btn.innerHTML = `<span class="ird-icon">${ICON_DOWNLOAD}</span><span class="ird-label">Baixar</span>`;
  btn.style.display = 'none';

  const toast = document.createElement('div');
  toast.id = 'ird-toast';
  toast.setAttribute('role', 'status');
  toast.setAttribute('aria-live', 'polite');

  function ensureUiMounted() {
    if (!document.body) return;
    if (!btn.isConnected) document.body.appendChild(btn);
    if (!toast.isConnected) document.body.appendChild(toast);
  }

  function showToast(text, kind = 'info', duration = 3600) {
    ensureUiMounted();
    toast.textContent = text;
    toast.className = `ird-toast-visible ird-toast-${kind}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.remove('ird-toast-visible');
    }, duration);
  }

  function setButtonState(state, label) {
    btn.classList.remove('ird-loading', 'ird-success', 'ird-error');
    const iconSpan = btn.querySelector('.ird-icon');
    const labelSpan = btn.querySelector('.ird-label');

    if (state === 'loading') {
      btn.classList.add('ird-loading');
      iconSpan.innerHTML = ICON_SPINNER;
      labelSpan.textContent = label || 'Baixando...';
      btn.disabled = true;
    } else if (state === 'success') {
      btn.classList.add('ird-success');
      iconSpan.innerHTML = ICON_CHECK;
      labelSpan.textContent = label || 'Salvo!';
      btn.disabled = false;
    } else if (state === 'error') {
      btn.classList.add('ird-error');
      iconSpan.innerHTML = ICON_ERROR;
      labelSpan.textContent = label || 'Erro';
      btn.disabled = false;
    } else {
      iconSpan.innerHTML = ICON_DOWNLOAD;
      labelSpan.textContent = label || 'Baixar';
      btn.disabled = false;
    }

    clearTimeout(statusResetTimer);
    if (state === 'success' || state === 'error') {
      statusResetTimer = setTimeout(() => {
        if (!isDownloading) setButtonState('idle');
      }, 2600);
    }
  }

  function updateButtonPosition() {
    if (!showFloatingButton) {
      btn.style.display = 'none';
      return;
    }

    const active = findActiveVideo();
    currentActiveVideo = active;

    if (!active) {
      btn.style.display = 'none';
      return;
    }

    ensureUiMounted();
    const platform = detectPlatform();
    btn.dataset.platform = platform;

    const rect = active.getBoundingClientRect();
    const margin = 14;
    const btnHeight = 38;
    const btnWidth = btn.offsetWidth || 104;

    let top = rect.top + margin;
    let left = rect.right - btnWidth - margin;

    // No YouTube watch, mantém logo abaixo da barra fixa de topo se necessário
    if (platform === 'youtube') {
      top = Math.max(rect.top + margin, 68);
    }

    top = Math.max(12, Math.min(window.innerHeight - btnHeight - 12, top));
    left = Math.max(12, Math.min(window.innerWidth - btnWidth - 12, left));

    btn.style.top = `${Math.round(top)}px`;
    btn.style.left = `${Math.round(left)}px`;
    btn.style.display = 'inline-flex';
  }

  function schedulePositionUpdate() {
    if (currentRectTimer) return;
    currentRectTimer = requestAnimationFrame(() => {
      currentRectTimer = null;
      updateButtonPosition();
    });
  }

  async function downloadActiveReel(extraOptions = {}) {
    if (isDownloading) return { ok: false, error: 'Um download já está em andamento.' };

    const video = findActiveVideo() || currentActiveVideo;
    if (!video) {
      showToast('Nenhum vídeo visível na tela.', 'error');
      return { ok: false, error: 'Nenhum vídeo visível na tela.' };
    }

    isDownloading = true;
    setButtonState('loading', 'Buscando...');

    const hints = extractDomHints(video);
    const targetId = tagVideoElement(video);

    try {
      const resolved = await sendToPage('RESOLVE_REEL', {
        targetId,
        shortcode: hints.shortcode,
        username: hints.username,
        formatId: extraOptions.formatId || null
      });

      if (!resolved || !resolved.ok || !resolved.media?.url) {
        const errMsg = resolved?.error || 'Não foi possível encontrar o vídeo.';
        setButtonState('error', 'Falhou');
        showToast(errMsg, 'error', 5200);
        return {
          ok: false,
          error: errMsg,
          needsExternalTool: Boolean(resolved?.needsExternalTool),
          suggestedCommand: resolved?.suggestedCommand || null
        };
      }

      const media = resolved.media;
      const finalPlatform = media.platform || hints.platform;
      const ext = media.ext || 'mp4';
      setButtonState('loading', 'Salvando...');

      const dlResp = await chrome.runtime.sendMessage({
        type: 'DOWNLOAD_REEL',
        payload: {
          platform: finalPlatform,
          url: media.url,
          username: media.username || hints.username,
          shortcode: media.shortcode || hints.shortcode,
          title: media.title || null,
          ext,
          isAudioOnly: Boolean(media.isAudioOnly),
          width: media.width || 0,
          height: media.height || 0,
          mayLackAudio: Boolean(media.mayLackAudio),
          thumbUrl: media.thumbUrl || video.poster || null
        }
      });

      if (!dlResp || !dlResp.ok) {
        const fallbackName = `${media.username || hints.username || finalPlatform}_${media.shortcode || hints.shortcode || Date.now()}`
          .replace(/[<>:"/\\|?*\x00-\x1F]/g, '');
        await browserBlobFallback(media.url, fallbackName, ext);
      }

      const audioNote = media.mayLackAudio ? ' (aviso: vídeo sem áudio muxado)' : '';
      const shortName = media.title
        ? media.title.slice(0, 36)
        : (media.username ? `@${media.username}` : 'Vídeo');
      setButtonState('success', 'Salvo!');
      showToast(`Download iniciado: ${shortName}${audioNote}`, media.mayLackAudio ? 'warn' : 'success', 4000);

      return {
        ok: true,
        media,
        filename: dlResp?.filename || null
      };
    } catch (err) {
      const msg = err?.message || 'Erro ao baixar o vídeo.';
      setButtonState('error', 'Erro');
      showToast(msg, 'error', 4600);
      return { ok: false, error: msg };
    } finally {
      untagVideoElement(video);
      isDownloading = false;
    }
  }

  async function getActiveReelInfo() {
    const video = findActiveVideo();
    if (!video) {
      return { ok: true, found: false, platform: detectPlatform() };
    }
    const hints = extractDomHints(video);
    const targetId = tagVideoElement(video);
    try {
      const peek = await sendToPage('PEEK_INFO', {
        targetId,
        shortcode: hints.shortcode,
        username: hints.username
      }, 2800);
      const info = peek?.info || {};
      return {
        ok: true,
        found: true,
        info: {
          platform: info.platform || hints.platform,
          shortcode: info.shortcode || hints.shortcode || null,
          username: info.username || hints.username || null,
          title: info.title || '',
          width: info.width || video.videoWidth || 0,
          height: info.height || video.videoHeight || 0,
          hasDirectUrl: Boolean(info.hasDirectUrl),
          hasCipheredOnly: Boolean(info.hasCipheredOnly),
          suggestedCommand: info.suggestedCommand || null,
          options: Array.isArray(info.options) ? info.options : [],
          thumbUrl: info.thumbUrl || video.poster || null,
          caption: info.caption || ''
        }
      };
    } finally {
      untagVideoElement(video);
    }
  }

  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    downloadActiveReel();
  });

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || typeof message !== 'object') return false;

    if (message.type === 'GET_ACTIVE_REEL_INFO') {
      getActiveReelInfo().then(sendResponse);
      return true;
    }

    if (message.type === 'TRIGGER_DOWNLOAD_ACTIVE') {
      downloadActiveReel({ formatId: message.formatId || null }).then(sendResponse);
      return true;
    }

    if (message.type === 'SET_FLOATING_VISIBILITY') {
      showFloatingButton = Boolean(message.enabled);
      updateButtonPosition();
      sendResponse({ ok: true });
      return false;
    }

    return false;
  });

  chrome.storage.sync.get({ showFloatingButton: true }, (data) => {
    showFloatingButton = data.showFloatingButton !== false;
    updateButtonPosition();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes.showFloatingButton) {
      showFloatingButton = changes.showFloatingButton.newValue !== false;
      updateButtonPosition();
    }
  });

  window.addEventListener('scroll', schedulePositionUpdate, { passive: true, capture: true });
  window.addEventListener('resize', schedulePositionUpdate, { passive: true });
  setInterval(updateButtonPosition, 650);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', updateButtonPosition, { once: true });
  } else {
    updateButtonPosition();
  }
})();
