(() => {
  'use strict';

  if (window.__IRD_YT_HOOKED__) return;
  window.__IRD_YT_HOOKED__ = true;

  const CHANNEL = 'insta-reels-downloader';
  const MAX_CACHE = 120;
  const cacheByVideoId = new Map();

  function setBounded(map, key, val) {
    if (!key || !val) return;
    if (map.has(key)) map.delete(key);
    map.set(key, val);
    if (map.size > MAX_CACHE) {
      map.delete(map.keys().next().value);
    }
  }

  function isShortPath(pathname = window.location.pathname) {
    return /^\/shorts\//.test(pathname);
  }

  function extractVideoIdFromUrl(urlStr = window.location.href) {
    try {
      const u = new URL(urlStr, window.location.origin);
      const shortMatch = u.pathname.match(/^\/shorts\/([A-Za-z0-9_-]{8,15})/);
      if (shortMatch) return { videoId: shortMatch[1], isShort: true };
      const liveMatch = u.pathname.match(/^\/live\/([A-Za-z0-9_-]{8,15})/);
      if (liveMatch) return { videoId: liveMatch[1], isShort: false };
      const embedMatch = u.pathname.match(/^\/embed\/([A-Za-z0-9_-]{8,15})/);
      if (embedMatch) return { videoId: embedMatch[1], isShort: false };
      const v = u.searchParams.get('v');
      if (v && /^[A-Za-z0-9_-]{8,15}$/.test(v)) return { videoId: v, isShort: false };
    } catch {}
    return { videoId: null, isShort: isShortPath() };
  }

  function getActiveShortVideoId() {
    const activeReel = document.querySelector('ytd-reel-video-renderer[is-active]');
    if (activeReel) {
      const vid =
        activeReel?.data?.videoId ||
        activeReel?.__data?.data?.videoId ||
        activeReel.getAttribute('video-id') ||
        null;
      if (vid && /^[A-Za-z0-9_-]{8,15}$/.test(vid)) return vid;
    }
    const { videoId } = extractVideoIdFromUrl();
    return videoId;
  }

  function getExtFromMime(mimeType) {
    const m = (mimeType || '').toLowerCase();
    if (m.includes('audio/mp4') || m.includes('m4a')) return 'm4a';
    if (m.includes('audio/webm')) return 'webm';
    if (m.includes('video/webm')) return 'webm';
    return 'mp4';
  }

  function normalizeFormat(f, kind) {
    if (!f || typeof f !== 'object') return null;
    if (!f.url || typeof f.url !== 'string') return null;
    const mimeType = String(f.mimeType || '');
    const isMp4 = mimeType.toLowerCase().includes('mp4');
    const isAudio = mimeType.toLowerCase().startsWith('audio/');
    const width = Number(f.width) || 0;
    const height = Number(f.height) || 0;
    const bitrate = Number(f.bitrate) || 0;
    const qualityLabel = f.qualityLabel || (isAudio ? `${Math.round(bitrate / 1000)}kbps` : `${height || '?'}p`);
    const id = String(f.itag || `${kind}_${qualityLabel}_${bitrate}`);

    return {
      id,
      itag: Number(f.itag) || 0,
      kind, // 'muxed' | 'video' | 'audio'
      url: f.url,
      mimeType,
      ext: getExtFromMime(mimeType),
      isMp4,
      width,
      height,
      bitrate,
      fps: Number(f.fps) || 0,
      qualityLabel,
      label:
        kind === 'muxed'
          ? `${qualityLabel} MP4 (vídeo + áudio)`
          : kind === 'audio'
            ? `Áudio ${getExtFromMime(mimeType).toUpperCase()} (${Math.round(bitrate / 1000)} kbps)`
            : `${qualityLabel} ${getExtFromMime(mimeType).toUpperCase()} (sem áudio)`
    };
  }

  function parsePlayerResponse(pr, source = 'player') {
    if (!pr || typeof pr !== 'object') return null;
    const videoId = pr?.videoDetails?.videoId || null;
    if (!videoId) return null;

    const streaming = pr.streamingData || {};
    const rawMuxed = Array.isArray(streaming.formats) ? streaming.formats : [];
    const rawAdaptive = Array.isArray(streaming.adaptiveFormats) ? streaming.adaptiveFormats : [];

    const hasCipheredOnly =
      rawMuxed.concat(rawAdaptive).some((f) => f && (f.signatureCipher || f.cipher)) &&
      rawMuxed.concat(rawAdaptive).every((f) => !f || !f.url);

    const muxed = rawMuxed
      .map((f) => normalizeFormat(f, 'muxed'))
      .filter(Boolean)
      .sort((a, b) => {
        if (a.isMp4 !== b.isMp4) return a.isMp4 ? -1 : 1;
        if (b.height !== a.height) return b.height - a.height;
        return b.bitrate - a.bitrate;
      });

    const videoOnly = rawAdaptive
      .filter((f) => (f?.mimeType || '').toLowerCase().startsWith('video/'))
      .map((f) => normalizeFormat(f, 'video'))
      .filter(Boolean)
      .sort((a, b) => {
        if (a.isMp4 !== b.isMp4) return a.isMp4 ? -1 : 1;
        if (b.height !== a.height) return b.height - a.height;
        return b.bitrate - a.bitrate;
      });

    const audioOnly = rawAdaptive
      .filter((f) => (f?.mimeType || '').toLowerCase().startsWith('audio/'))
      .map((f) => normalizeFormat(f, 'audio'))
      .filter(Boolean)
      .sort((a, b) => {
        if (a.isMp4 !== b.isMp4) return a.isMp4 ? -1 : 1;
        return b.bitrate - a.bitrate;
      });

    // Deduplica opções de vídeo mantendo melhor bitrate por altura/ext
    const seenVideoKeys = new Set();
    const compactVideoOnly = [];
    for (const v of videoOnly) {
      const key = `${v.height}_${v.ext}`;
      if (seenVideoKeys.has(key)) continue;
      seenVideoKeys.add(key);
      compactVideoOnly.push(v);
      if (compactVideoOnly.length >= 6) break;
    }

    const thumbs = pr?.videoDetails?.thumbnail?.thumbnails;
    const thumbUrl = Array.isArray(thumbs) && thumbs.length > 0 ? thumbs[thumbs.length - 1].url : null;
    const author = pr?.videoDetails?.author || null;
    const title = pr?.videoDetails?.title || '';
    const isShort = Boolean(pr?.videoDetails?.isShort || isShortPath());

    return {
      videoId,
      title,
      author,
      thumbUrl,
      isShort,
      playabilityStatus: pr?.playabilityStatus?.status || 'UNKNOWN',
      playabilityReason: pr?.playabilityStatus?.reason || '',
      hasCipheredOnly,
      muxed,
      videoOnly: compactVideoOnly,
      audioOnly: audioOnly.slice(0, 3),
      options: [...muxed, ...compactVideoOnly, ...audioOnly.slice(0, 2)],
      source,
      timestamp: Date.now()
    };
  }

  function savePlayerResponse(pr, source) {
    const parsed = parsePlayerResponse(pr, source);
    if (!parsed) return null;
    const existing = cacheByVideoId.get(parsed.videoId);
    // Não substitui entrada com formatos muxados diretos por entrada vazia/cifrada
    if (existing && existing.muxed.length > 0 && parsed.muxed.length === 0) {
      return existing;
    }
    if (existing && existing.options.length > 0 && parsed.options.length === 0) {
      return existing;
    }
    setBounded(cacheByVideoId, parsed.videoId, parsed);
    return parsed;
  }

  // Intercepta respostas /youtubei/v1/player
  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = function (...args) {
      const reqUrl = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
      const p = origFetch.apply(this, args);
      if (reqUrl.includes('/youtubei/v1/player') || reqUrl.includes('/youtubei/v1/reel/reel_item_watch')) {
        p.then((res) => {
          if (!res || !res.ok) return;
          return res.clone().json().then((data) => {
            if (data?.streamingData || data?.videoDetails) {
              savePlayerResponse(data, 'yt_fetch');
            } else if (data?.playerResponse) {
              savePlayerResponse(data.playerResponse, 'yt_reel_fetch');
            }
          });
        }).catch(() => {});
      }
      return p;
    };
  }

  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__irdUrl = typeof url === 'string' ? url : '';
    return origOpen.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function (...args) {
    if (this.__irdUrl && (this.__irdUrl.includes('/youtubei/v1/player') || this.__irdUrl.includes('/youtubei/v1/reel/reel_item_watch'))) {
      this.addEventListener('load', function () {
        try {
          if (this.status >= 200 && this.status < 300 && typeof this.responseText === 'string') {
            const data = JSON.parse(this.responseText);
            if (data?.streamingData || data?.videoDetails) {
              savePlayerResponse(data, 'yt_xhr');
            } else if (data?.playerResponse) {
              savePlayerResponse(data.playerResponse, 'yt_reel_xhr');
            }
          }
        } catch {}
      });
    }
    return origSend.apply(this, args);
  };

  function getLivePlayerResponse(targetVideoId) {
    const selectors = isShortPath()
      ? ['#shorts-player', 'ytd-reel-video-renderer[is-active] #player', '#movie_player']
      : ['#movie_player', '#shorts-player'];

    for (const sel of selectors) {
      try {
        const el = document.querySelector(sel);
        if (el && typeof el.getPlayerResponse === 'function') {
          const pr = el.getPlayerResponse();
          if (pr?.videoDetails?.videoId) {
            const parsed = savePlayerResponse(pr, 'yt_player_api');
            if (!targetVideoId || parsed?.videoId === targetVideoId) return parsed;
          }
        }
      } catch {}
    }

    try {
      const initPr = window.ytInitialPlayerResponse;
      if (initPr?.videoDetails?.videoId) {
        const parsed = savePlayerResponse(initPr, 'yt_initial');
        if (!targetVideoId || parsed?.videoId === targetVideoId) return parsed;
      }
    } catch {}

    return null;
  }

  async function fetchInnerTubePlayer(videoId) {
    if (!videoId) return null;
    try {
      const apiKey = window.ytcfg?.get?.('INNERTUBE_API_KEY');
      const context = window.ytcfg?.get?.('INNERTUBE_CONTEXT');
      if (!apiKey || !context) return null;

      const res = await origFetch(`https://www.youtube.com/youtubei/v1/player?key=${encodeURIComponent(apiKey)}&prettyPrint=false`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          videoId,
          context,
          contentCheckOk: true,
          racyCheckOk: true
        })
      });
      if (!res.ok) return null;
      const data = await res.json();
      return savePlayerResponse(data, 'yt_innertube_web');
    } catch {
      return null;
    }
  }

  async function getBestRecord(videoId) {
    if (videoId && cacheByVideoId.has(videoId)) {
      const cached = cacheByVideoId.get(videoId);
      if (cached.muxed.length > 0) return cached;
    }

    const live = getLivePlayerResponse(videoId);
    if (live && live.muxed.length > 0) return live;

    if (videoId) {
      const fetched = await fetchInnerTubePlayer(videoId);
      if (fetched && fetched.options.length > 0) return fetched;
    }

    return (videoId && cacheByVideoId.get(videoId)) || live || null;
  }

  function pickRequestedFormat(record, formatId) {
    if (!record) return null;
    if (formatId) {
      const found = record.options.find((o) => o.id === formatId);
      if (found) return found;
    }
    if (record.muxed.length > 0) return record.muxed[0];
    if (record.videoOnly.length > 0) return record.videoOnly[0];
    if (record.audioOnly.length > 0) return record.audioOnly[0];
    return null;
  }

  function sanitizeUsername(author) {
    if (!author || typeof author !== 'string') return 'youtube';
    return author.replace(/^@/, '').trim().slice(0, 40) || 'youtube';
  }

  function buildWatchUrl(videoId, isShort) {
    if (!videoId) return window.location.href;
    return isShort
      ? `https://www.youtube.com/shorts/${videoId}`
      : `https://www.youtube.com/watch?v=${videoId}`;
  }

  async function resolveYouTube({ shortcode: hintVideoId, formatId }) {
    const urlInfo = extractVideoIdFromUrl();
    const videoId = hintVideoId || (isShortPath() ? getActiveShortVideoId() : urlInfo.videoId);
    const isShort = isShortPath() || urlInfo.isShort;

    if (!videoId) {
      return {
        ok: false,
        error: 'Abra um vídeo ou Short do YouTube para baixar.'
      };
    }

    const record = await getBestRecord(videoId);
    const chosen = pickRequestedFormat(record, formatId);

    if (chosen && chosen.url) {
      const platform = (record?.isShort || isShort) ? 'youtube_shorts' : 'youtube';
      return {
        ok: true,
        media: {
          platform,
          url: chosen.url,
          width: chosen.width || 0,
          height: chosen.height || 0,
          ext: chosen.ext || 'mp4',
          shortcode: videoId,
          username: sanitizeUsername(record?.author),
          title: record?.title || '',
          caption: record?.title || '',
          thumbUrl: record?.thumbUrl || null,
          mayLackAudio: chosen.kind === 'video',
          isAudioOnly: chosen.kind === 'audio',
          qualityLabel: chosen.qualityLabel,
          source: record?.source || 'youtube',
          options: (record?.options || []).map((o) => ({
            id: o.id,
            label: o.label,
            kind: o.kind,
            ext: o.ext,
            height: o.height
          })),
          timestamp: Date.now()
        }
      };
    }

    const watchUrl = buildWatchUrl(videoId, isShort);
    const ytDlpCmd = `yt-dlp -f "bv*+ba/b" --merge-output-format mp4 "${watchUrl}"`;

    let reason = 'O YouTube protegeu as URLs diretas deste vídeo neste navegador (ex.: assinatura dinâmica ou restrição).';
    if (record?.playabilityReason) {
      reason = `YouTube: ${record.playabilityReason}`;
    } else if (record?.hasCipheredOnly) {
      reason = 'Este vídeo do YouTube usa URL protegida por assinatura (signatureCipher), que o navegador não permite baixar diretamente.';
    }

    return {
      ok: false,
      needsExternalTool: true,
      suggestedCommand: ytDlpCmd,
      error: `${reason} Use o popup para copiar o comando yt-dlp pronto.`
    };
  }

  function handlePeek({ shortcode: hintVideoId }) {
    const urlInfo = extractVideoIdFromUrl();
    const videoId = hintVideoId || (isShortPath() ? getActiveShortVideoId() : urlInfo.videoId);
    const isShort = isShortPath() || urlInfo.isShort;
    const record = (videoId && cacheByVideoId.get(videoId)) || getLivePlayerResponse(videoId);
    const best = pickRequestedFormat(record, null);

    return {
      ok: true,
      info: {
        platform: (record?.isShort || isShort) ? 'youtube_shorts' : 'youtube',
        shortcode: videoId || null,
        username: record?.author ? sanitizeUsername(record.author) : null,
        title: record?.title || '',
        width: best?.width || 0,
        height: best?.height || 0,
        hasDirectUrl: Boolean(best?.url),
        hasCipheredOnly: Boolean(record?.hasCipheredOnly && !best?.url),
        suggestedCommand: videoId
          ? `yt-dlp -f "bv*+ba/b" --merge-output-format mp4 "${buildWatchUrl(videoId, isShort)}"`
          : null,
        options: (record?.options || []).map((o) => ({
          id: o.id,
          label: o.label,
          kind: o.kind,
          ext: o.ext,
          height: o.height
        })),
        thumbUrl: record?.thumbUrl || null,
        caption: record?.title || ''
      }
    };
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const msg = event.data;
    if (!msg || msg.channel !== CHANNEL || msg.direction !== 'to-page') return;

    const { requestId, type, payload } = msg;
    const reply = (data) => {
      window.postMessage(
        { channel: CHANNEL, direction: 'from-page', requestId, type: `${type}_RESULT`, data },
        window.location.origin
      );
    };

    if (type === 'RESOLVE_REEL') {
      resolveYouTube(payload || {})
        .then(reply)
        .catch((err) => reply({ ok: false, error: err?.message || 'Erro ao extrair vídeo do YouTube.' }));
    } else if (type === 'PEEK_INFO') {
      try {
        reply(handlePeek(payload || {}));
      } catch (err) {
        reply({ ok: false, error: err?.message || 'Erro ao inspecionar vídeo do YouTube.' });
      }
    }
  });
})();
