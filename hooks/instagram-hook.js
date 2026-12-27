(() => {
  'use strict';

  if (window.__INSTA_REELS_DOWNLOADER_HOOKED__) return;
  window.__INSTA_REELS_DOWNLOADER_HOOKED__ = true;

  const CHANNEL = 'insta-reels-downloader';
  const IG_APP_ID = '936619743392459';
  const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const MAX_CACHE_ENTRIES = 400;

  // Mapas de mídia indexados por shortcode e por mediaId numérico (pk)
  const cacheByCode = new Map();
  const cacheById = new Map();
  let lastIndexedScriptsCount = 0;

  function setBounded(map, key, value) {
    if (!key || !value) return;
    if (map.has(key)) map.delete(key);
    map.set(key, value);
    if (map.size > MAX_CACHE_ENTRIES) {
      const oldest = map.keys().next().value;
      map.delete(oldest);
    }
  }

  function normalizeMediaId(rawId) {
    if (!rawId) return null;
    const str = String(rawId).trim();
    const numeric = str.split('_')[0];
    return /^\d{6,}$/.test(numeric) ? numeric : null;
  }

  function shortcodeToMediaId(shortcode) {
    if (!shortcode || typeof shortcode !== 'string') return null;
    const clean = shortcode.trim();
    if (!/^[A-Za-z0-9_-]{6,20}$/.test(clean)) return null;
    try {
      let id = 0n;
      for (const ch of clean) {
        const idx = ALPHABET.indexOf(ch);
        if (idx === -1) return null;
        id = id * 64n + BigInt(idx);
      }
      return id.toString();
    } catch {
      return null;
    }
  }

  function mediaIdToShortcode(mediaId) {
    const clean = normalizeMediaId(mediaId);
    if (!clean) return null;
    try {
      let id = BigInt(clean);
      if (id <= 0n) return null;
      let out = '';
      while (id > 0n) {
        const rem = Number(id % 64n);
        out = ALPHABET[rem] + out;
        id = id / 64n;
      }
      return out;
    } catch {
      return null;
    }
  }

  function cleanUrl(url) {
    if (!url || typeof url !== 'string') return null;
    let out = url.trim();
    if (out.includes('\\u0026') || out.includes('\\/') || out.includes('&amp;')) {
      out = out
        .replace(/\\u0026/g, '&')
        .replace(/\\\//g, '/')
        .replace(/&amp;/g, '&');
    }
    if (!/^https?:\/\//i.test(out)) return null;
    return out;
  }

  function isLikelyAudioOnlyUrl(url) {
    if (!url) return false;
    return /mime=audio|audio_only|\/a\/|heaac|mp4a\./i.test(url) && !/video/i.test(url);
  }

  function pickBestVideoVersion(versions) {
    if (!Array.isArray(versions) || versions.length === 0) return null;
    const candidates = [];
    for (const v of versions) {
      if (!v || typeof v !== 'object') continue;
      const url = cleanUrl(v.url);
      if (!url || isLikelyAudioOnlyUrl(url)) continue;
      const width = Number(v.width) || 0;
      const height = Number(v.height) || 0;
      const area = width * height;
      const isRange = /[?&](bytestart|byteend)=/i.test(url);
      candidates.push({ url, width, height, area, type: Number(v.type) || 0, isRange });
    }
    if (candidates.length === 0) return null;
    candidates.sort((a, b) => {
      if (a.isRange !== b.isRange) return a.isRange ? 1 : -1;
      if (b.area !== a.area) return b.area - a.area;
      // Prefere type 101 (MP4 progressivo padrão do IG) em caso de empate
      if (a.type === 101 && b.type !== 101) return -1;
      if (b.type === 101 && a.type !== 101) return 1;
      return 0;
    });
    return candidates[0];
  }

  function parseDashManifestBestVideo(manifestXml) {
    if (!manifestXml || typeof manifestXml !== 'string' || !manifestXml.includes('<BaseURL>')) {
      return null;
    }
    try {
      const parser = new DOMParser();
      const doc = parser.parseFromString(manifestXml, 'application/xml');
      const reps = Array.from(doc.querySelectorAll('Representation'));
      const candidates = [];
      for (const rep of reps) {
        const mime = (rep.getAttribute('mimeType') || rep.parentElement?.getAttribute('mimeType') || '').toLowerCase();
        const codecs = (rep.getAttribute('codecs') || '').toLowerCase();
        if (!mime.includes('video') && !codecs.startsWith('avc') && !codecs.startsWith('vp') && !codecs.startsWith('av01')) {
          continue;
        }
        const baseEl = rep.querySelector('BaseURL');
        const url = cleanUrl(baseEl?.textContent);
        if (!url) continue;
        const width = Number(rep.getAttribute('width')) || 0;
        const height = Number(rep.getAttribute('height')) || 0;
        const bandwidth = Number(rep.getAttribute('bandwidth')) || 0;
        // Prefere H.264/avc1 por compatibilidade máxima com players
        const isAvc = codecs.startsWith('avc1') || codecs.includes('avc');
        candidates.push({ url, width, height, area: width * height, bandwidth, isAvc });
      }
      if (candidates.length === 0) return null;
      candidates.sort((a, b) => {
        if (a.isAvc !== b.isAvc) return a.isAvc ? -1 : 1;
        if (b.area !== a.area) return b.area - a.area;
        return b.bandwidth - a.bandwidth;
      });
      return candidates[0];
    } catch {
      return null;
    }
  }

  function extractThumbUrl(obj) {
    try {
      const cands = obj?.image_versions2?.candidates;
      if (Array.isArray(cands) && cands[0]?.url) return cleanUrl(cands[0].url);
      if (obj?.display_url) return cleanUrl(obj.display_url);
      if (obj?.thumbnail_src) return cleanUrl(obj.thumbnail_src);
      if (obj?.thumbnail_url) return cleanUrl(obj.thumbnail_url);
    } catch {}
    return null;
  }

  function extractCaption(obj) {
    try {
      if (typeof obj?.caption === 'string') return obj.caption;
      if (typeof obj?.caption?.text === 'string') return obj.caption.text;
      const edgeText = obj?.edge_media_to_caption?.edges?.[0]?.node?.text;
      if (typeof edgeText === 'string') return edgeText;
    } catch {}
    return '';
  }

  function extractUsername(obj) {
    try {
      const u =
        obj?.user?.username ||
        obj?.owner?.username ||
        obj?.clips_metadata?.original_sound_info?.ig_artist?.username ||
        obj?.author?.username;
      return typeof u === 'string' && u.trim() ? u.trim() : null;
    } catch {
      return null;
    }
  }

  function extractMediaRecord(obj) {
    if (!obj || typeof obj !== 'object') return null;

    let best = pickBestVideoVersion(obj.video_versions);
    let mayLackAudio = false;
    let source = 'video_versions';

    if (!best && typeof obj.video_url === 'string') {
      const url = cleanUrl(obj.video_url);
      if (url && !isLikelyAudioOnlyUrl(url)) {
        const w = Number(obj?.dimensions?.width || obj?.original_width) || 0;
        const h = Number(obj?.dimensions?.height || obj?.original_height) || 0;
        best = { url, width: w, height: h, area: w * h };
        source = 'video_url';
      }
    }

    if (!best && typeof obj.video_dash_manifest === 'string') {
      const dash = parseDashManifestBestVideo(obj.video_dash_manifest);
      if (dash) {
        best = dash;
        mayLackAudio = true;
        source = 'dash_manifest';
      }
    }

    if (!best) return null;

    const rawCode = obj.code || obj.shortcode || null;
    const rawId = normalizeMediaId(obj.pk || obj.id);
    const code = (typeof rawCode === 'string' && /^[A-Za-z0-9_-]{6,20}$/.test(rawCode))
      ? rawCode
      : mediaIdToShortcode(rawId);
    const mediaId = rawId || shortcodeToMediaId(code);

    return {
      url: best.url,
      width: best.width || 0,
      height: best.height || 0,
      shortcode: code || null,
      mediaId: mediaId || null,
      username: extractUsername(obj),
      caption: extractCaption(obj).slice(0, 140),
      thumbUrl: extractThumbUrl(obj),
      mayLackAudio,
      source,
      timestamp: Date.now()
    };
  }

  function saveRecord(rec) {
    if (!rec || !rec.url) return;

    const existing =
      (rec.shortcode && cacheByCode.get(rec.shortcode)) ||
      (rec.mediaId && cacheById.get(rec.mediaId)) ||
      null;

    // Não sobrescreve um MP4 completo (com áudio) por um DASH possivelmente sem áudio
    if (existing) {
      if (!existing.mayLackAudio && rec.mayLackAudio) {
        return;
      }
      const existingArea = (existing.width || 0) * (existing.height || 0);
      const newArea = (rec.width || 0) * (rec.height || 0);
      if (existing.mayLackAudio === rec.mayLackAudio && existingArea > newArea && existing.url) {
        // Apenas completa metadados faltantes
        if (!existing.username && rec.username) existing.username = rec.username;
        if (!existing.caption && rec.caption) existing.caption = rec.caption;
        if (!existing.thumbUrl && rec.thumbUrl) existing.thumbUrl = rec.thumbUrl;
        return;
      }
    }

    if (rec.shortcode) setBounded(cacheByCode, rec.shortcode, rec);
    if (rec.mediaId) setBounded(cacheById, rec.mediaId, rec);
  }

  function indexObjectTree(root, maxNodes = 8000, maxDepth = 26) {
    if (!root || typeof root !== 'object') return 0;
    const seen = new WeakSet();
    const stack = [{ node: root, depth: 0 }];
    let visited = 0;
    let found = 0;

    while (stack.length > 0 && visited < maxNodes) {
      const { node, depth } = stack.pop();
      if (!node || typeof node !== 'object' || depth > maxDepth) continue;
      if (seen.has(node)) continue;
      seen.add(node);
      visited++;

      if (!Array.isArray(node)) {
        if (node.video_versions || node.video_url || node.video_dash_manifest) {
          const rec = extractMediaRecord(node);
          if (rec) {
            saveRecord(rec);
            found++;
          }
        }
        const keys = Object.keys(node);
        for (let i = 0; i < keys.length; i++) {
          const k = keys[i];
          if (k === 'extensions' || k === 'layout' || k === 'bloks') continue;
          const v = node[k];
          if (v && typeof v === 'object') {
            stack.push({ node: v, depth: depth + 1 });
          }
        }
      } else {
        for (let i = 0; i < node.length; i++) {
          const v = node[i];
          if (v && typeof v === 'object') {
            stack.push({ node: v, depth: depth + 1 });
          }
        }
      }
    }
    return found;
  }

  function tryIndexJsonText(text) {
    if (!text || typeof text !== 'string') return 0;
    if (
      !text.includes('video_versions') &&
      !text.includes('video_url') &&
      !text.includes('video_dash_manifest')
    ) {
      return 0;
    }

    let cleaned = text.trim();
    if (cleaned.startsWith('for (;;);')) {
      cleaned = cleaned.slice(9).trim();
    }

    try {
      const parsed = JSON.parse(cleaned);
      return indexObjectTree(parsed);
    } catch {
      // Alguns payloads vêm concatenados por linha (NDJSON)
      let total = 0;
      const lines = cleaned.split(/\r?\n/);
      if (lines.length > 1) {
        for (const line of lines) {
          const l = line.trim();
          if (!l || (!l.startsWith('{') && !l.startsWith('['))) continue;
          if (!l.includes('video_versions') && !l.includes('video_url')) continue;
          try {
            total += indexObjectTree(JSON.parse(l), 4000, 22);
          } catch {}
        }
      }
      return total;
    }
  }

  function indexEmbeddedScripts(force = false) {
    try {
      const scripts = document.querySelectorAll('script[type="application/json"]');
      if (!force && scripts.length === lastIndexedScriptsCount) return;
      lastIndexedScriptsCount = scripts.length;
      for (const s of scripts) {
        if (s.dataset.irdScanned === '1' && !force) continue;
        const txt = s.textContent || '';
        if (txt.includes('video_versions') || txt.includes('video_url') || txt.includes('video_dash_manifest')) {
          tryIndexJsonText(txt);
        }
        s.dataset.irdScanned = '1';
      }
    } catch {}
  }

  function shouldInspectUrl(url) {
    if (!url || typeof url !== 'string') return false;
    return (
      url.includes('/graphql') ||
      url.includes('/api/v1/') ||
      url.includes('/api/graphql') ||
      url.includes('__a=1') ||
      url.includes('/reel/') ||
      url.includes('/reels/') ||
      url.includes('/p/') ||
      url.includes('async')
    );
  }

  // Intercepta window.fetch
  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = function (...args) {
      const reqUrl = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
      const promise = origFetch.apply(this, args);
      if (shouldInspectUrl(reqUrl)) {
        promise
          .then((res) => {
            if (!res || !res.ok) return;
            const ct = (res.headers.get('content-type') || '').toLowerCase();
            if (!ct.includes('json') && !ct.includes('javascript') && !ct.includes('text/plain')) {
              return;
            }
            return res.clone().text().then((txt) => {
              tryIndexJsonText(txt);
            });
          })
          .catch(() => {});
      }
      return promise;
    };
  }

  // Intercepta XMLHttpRequest
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__irdUrl = typeof url === 'string' ? url : '';
    return origOpen.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function (...args) {
    if (shouldInspectUrl(this.__irdUrl)) {
      this.addEventListener('load', function () {
        try {
          if (this.status >= 200 && this.status < 300) {
            if (typeof this.responseText === 'string' && this.responseText.length > 0) {
              tryIndexJsonText(this.responseText);
            } else if (this.response && typeof this.response === 'object') {
              indexObjectTree(this.response);
            }
          }
        } catch {}
      });
    }
    return origSend.apply(this, args);
  };

  function getCookie(name) {
    const match = document.cookie.match(new RegExp('(?:^|;\\s*)' + name + '=([^;]*)'));
    return match ? decodeURIComponent(match[1]) : '';
  }

  // Inspeção segura do React Fiber no elemento <video> marcado
  function inspectReactFiber(videoEl) {
    const info = {
      record: null,
      shortcode: null,
      mediaId: null,
      username: null
    };
    if (!videoEl) return info;

    const candidateEls = [];
    let curr = videoEl;
    for (let i = 0; i < 16 && curr; i++) {
      candidateEls.push(curr);
      curr = curr.parentElement;
    }

    const searchObjectForHints = (obj, maxNodes = 450, maxDepth = 9) => {
      if (!obj || typeof obj !== 'object') return;
      const seen = new WeakSet();
      const stack = [{ node: obj, depth: 0 }];
      let visited = 0;

      while (stack.length > 0 && visited < maxNodes) {
        const { node, depth } = stack.pop();
        if (!node || typeof node !== 'object' || depth > maxDepth) continue;
        // Evita atravessar nós do DOM ou Window
        if (node instanceof Node || node === window || node === document) continue;
        if (seen.has(node)) continue;
        seen.add(node);
        visited++;

        if (!Array.isArray(node)) {
          if (node.video_versions || node.video_url || node.video_dash_manifest) {
            const rec = extractMediaRecord(node);
            if (rec) {
              saveRecord(rec);
              if (!info.record || (info.record.mayLackAudio && !rec.mayLackAudio)) {
                info.record = rec;
              }
              if (rec.shortcode && !info.shortcode) info.shortcode = rec.shortcode;
              if (rec.mediaId && !info.mediaId) info.mediaId = rec.mediaId;
              if (rec.username && !info.username) info.username = rec.username;
              if (!info.record.mayLackAudio) return;
            }
          }
          if (!info.shortcode && typeof node.code === 'string' && /^[A-Za-z0-9_-]{8,16}$/.test(node.code)) {
            if (node.media_type === 2 || node.is_video || node.product_type === 'clips' || node.pk || node.user) {
              info.shortcode = node.code;
            }
          }
          if (!info.shortcode && typeof node.shortcode === 'string' && /^[A-Za-z0-9_-]{8,16}$/.test(node.shortcode)) {
            info.shortcode = node.shortcode;
          }
          if (!info.mediaId && (node.pk || node.media_id)) {
            const norm = normalizeMediaId(node.pk || node.media_id);
            if (norm) info.mediaId = norm;
          }
          if (!info.username && node.user && typeof node.user.username === 'string') {
            info.username = node.user.username;
          }

          const keys = Object.keys(node);
          for (let i = 0; i < keys.length; i++) {
            const k = keys[i];
            if (
              k === 'children' ||
              k === '_owner' ||
              k === 'alternate' ||
              k === 'return' ||
              k === 'sibling' ||
              k === 'stateNode' ||
              k === 'style'
            ) {
              continue;
            }
            const v = node[k];
            if (v && typeof v === 'object') {
              stack.push({ node: v, depth: depth + 1 });
            }
          }
        } else {
          for (let i = 0; i < Math.min(node.length, 20); i++) {
            const v = node[i];
            if (v && typeof v === 'object') {
              stack.push({ node: v, depth: depth + 1 });
            }
          }
        }
      }
    };

    const visitedFibers = new WeakSet();
    for (const el of candidateEls) {
      let ownKeys;
      try {
        ownKeys = Object.keys(el);
      } catch {
        continue;
      }
      for (const k of ownKeys) {
        if (k.startsWith('__reactProps$')) {
          searchObjectForHints(el[k], 300, 7);
          if (info.record && !info.record.mayLackAudio) return info;
        }
        if (k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$')) {
          let fiber = el[k];
          let steps = 0;
          while (fiber && steps < 45) {
            if (visitedFibers.has(fiber)) break;
            visitedFibers.add(fiber);
            if (fiber.memoizedProps) {
              searchObjectForHints(fiber.memoizedProps, 260, 7);
            }
            if (info.record && !info.record.mayLackAudio) return info;
            fiber = fiber.return;
            steps++;
          }
        }
      }
    }

    return info;
  }

  function getCachedRecord(shortcode, mediaId) {
    if (shortcode && cacheByCode.has(shortcode)) {
      return cacheByCode.get(shortcode);
    }
    const id = mediaId || shortcodeToMediaId(shortcode);
    if (id && cacheById.has(id)) {
      return cacheById.get(id);
    }
    if (!shortcode && id) {
      const derivedCode = mediaIdToShortcode(id);
      if (derivedCode && cacheByCode.has(derivedCode)) {
        return cacheByCode.get(derivedCode);
      }
    }
    return null;
  }

  function getIgHeaders() {
    const headers = {
      'X-IG-App-ID': IG_APP_ID,
      'X-Requested-With': 'XMLHttpRequest',
      'Accept': '*/*'
    };
    const csrf = getCookie('csrftoken');
    if (csrf) headers['X-CSRFToken'] = csrf;
    return headers;
  }

  async function fetchFromMediaInfoApi(mediaId) {
    const id = normalizeMediaId(mediaId);
    if (!id) return null;
    try {
      const res = await origFetch(`https://www.instagram.com/api/v1/media/${id}/info/`, {
        method: 'GET',
        credentials: 'include',
        headers: getIgHeaders()
      });
      if (!res.ok) return null;
      const text = await res.text();
      tryIndexJsonText(text);
      const data = JSON.parse(text);
      const item = data?.items?.[0];
      if (item) {
        const rec = extractMediaRecord(item);
        if (rec) {
          saveRecord(rec);
          return rec;
        }
      }
    } catch {}
    return null;
  }

  async function fetchFromShortcodeJson(shortcode) {
    if (!shortcode) return null;
    try {
      const res = await origFetch(`https://www.instagram.com/reel/${encodeURIComponent(shortcode)}/?__a=1&__d=dis`, {
        method: 'GET',
        credentials: 'include',
        headers: getIgHeaders()
      });
      if (!res.ok) return null;
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!ct.includes('json')) return null;
      const text = await res.text();
      tryIndexJsonText(text);
      return getCachedRecord(shortcode, null);
    } catch {}
    return null;
  }

  function extractVideoFromHtmlFallback(html, shortcode) {
    if (!html || typeof html !== 'string') return null;

    // 1. Tenta scripts application/json dentro do HTML retornado
    const scriptRegex = /<script[^>]*type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi;
    let m;
    while ((m = scriptRegex.exec(html)) !== null) {
      const body = m[1];
      if (body && (body.includes('video_versions') || body.includes('video_url'))) {
        tryIndexJsonText(body);
      }
    }
    const cached = getCachedRecord(shortcode, null);
    if (cached && !cached.mayLackAudio) return cached;

    // 2. Fallback regex direto para video_versions / video_url
    const patterns = [
      /"video_versions"\s*:\s*\[\s*\{[^}]*"url"\s*:\s*"((?:\\.|[^"\\])+)"/,
      /"video_url"\s*:\s*"((?:\\.|[^"\\])+)"/
    ];
    for (const pat of patterns) {
      const match = html.match(pat);
      if (match && match[1]) {
        try {
          const decoded = cleanUrl(JSON.parse(`"${match[1]}"`));
          if (decoded && !isLikelyAudioOnlyUrl(decoded)) {
            return {
              url: decoded,
              width: 0,
              height: 0,
              shortcode: shortcode || null,
              mediaId: shortcodeToMediaId(shortcode),
              username: null,
              caption: '',
              thumbUrl: null,
              mayLackAudio: false,
              source: 'html_regex',
              timestamp: Date.now()
            };
          }
        } catch {}
      }
    }

    return cached || null;
  }

  async function fetchFromReelHtml(shortcode) {
    if (!shortcode) return null;
    try {
      const res = await origFetch(`https://www.instagram.com/reel/${encodeURIComponent(shortcode)}/`, {
        method: 'GET',
        credentials: 'include'
      });
      if (!res.ok) return null;
      const html = await res.text();
      return extractVideoFromHtmlFallback(html, shortcode);
    } catch {}
    return null;
  }

  function findBestPerformanceMp4() {
    try {
      const entries = performance.getEntriesByType('resource') || [];
      const candidates = [];
      for (let i = entries.length - 1; i >= 0 && candidates.length < 25; i--) {
        const name = entries[i].name || '';
        if (!name.includes('cdninstagram.com') && !name.includes('fbcdn.net')) continue;
        if (!name.includes('.mp4')) continue;
        if (isLikelyAudioOnlyUrl(name)) continue;
        candidates.push(name);
      }
      // Prefere URL sem bytestart/byteend
      const full = candidates.find((u) => !/[?&](bytestart|byteend)=/i.test(u));
      if (full) {
        return { url: full, mayLackAudio: false, source: 'performance_full' };
      }
      return null;
    } catch {
      return null;
    }
  }

  async function resolveReel({ targetId, shortcode: hintCode, mediaId: hintMediaId, username: hintUser }) {
    indexEmbeddedScripts(false);

    const videoEl = targetId ? document.querySelector(`video[data-ird-target="${targetId}"]`) : null;
    const fiberInfo = inspectReactFiber(videoEl);

    let shortcode = fiberInfo.shortcode || hintCode || null;
    let mediaId = normalizeMediaId(fiberInfo.mediaId || hintMediaId) || shortcodeToMediaId(shortcode);
    if (!shortcode && mediaId) shortcode = mediaIdToShortcode(mediaId);
    const username = fiberInfo.username || hintUser || null;

    // 1. Se o React Fiber já trouxe o MP4 completo (com áudio), ótimo!
    if (fiberInfo.record && !fiberInfo.record.mayLackAudio) {
      return {
        ok: true,
        media: {
          ...fiberInfo.record,
          shortcode: fiberInfo.record.shortcode || shortcode,
          mediaId: fiberInfo.record.mediaId || mediaId,
          username: fiberInfo.record.username || username
        }
      };
    }

    // 2. Cache interceptado de fetch / XHR / scripts JSON
    let cached = getCachedRecord(shortcode, mediaId);
    if (cached && !cached.mayLackAudio) {
      return {
        ok: true,
        media: {
          ...cached,
          shortcode: cached.shortcode || shortcode,
          mediaId: cached.mediaId || mediaId,
          username: cached.username || username
        }
      };
    }

    // Revarre scripts inline (em navegações SPA/SSR recentes)
    indexEmbeddedScripts(true);
    cached = getCachedRecord(shortcode, mediaId);
    if (cached && !cached.mayLackAudio) {
      return {
        ok: true,
        media: {
          ...cached,
          shortcode: cached.shortcode || shortcode,
          mediaId: cached.mediaId || mediaId,
          username: cached.username || username
        }
      };
    }

    // 3. API interna autenticada do Instagram (/api/v1/media/{id}/info/)
    if (mediaId) {
      const apiRec = await fetchFromMediaInfoApi(mediaId);
      if (apiRec && !apiRec.mayLackAudio) {
        return {
          ok: true,
          media: {
            ...apiRec,
            shortcode: apiRec.shortcode || shortcode,
            mediaId: apiRec.mediaId || mediaId,
            username: apiRec.username || username
          }
        };
      }
      if (!cached && apiRec) cached = apiRec;
    }

    // 4. Endpoint /reel/{code}/?__a=1&__d=dis
    if (shortcode) {
      const scRec = await fetchFromShortcodeJson(shortcode);
      if (scRec && !scRec.mayLackAudio) {
        return {
          ok: true,
          media: {
            ...scRec,
            shortcode: scRec.shortcode || shortcode,
            mediaId: scRec.mediaId || mediaId,
            username: scRec.username || username
          }
        };
      }
      if (!cached && scRec) cached = scRec;
    }

    // 5. Fallback: HTML da página do Reel
    if (shortcode) {
      const htmlRec = await fetchFromReelHtml(shortcode);
      if (htmlRec && !htmlRec.mayLackAudio) {
        return {
          ok: true,
          media: {
            ...htmlRec,
            shortcode: htmlRec.shortcode || shortcode,
            mediaId: htmlRec.mediaId || mediaId,
            username: htmlRec.username || username
          }
        };
      }
      if (!cached && htmlRec) cached = htmlRec;
    }

    // 6. Se o próprio <video> tiver src HTTP direto (não blob)
    const directSrc = videoEl?.currentSrc || videoEl?.src || '';
    if (/^https?:\/\//i.test(directSrc)) {
      return {
        ok: true,
        media: {
          url: directSrc,
          width: videoEl?.videoWidth || 0,
          height: videoEl?.videoHeight || 0,
          shortcode,
          mediaId,
          username,
          caption: '',
          thumbUrl: videoEl?.poster || null,
          mayLackAudio: false,
          source: 'video_src',
          timestamp: Date.now()
        }
      };
    }

    // 7. Fallback DASH (pode vir apenas faixa de vídeo sem áudio)
    const dashCandidate = (fiberInfo.record?.mayLackAudio ? fiberInfo.record : null) || cached;
    if (dashCandidate && dashCandidate.url) {
      return {
        ok: true,
        media: {
          ...dashCandidate,
          shortcode: dashCandidate.shortcode || shortcode,
          mediaId: dashCandidate.mediaId || mediaId,
          username: dashCandidate.username || username
        }
      };
    }

    // 8. Último recurso: MP4 completo recente na aba
    const perfMp4 = findBestPerformanceMp4();
    if (perfMp4) {
      return {
        ok: true,
        media: {
          url: perfMp4.url,
          width: videoEl?.videoWidth || 0,
          height: videoEl?.videoHeight || 0,
          shortcode,
          mediaId,
          username,
          caption: '',
          thumbUrl: videoEl?.poster || null,
          mayLackAudio: perfMp4.mayLackAudio,
          source: perfMp4.source,
          timestamp: Date.now()
        }
      };
    }

    return {
      ok: false,
      error: 'Não foi possível localizar o arquivo de vídeo deste Reels. Tente dar play por 1 segundo ou abrir o Reels diretamente em instagram.com/reel/...'
    };
  }

  function handlePeekInfo({ targetId, shortcode: hintCode, mediaId: hintMediaId, username: hintUser }) {
    const videoEl = targetId ? document.querySelector(`video[data-ird-target="${targetId}"]`) : null;
    const fiberInfo = inspectReactFiber(videoEl);
    const shortcode = fiberInfo.shortcode || hintCode || null;
    const mediaId = normalizeMediaId(fiberInfo.mediaId || hintMediaId) || shortcodeToMediaId(shortcode);
    const cached = fiberInfo.record || getCachedRecord(shortcode, mediaId);
    return {
      ok: true,
      info: {
        shortcode: cached?.shortcode || shortcode || null,
        mediaId: cached?.mediaId || mediaId || null,
        username: cached?.username || fiberInfo.username || hintUser || null,
        width: cached?.width || videoEl?.videoWidth || 0,
        height: cached?.height || videoEl?.videoHeight || 0,
        hasDirectUrl: Boolean(cached?.url && !cached.mayLackAudio),
        thumbUrl: cached?.thumbUrl || videoEl?.poster || null,
        caption: cached?.caption || ''
      }
    };
  }

  // Escuta mensagens vindas do content.js (mundo isolado)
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
      resolveReel(payload || {})
        .then(reply)
        .catch((err) => reply({ ok: false, error: err?.message || 'Erro inesperado ao extrair vídeo.' }));
    } else if (type === 'PEEK_INFO') {
      try {
        reply(handlePeekInfo(payload || {}));
      } catch (err) {
        reply({ ok: false, error: err?.message || 'Erro ao inspecionar vídeo.' });
      }
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => indexEmbeddedScripts(false), { once: true });
  } else {
    indexEmbeddedScripts(false);
  }
})();
