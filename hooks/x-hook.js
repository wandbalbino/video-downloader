(() => {
  'use strict';

  if (window.__IRD_X_HOOKED__) return;
  window.__IRD_X_HOOKED__ = true;

  const CHANNEL = 'insta-reels-downloader';
  const MAX_CACHE = 350;

  const cacheByTweetId = new Map();
  const cacheByMediaUrl = new Map();

  function setBounded(map, key, val) {
    if (!key || !val) return;
    if (map.has(key)) map.delete(key);
    map.set(key, val);
    if (map.size > MAX_CACHE) {
      map.delete(map.keys().next().value);
    }
  }

  function parseResolutionFromUrl(url) {
    if (!url || typeof url !== 'string') return { width: 0, height: 0 };
    const m = url.match(/\/(\d{2,4})x(\d{2,4})\//);
    if (m) return { width: Number(m[1]) || 0, height: Number(m[2]) || 0 };
    return { width: 0, height: 0 };
  }

  function pickBestMp4Variant(variants, origInfo) {
    if (!Array.isArray(variants) || variants.length === 0) return null;
    const mp4s = [];
    for (const v of variants) {
      if (!v || typeof v !== 'object') continue;
      const url = typeof v.url === 'string' ? v.url : null;
      const ct = (v.content_type || '').toLowerCase();
      if (!url || (!ct.includes('mp4') && !url.includes('.mp4'))) continue;
      const res = parseResolutionFromUrl(url);
      const area = res.width * res.height;
      const bitrate = Number(v.bitrate) || 0;
      mp4s.push({
        url,
        bitrate,
        width: res.width || Number(origInfo?.width) || 0,
        height: res.height || Number(origInfo?.height) || 0,
        area
      });
    }
    if (mp4s.length === 0) return null;
    mp4s.sort((a, b) => {
      if (b.bitrate !== a.bitrate) return b.bitrate - a.bitrate;
      return b.area - a.area;
    });
    return mp4s[0];
  }

  function extractMediaFromTweetObject(tweetObj) {
    if (!tweetObj || typeof tweetObj !== 'object') return [];
    const legacy = tweetObj.legacy || tweetObj;
    const tweetId = String(tweetObj.rest_id || legacy.id_str || tweetObj.id_str || '').trim();
    const userLegacy =
      tweetObj?.core?.user_results?.result?.legacy ||
      tweetObj?.author?.legacy ||
      tweetObj?.user?.legacy ||
      tweetObj?.user ||
      null;
    const username =
      userLegacy?.screen_name ||
      tweetObj?.core?.user_results?.result?.core?.screen_name ||
      null;
    const caption = typeof legacy?.full_text === 'string'
      ? legacy.full_text
      : (typeof tweetObj?.text === 'string' ? tweetObj.text : '');

    const mediaList =
      legacy?.extended_entities?.media ||
      legacy?.entities?.media ||
      tweetObj?.mediaDetails ||
      [];

    if (!Array.isArray(mediaList) || mediaList.length === 0) return [];

    const results = [];
    for (const m of mediaList) {
      if (!m || typeof m !== 'object') continue;
      const variants = m?.video_info?.variants;
      if (!Array.isArray(variants) || variants.length === 0) continue;
      const best = pickBestMp4Variant(variants, m.original_info);
      if (!best) continue;
      const thumbUrl = m.media_url_https || m.media_url || null;
      const rec = {
        platform: 'x',
        url: best.url,
        width: best.width,
        height: best.height,
        bitrate: best.bitrate,
        shortcode: tweetId || null,
        mediaId: m.id_str || tweetId || null,
        username: username || null,
        caption: caption.slice(0, 140),
        thumbUrl,
        ext: 'mp4',
        mayLackAudio: false,
        source: 'x_variants',
        timestamp: Date.now()
      };
      results.push(rec);
    }
    return results;
  }

  function saveRecords(tweetId, records) {
    if (!Array.isArray(records) || records.length === 0) return;
    if (tweetId) {
      const existing = cacheByTweetId.get(tweetId) || [];
      const merged = [...existing];
      for (const rec of records) {
        const idx = merged.findIndex((r) => (r.mediaId && rec.mediaId && r.mediaId === rec.mediaId) || r.url === rec.url);
        if (idx === -1) merged.push(rec);
        else if ((rec.bitrate || 0) >= (merged[idx].bitrate || 0)) merged[idx] = rec;
      }
      setBounded(cacheByTweetId, tweetId, merged);
    }
    for (const rec of records) {
      if (rec.thumbUrl) {
        const baseThumb = rec.thumbUrl.split('?')[0];
        setBounded(cacheByMediaUrl, baseThumb, rec);
      }
    }
  }

  function indexJsonTree(root, maxNodes = 8000, maxDepth = 28) {
    if (!root || typeof root !== 'object') return;
    const seen = new WeakSet();
    const stack = [{ node: root, depth: 0 }];
    let visited = 0;

    while (stack.length > 0 && visited < maxNodes) {
      const { node, depth } = stack.pop();
      if (!node || typeof node !== 'object' || depth > maxDepth) continue;
      if (seen.has(node)) continue;
      seen.add(node);
      visited++;

      if (!Array.isArray(node)) {
        const hasTweetMedia =
          node?.legacy?.extended_entities?.media ||
          node?.extended_entities?.media ||
          node?.mediaDetails;
        if (hasTweetMedia) {
          const recs = extractMediaFromTweetObject(node);
          if (recs.length > 0) {
            const tid = String(node.rest_id || node?.legacy?.id_str || node.id_str || '').trim();
            saveRecords(tid || recs[0].shortcode, recs);
          }
        } else if (node?.video_info?.variants && Array.isArray(node.video_info.variants)) {
          const best = pickBestMp4Variant(node.video_info.variants, node.original_info);
          if (best) {
            const rec = {
              platform: 'x',
              url: best.url,
              width: best.width,
              height: best.height,
              bitrate: best.bitrate,
              shortcode: node.source_status_id_str || null,
              mediaId: node.id_str || null,
              username: null,
              caption: '',
              thumbUrl: node.media_url_https || null,
              ext: 'mp4',
              mayLackAudio: false,
              source: 'x_media_node',
              timestamp: Date.now()
            };
            saveRecords(rec.shortcode, [rec]);
          }
        }

        const keys = Object.keys(node);
        for (let i = 0; i < keys.length; i++) {
          const v = node[keys[i]];
          if (v && typeof v === 'object') stack.push({ node: v, depth: depth + 1 });
        }
      } else {
        for (let i = 0; i < node.length; i++) {
          const v = node[i];
          if (v && typeof v === 'object') stack.push({ node: v, depth: depth + 1 });
        }
      }
    }
  }

  function tryIndexText(text) {
    if (!text || typeof text !== 'string') return;
    if (!text.includes('video_info') && !text.includes('video.twimg.com')) return;
    try {
      const parsed = JSON.parse(text);
      indexJsonTree(parsed);
    } catch {}
  }

  function shouldInspect(url) {
    if (!url || typeof url !== 'string') return false;
    return (
      url.includes('/i/api/') ||
      url.includes('/graphql/') ||
      url.includes('syndication.twimg.com') ||
      url.includes('TweetDetail') ||
      url.includes('Timeline') ||
      url.includes('UserTweets') ||
      url.includes('Bookmarks')
    );
  }

  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = function (...args) {
      const reqUrl = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
      const p = origFetch.apply(this, args);
      if (shouldInspect(reqUrl)) {
        p.then((res) => {
          if (!res || !res.ok) return;
          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (!ct.includes('json') && !ct.includes('text/plain')) return;
          return res.clone().text().then(tryIndexText);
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
    if (shouldInspect(this.__irdUrl)) {
      this.addEventListener('load', function () {
        try {
          if (this.status >= 200 && this.status < 300 && typeof this.responseText === 'string') {
            tryIndexText(this.responseText);
          }
        } catch {}
      });
    }
    return origSend.apply(this, args);
  };

  function extractTweetIdFromUrl(str) {
    if (!str) return null;
    const m = str.match(/\/status\/(\d{8,25})/);
    return m ? m[1] : null;
  }

  function inspectFiber(videoEl) {
    const info = { record: null, tweetId: null, username: null, thumbUrl: null };
    if (!videoEl) return info;

    if (videoEl.poster) {
      info.thumbUrl = videoEl.poster.split('?')[0];
    }

    let curr = videoEl;
    const visitedFibers = new WeakSet();
    for (let i = 0; i < 16 && curr; i++) {
      let keys;
      try {
        keys = Object.keys(curr);
      } catch {
        curr = curr.parentElement;
        continue;
      }

      for (const k of keys) {
        if (!k.startsWith('__reactFiber$') && !k.startsWith('__reactProps$')) continue;
        let fiber = curr[k];
        let steps = 0;
        while (fiber && steps < 40) {
          if (typeof fiber !== 'object' || visitedFibers.has(fiber)) break;
          visitedFibers.add(fiber);

          const props = k.startsWith('__reactProps$') ? fiber : fiber.memoizedProps;
          if (props && typeof props === 'object') {
            const stack = [{ obj: props, depth: 0 }];
            const seen = new WeakSet();
            let visited = 0;
            while (stack.length > 0 && visited < 280) {
              const { obj, depth } = stack.pop();
              if (!obj || typeof obj !== 'object' || depth > 7) continue;
              if (obj instanceof Node || obj === window || obj === document) continue;
              if (seen.has(obj)) continue;
              seen.add(obj);
              visited++;

              if (Array.isArray(obj)) {
                for (let j = 0; j < Math.min(obj.length, 15); j++) {
                  if (obj[j] && typeof obj[j] === 'object') stack.push({ obj: obj[j], depth: depth + 1 });
                }
                continue;
              }

              if (obj?.video_info?.variants && Array.isArray(obj.video_info.variants)) {
                const best = pickBestMp4Variant(obj.video_info.variants, obj.original_info);
                if (best) {
                  info.record = {
                    platform: 'x',
                    url: best.url,
                    width: best.width,
                    height: best.height,
                    bitrate: best.bitrate,
                    shortcode: obj.source_status_id_str || info.tweetId || null,
                    mediaId: obj.id_str || null,
                    username: info.username || null,
                    caption: '',
                    thumbUrl: obj.media_url_https || info.thumbUrl || null,
                    ext: 'mp4',
                    mayLackAudio: false,
                    source: 'x_fiber',
                    timestamp: Date.now()
                  };
                  return info;
                }
              }

              if (!info.tweetId && typeof obj.rest_id === 'string' && /^\d{10,25}$/.test(obj.rest_id)) {
                info.tweetId = obj.rest_id;
              }
              if (!info.tweetId && typeof obj.id_str === 'string' && /^\d{10,25}$/.test(obj.id_str) && obj.full_text) {
                info.tweetId = obj.id_str;
              }
              if (!info.username && typeof obj.screen_name === 'string' && /^[A-Za-z0-9_]{1,20}$/.test(obj.screen_name)) {
                info.username = obj.screen_name;
              }

              for (const pk of Object.keys(obj)) {
                if (pk === 'children' || pk === '_owner' || pk === 'alternate' || pk === 'return' || pk === 'sibling' || pk === 'stateNode') continue;
                const val = obj[pk];
                if (val && typeof val === 'object') stack.push({ obj: val, depth: depth + 1 });
              }
            }
          }

          if (k.startsWith('__reactProps$')) break;
          fiber = fiber.return;
          steps++;
        }
      }
      curr = curr.parentElement;
    }

    return info;
  }

  function findByTweetIdOrThumb(tweetId, thumbUrl) {
    if (thumbUrl) {
      const base = thumbUrl.split('?')[0];
      if (cacheByMediaUrl.has(base)) return cacheByMediaUrl.get(base);
    }
    if (tweetId && cacheByTweetId.has(tweetId)) {
      const list = cacheByTweetId.get(tweetId);
      if (Array.isArray(list) && list.length > 0) return list[0];
    }
    return null;
  }

  function getSyndicationToken(id) {
    return ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '');
  }

  async function fetchFromSyndication(tweetId) {
    if (!tweetId) return null;
    try {
      const token = getSyndicationToken(tweetId);
      const url = `https://cdn.syndication.twimg.com/tweet-result?id=${encodeURIComponent(tweetId)}&token=${encodeURIComponent(token)}`;
      const res = await origFetch(url, { method: 'GET', credentials: 'omit' });
      if (!res.ok) return null;
      const data = await res.json();
      const recs = extractMediaFromTweetObject(data);
      if (recs.length > 0) {
        saveRecords(tweetId, recs);
        return recs[0];
      }
    } catch {}
    return null;
  }

  async function resolveXVideo({ targetId, shortcode: hintTweetId, username: hintUser }) {
    const videoEl = targetId ? document.querySelector(`video[data-ird-target="${targetId}"]`) : null;
    const fiber = inspectFiber(videoEl);
    const tweetId = fiber.tweetId || hintTweetId || extractTweetIdFromUrl(window.location.pathname);
    const username = fiber.username || hintUser || null;
    const thumbUrl = fiber.thumbUrl || videoEl?.poster || null;

    if (fiber.record && fiber.record.url) {
      return {
        ok: true,
        media: {
          ...fiber.record,
          shortcode: fiber.record.shortcode || tweetId,
          username: fiber.record.username || username
        }
      };
    }

    const cached = findByTweetIdOrThumb(tweetId, thumbUrl);
    if (cached && cached.url) {
      return {
        ok: true,
        media: {
          ...cached,
          shortcode: cached.shortcode || tweetId,
          username: cached.username || username
        }
      };
    }

    if (tweetId) {
      const syn = await fetchFromSyndication(tweetId);
      if (syn && syn.url) {
        return {
          ok: true,
          media: {
            ...syn,
            shortcode: syn.shortcode || tweetId,
            username: syn.username || username
          }
        };
      }
    }

    const directSrc = videoEl?.currentSrc || videoEl?.src || '';
    if (/^https?:\/\//i.test(directSrc) && directSrc.includes('.mp4')) {
      return {
        ok: true,
        media: {
          platform: 'x',
          url: directSrc,
          width: videoEl?.videoWidth || 0,
          height: videoEl?.videoHeight || 0,
          shortcode: tweetId,
          username,
          caption: '',
          thumbUrl,
          ext: 'mp4',
          mayLackAudio: false,
          source: 'x_direct_src',
          timestamp: Date.now()
        }
      };
    }

    // Último recurso: MP4 completo recente no performance log
    try {
      const entries = performance.getEntriesByType('resource') || [];
      for (let i = entries.length - 1; i >= 0; i--) {
        const name = entries[i].name || '';
        if (name.includes('video.twimg.com') && name.includes('.mp4')) {
          return {
            ok: true,
            media: {
              platform: 'x',
              url: name,
              width: videoEl?.videoWidth || 0,
              height: videoEl?.videoHeight || 0,
              shortcode: tweetId,
              username,
              caption: '',
              thumbUrl,
              ext: 'mp4',
              mayLackAudio: false,
              source: 'x_performance',
              timestamp: Date.now()
            }
          };
        }
      }
    } catch {}

    return {
      ok: false,
      error: 'Não foi possível encontrar o MP4 deste vídeo no X. Abra o post diretamente (/status/...) e clique novamente.'
    };
  }

  function handlePeek({ targetId, shortcode: hintTweetId, username: hintUser }) {
    const videoEl = targetId ? document.querySelector(`video[data-ird-target="${targetId}"]`) : null;
    const fiber = inspectFiber(videoEl);
    const tweetId = fiber.tweetId || hintTweetId || extractTweetIdFromUrl(window.location.pathname);
    const thumbUrl = fiber.thumbUrl || videoEl?.poster || null;
    const cached = fiber.record || findByTweetIdOrThumb(tweetId, thumbUrl);
    return {
      ok: true,
      info: {
        platform: 'x',
        shortcode: cached?.shortcode || tweetId || null,
        username: cached?.username || fiber.username || hintUser || null,
        width: cached?.width || videoEl?.videoWidth || 0,
        height: cached?.height || videoEl?.videoHeight || 0,
        hasDirectUrl: Boolean(cached?.url),
        thumbUrl: cached?.thumbUrl || thumbUrl || null,
        caption: cached?.caption || ''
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
      resolveXVideo(payload || {})
        .then(reply)
        .catch((err) => reply({ ok: false, error: err?.message || 'Erro ao extrair vídeo do X.' }));
    } else if (type === 'PEEK_INFO') {
      try {
        reply(handlePeek(payload || {}));
      } catch (err) {
        reply({ ok: false, error: err?.message || 'Erro ao inspecionar vídeo do X.' });
      }
    }
  });
})();
