(() => {
  'use strict';

  const clips = Array.isArray(window.CLIPS) ? window.CLIPS.filter(clip => clip && clip.id && clip.title && clip.video && clip.poster) : [];
  const app = document.getElementById('app');
  const toast = document.getElementById('toast');
  const linkPanel = document.getElementById('link-panel');
  const baseTitle = '现场回看 · @Yobert88ace';
  const initialDescription = '跟着现场画面看新闻细节。@Yobert88ace 的视频回看与原始来源。';
  const state = { showAll: location.hash === '#video-library', filter: '全部', query: '' };
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  const parking = document.createElement('div');
  parking.hidden = true;
  parking.setAttribute('aria-hidden', 'true');
  document.body.appendChild(parking);
  let mediaVideo = null;
  let mediaClipId = null;
  let loadingTimer = null;
  let frameFallbackTimer = null;
  let homeSnapshot = null;
  const icons = {
    play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7.5 4.8a1.4 1.4 0 0 1 2.1-1.2l11 7.2a1.4 1.4 0 0 1 0 2.4l-11 7.2a1.4 1.4 0 0 1-2.1-1.2V4.8Z"/></svg>',
    share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3m-4 4 4-4 4 4M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10.7" cy="10.7" r="6.8"/><path d="m16 16 5 5"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14.8 5-7 7 7 7"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg>'
  };

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  }

  function safeExternal(url) {
    try {
      const parsed = new URL(String(url));
      return ['https:', 'http:'].includes(parsed.protocol) ? parsed.href : '';
    } catch { return ''; }
  }

  function duration(seconds) {
    const n = Math.max(0, Math.round(Number(seconds) || 0));
    return `${Math.floor(n / 60).toString().padStart(2, '0')}:${(n % 60).toString().padStart(2, '0')}`;
  }

  function titleMarkup(clip, useLines = false) {
    if (useLines && Array.isArray(clip.lines) && clip.lines.length) {
      return clip.lines.map((line, index) => `<span class="title-line${index === clip.lines.length - 1 && index > 0 ? ' accent' : ''}">${esc(line)}</span>`).join('');
    }
    const names = ['埃尔多安', '阿利耶夫', '特朗普', '习近平', '李在明', 'G20'];
    return String(clip.title).split(new RegExp(`(${names.join('|')})`, 'g')).map(part => names.includes(part) ? `<span class="name-unit">${esc(part)}</span>` : esc(part)).join('');
  }

  function dateLabel(date) {
    const match = String(date || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return match ? `${Number(match[2])}月${Number(match[3])}日` : String(date || '');
  }

  function clipURL(clip) {
    return new URL(`v-${encodeURIComponent(clip.id)}.html`, location.href).href;
  }

  function homeURL(hash = '') {
    const url = new URL('index.html', location.href);
    url.hash = hash;
    return url.href;
  }

  function requestedClipId() {
    const hashMatch = location.hash.match(/^#v=([^&]+)$/);
    if (hashMatch) {
      try { return decodeURIComponent(hashMatch[1]); } catch { return null; }
    }
    const pathname = new URL(location.href).pathname;
    const match = pathname.match(/(?:^|\/)v-([^/]+)\.html$/);
    if (match) {
      try { return decodeURIComponent(match[1]); } catch { return null; }
    }
    return new URL(location.href).searchParams.get('v');
  }

  function posterImg(clip, alt, featured = false) {
    const preview = window.SCENE_POSTER_ID === clip.id ? window.SCENE_POSTER_LQ : '';
    return `<img src="${esc(preview || clip.poster)}" ${preview ? `data-full-src="${esc(clip.poster)}"` : ''} alt="${esc(alt)}" loading="${featured ? 'eager' : 'lazy'}" ${featured ? 'fetchpriority="high"' : ''}>`;
  }

  function enhancePreview() {
    app.querySelectorAll('img[data-full-src]').forEach(image => {
      const full = new Image();
      const swap = () => { if (image.isConnected) image.src = full.src; };
      full.onload = () => {
        if (full.decode) full.decode().then(swap, swap);
        else swap();
      };
      full.src = image.dataset.fullSrc;
    });
  }

  function tile(clip, featured = false) {
    return `<button class="media-tile" type="button" data-open="${esc(clip.id)}" aria-label="播放 ${esc(clip.title)}">
      ${posterImg(clip, `${clip.title}视频画面`, featured)}
      <span class="play-disk">${icons.play}</span><span class="duration">${icons.play}<span>${duration(clip.duration)}</span></span>
    </button>`;
  }

  function card(clip) {
    return `<article class="clip-card">
      ${tile(clip)}
      <div class="card-meta"><span>${esc(clip.category || '新闻现场')}</span><span class="sep" aria-hidden="true"></span><time datetime="${esc(clip.date)}">${esc(dateLabel(clip.date))}</time></div>
      <a class="card-title" href="${esc(clipURL(clip))}" data-open="${esc(clip.id)}">${esc(clip.title)}</a>
    </article>`;
  }

  function showToast(message) {
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => toast.classList.remove('show'), 3000);
  }

  function showLinkPanel(url, message) {
    if (!linkPanel) { showToast(message); return; }
    const input = document.getElementById('link-value');
    input.value = url;
    document.getElementById('link-panel-status').textContent = message;
    linkPanel.hidden = false;
    input.focus();
    input.select();
  }

  async function shareClip(clip) {
    const url = clipURL(clip);
    if (navigator.share) {
      try {
        await navigator.share({ title: clip.title, text: `${clip.title} · 现场回看`, url });
        return;
      } catch (error) {
        if (error && error.name === 'AbortError') return;
      }
    }
    await copyClip(clip);
  }

  async function copyClip(clip) {
    const url = clipURL(clip);
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(url);
      else {
        const input = document.createElement('textarea');
        input.value = url;
        input.style.position = 'fixed';
        input.style.opacity = '0';
        document.body.appendChild(input);
        input.select();
        const ok = document.execCommand('copy');
        input.remove();
        if (!ok) throw new Error('copy failed');
      }
      showLinkPanel(url, '已复制。下方是可核对的完整链接。');
    } catch { showLinkPanel(url, '自动复制失败。选中下方链接后可手动复制。'); }
  }

  function setMeta(clip) {
    document.title = clip ? `${clip.title} · 现场回看` : baseTitle;
    document.querySelector('meta[name="description"]')?.setAttribute('content', clip?.summary || initialDescription);
  }

  function setNav(section) {
    document.querySelectorAll('.primary-nav [data-nav]').forEach(a => {
      if (a.dataset.nav === section) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
  }

  function libraryItems() {
    const query = state.query.trim().toLocaleLowerCase('zh-CN');
    const candidates = state.showAll || state.filter !== '全部' || query ? clips : clips.slice(1);
    return candidates.filter(clip => {
      if (state.filter !== '全部' && clip.category !== state.filter) return false;
      if (!query) return true;
      const combined = [clip.title, clip.summary, clip.detail, clip.category, clip.event, clip.sourceName, ...(clip.keywords || [])].join(' ').toLocaleLowerCase('zh-CN');
      return combined.includes(query);
    });
  }

  function renderLibraryItems() {
    const grid = document.getElementById('library-grid');
    if (!grid) return;
    const items = libraryItems();
    grid.innerHTML = items.length ? items.map(card).join('') : `<div class="empty"><strong>没有找到相关视频</strong><span>换个人名或事件试试。</span><br><button type="button" data-clear-search>清除筛选</button></div>`;
    grid.classList.toggle('grid', items.length > 0);
    document.getElementById('library-count').textContent = `当前显示 ${items.length} 条视频`;
    document.querySelectorAll('.filter').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.filter === state.filter)));
  }

  function conservativeConnection() {
    const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    return Boolean(connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType || ''));
  }

  function mediaURL(clip) {
    const version = window.SCENE_MEDIA_VERSION?.[clip.id];
    return version ? `${clip.video}?v=${encodeURIComponent(version)}` : clip.video;
  }

  function parkVideo() {
    clearTimeout(loadingTimer);
    clearTimeout(frameFallbackTimer);
    if (mediaVideo) {
      mediaVideo.pause();
      mediaVideo.removeAttribute('id');
      parking.appendChild(mediaVideo);
    }
  }

  function releaseVideo() {
    if (!mediaVideo) return;
    clearTimeout(loadingTimer);
    clearTimeout(frameFallbackTimer);
    const old = mediaVideo;
    mediaVideo = null;
    mediaClipId = null;
    old.pause();
    old.removeAttribute('src');
    old.load();
    old.remove();
  }

  function updateMediaUI(video) {
    if (video !== mediaVideo || video !== document.getElementById('clip-video')) return;
    const cover = document.getElementById('video-cover');
    const error = document.getElementById('video-error');
    const buffering = document.getElementById('video-buffering');
    if (!cover || !error || !buffering) return;
    if (video.error) {
      clearTimeout(loadingTimer);
      cover.hidden = true;
      error.hidden = false;
      buffering.hidden = true;
      return;
    }
    error.hidden = true;
    if (video.dataset.frame === 'true' && !video.paused && video.readyState >= 2 && !video.seeking) {
      clearTimeout(loadingTimer);
      cover.classList.remove('loading');
      cover.hidden = true;
      buffering.hidden = true;
      return;
    }
    if (video.dataset.frame === 'true' && !video.ended) {
      cover.hidden = true;
      buffering.hidden = video.paused;
      return;
    }
    buffering.hidden = true;
    cover.hidden = false;
  }

  function prepareVideo(clip, detail = false) {
    if (!clip) return null;
    if (mediaVideo && mediaClipId === clip.id) {
      if (detail && !conservativeConnection()) mediaVideo.preload = 'auto';
      return mediaVideo;
    }
    releaseVideo();
    const video = document.createElement('video');
    video.controls = true;
    video.playsInline = true;
    video.preload = conservativeConnection() ? (detail ? 'metadata' : 'none') : (detail ? 'auto' : 'metadata');
    video.poster = clip.poster;
    video.setAttribute('aria-label', clip.title);
    video.src = mediaURL(clip);
    if (clip.captions) {
      const track = document.createElement('track');
      track.kind = 'subtitles';
      track.src = clip.captions;
      track.srclang = 'zh';
      track.label = '中文看点';
      track.default = true;
      video.appendChild(track);
    }
    mediaVideo = video;
    mediaClipId = clip.id;
    parking.appendChild(video);
    ['playing', 'waiting', 'stalled', 'seeked', 'pause', 'ended', 'error'].forEach(name => video.addEventListener(name, () => {
      if (video !== mediaVideo) return;
      if (name === 'playing') {
        video.dataset.played = 'true';
        if (video.requestVideoFrameCallback) {
          video.requestVideoFrameCallback(() => {
            if (video !== mediaVideo) return;
            clearTimeout(frameFallbackTimer);
            video.dataset.frame = 'true';
            updateMediaUI(video);
          });
          frameFallbackTimer = setTimeout(() => {
            if (video !== mediaVideo || video.parentElement?.id !== 'video-holder' || video.paused || video.readyState < 2) return;
            video.dataset.frame = 'true';
            updateMediaUI(video);
          }, 180);
        } else video.dataset.frame = 'true';
      }
      if (name === 'ended') { video.dataset.played = 'false'; video.dataset.frame = 'false'; }
      updateMediaUI(video);
    }));
    return video;
  }

  function renderHome() {
    if (mediaVideo?.parentElement?.id === 'video-holder') releaseVideo();
    else parkVideo();
    setMeta(null);
    setNav(state.showAll ? 'library' : (location.hash === '#about' ? 'about' : 'home'));
    const focus = clips[0];
    if (!focus) {
      app.innerHTML = `<section class="watch-unknown"><span class="eyebrow">现场回看</span><h1>视频正在整理</h1><p>已公开的视频会在这里展示。</p><a class="profile-link" href="https://x.com/Yobert88ace" target="_blank" rel="noopener noreferrer">查看 X 主页</a></section>`;
      return;
    }
    const categories = ['全部', ...new Set(clips.map(clip => clip.category).filter(Boolean))];
    app.innerHTML = `<section class="hero" aria-labelledby="hero-title">
      <div class="hero-copy">
        <div class="hero-label"><span class="eyebrow">焦点现场</span><span class="hero-event">${esc(focus.event || '新闻现场')} <span aria-hidden="true">·</span> ${esc(dateLabel(focus.date))}</span></div>
        <h1 id="hero-title">${titleMarkup(focus, true)}</h1>
        <p class="hero-summary">${esc(focus.summary || '')}</p>
        <div class="hero-actions"><button class="primary-button" type="button" data-open="${esc(focus.id)}">${icons.play}<span>播放视频</span></button><button class="text-button" type="button" data-copy="${esc(focus.id)}">${icons.share}<span>复制链接</span></button></div>
      </div>
      <div class="hero-media">${tile(focus, true)}<p class="hero-media-note"><span>${esc(focus.sourceName || '原始画面')}</span><span>·</span><span>${esc(focus.timecode || '')}</span></p></div>
    </section>
    <section class="library" id="video-library" aria-labelledby="library-title">
      <div class="library-top"><div class="section-heading"><h2 id="library-title">视频库</h2><p class="sr-only" id="library-count" aria-live="polite"></p></div>
      <div class="library-tools"><div class="filters" role="group" aria-label="按内容筛选">${categories.map(category => `<button class="filter" type="button" data-filter="${esc(category)}" aria-pressed="${state.filter === category}">${esc(category)}</button>`).join('')}</div><label class="search">${icons.search}<input id="clip-search" type="search" aria-label="搜索视频" placeholder="搜索人物、事件" value="${esc(state.query)}" autocomplete="off"></label></div></div>
      <div id="library-grid" class="grid" aria-live="polite"></div>
    </section>
    <section class="about" id="about" aria-labelledby="about-title"><div><span class="eyebrow">ABOUT</span><h2 id="about-title">关于现场回看</h2></div><div class="about-copy"><p>我从公开录像里挑出值得再看的现场细节，保留前后语境，写下画面里可核对的动作与原声。</p><p>由 <a href="https://x.com/Yobert88ace" target="_blank" rel="noopener noreferrer">@Yobert88ace</a> 整理。视频页附有完整原片和时间码，方便你回到发布方核对。本站为独立整理页面。</p></div></section>`;
    renderLibraryItems();
    enhancePreview();
    if (!state.showAll && location.hash !== '#video-library') prepareVideo(focus);
  }

  function renderWatch(clip) {
    parkVideo();
    if (!clip) {
      setMeta(null);
      setNav('home');
      app.innerHTML = `<section class="watch-unknown"><span class="eyebrow">现场回看</span><h1>找不到这条视频</h1><p>链接可能已更改。回到首页浏览视频库。</p><a class="primary-button" href="${esc(homeURL())}" data-home>返回首页</a></section>`;
      return;
    }
    setMeta(clip);
    setNav('library');
    const source = safeExternal(clip.sourceUrl);
    const more = clips.filter(item => item.id !== clip.id).slice(0, 3);
    const moment = Number.isFinite(Number(clip.moment)) ? Math.max(0, Number(clip.moment)) : null;
    app.innerHTML = `<article class="watch">
      <a class="back-link" href="${esc(homeURL('#video-library'))}" data-library>${icons.back}返回视频库</a>
      <div class="watch-layout"><div class="video-stage" id="video-stage">
        <div id="video-holder" class="video-holder"></div>
        <button type="button" class="video-cover" id="video-cover" aria-label="播放 ${esc(clip.title)}">${posterImg(clip, '', true)}<span class="play-disk">${icons.play}</span><span class="video-loading-text">正在缓冲视频…</span></button>
        <div class="video-buffering" id="video-buffering" role="status" hidden>正在缓冲视频…</div>
        <div class="video-error" id="video-error" hidden><strong>视频暂时无法播放</strong><span>请检查网络连接，或打开原始来源观看完整画面。</span><button type="button" data-retry>重试播放</button>${source ? `<a href="${esc(source)}" target="_blank" rel="noopener noreferrer">打开原始来源</a>` : ''}</div>
      </div>
      <div class="watch-side"><header class="watch-header"><div class="watch-meta">${esc(clip.category || '新闻现场')} <span aria-hidden="true">·</span> ${esc(clip.event || '')} <span aria-hidden="true">·</span> <time datetime="${esc(clip.date)}">${esc(clip.date)}</time></div><h1>${titleMarkup(clip, true)}</h1></header><p class="watch-description">${esc(clip.summary || '')}</p>${clip.detail ? `<p class="watch-detail">${esc(clip.detail)}</p>` : ''}
      <div class="watch-actions">${moment !== null && clip.momentText ? `<button class="text-button" type="button" data-moment="${esc(moment)}">${icons.clock}${duration(moment)} · ${esc(clip.momentText)}</button>` : ''}<button class="text-button" type="button" data-copy="${esc(clip.id)}">${icons.share}复制链接</button><button class="text-button" type="button" data-share="${esc(clip.id)}">分享视频</button></div>
      <aside class="source-block"><span class="source-label">原始来源</span><strong class="source-name">${esc(clip.sourceName || '原始画面')}</strong>${source ? `<a class="source-open" href="${esc(source)}" target="_blank" rel="noopener noreferrer">点开完整原片</a>` : ''}<p>${clip.sourceDate || clip.date ? `${esc(clip.sourceName?.startsWith('白宫') ? '白宫发布于' : '来源发布于')} <time datetime="${esc(clip.sourceDate || clip.date)}">${esc(clip.sourceDate || clip.date)}</time><br>` : ''}${clip.timecode ? `原片时间码 ${esc(clip.timecode)}` : '原始时间码待补充'}${clip.duration ? `<br>片段 ${duration(clip.duration)}` : ''}</p></aside></div></div>
      ${more.length ? `<section class="watch-more" aria-labelledby="more-title"><h2 id="more-title">继续回看</h2><div class="grid">${more.map(card).join('')}</div></section>` : ''}
    </article>`;
    const video = prepareVideo(clip, true);
    video.id = 'clip-video';
    document.getElementById('video-holder').appendChild(video);
    enhancePreview();
    updateMediaUI(video);
  }

  function playCurrent() {
    const video = document.getElementById('clip-video');
    if (!video) return;
    const error = document.getElementById('video-error');
    const cover = document.getElementById('video-cover');
    error.hidden = true;
    const played = video.dataset.frame === 'true' && !video.ended;
    cover.hidden = played;
    cover.classList.remove('loading');
    clearTimeout(loadingTimer);
    loadingTimer = setTimeout(() => {
      if (video !== document.getElementById('clip-video') || video.readyState >= 2) return;
      if (played) document.getElementById('video-buffering').hidden = false;
      else cover.classList.add('loading');
    }, 180);
    if (video.error) video.load();
    const started = video.play();
    if (started?.catch) started.catch(() => {
      if (video !== document.getElementById('clip-video')) return;
      clearTimeout(loadingTimer);
      cover.classList.remove('loading');
      if (video.error) { cover.hidden = true; error.hidden = false; }
      else showToast('点按播放按钮或检查浏览器的自动播放设置');
    });
  }

  function navigateToClip(clip, autoPlay = false, fromLibrary = false) {
    if (!clip) return;
    if (linkPanel) linkPanel.hidden = true;
    if (!requestedClipId()) {
      homeSnapshot = { ...state, scrollY: window.scrollY, fromLibrary };
      try { history.replaceState({ sceneHome: homeSnapshot }, '', location.href); } catch { /* file preview */ }
    }
    try {
      history.pushState({ v: clip.id }, '', clipURL(clip));
    } catch {
      // Browsers can forbid a file:// history entry from changing filenames.
      location.hash = `v=${encodeURIComponent(clip.id)}`;
    }
    renderWatch(clip);
    window.scrollTo(0, 0);
    if (autoPlay) playCurrent();
    else app.focus({ preventScroll: true });
  }

  function navigateHome(hash = '', showAll = false) {
    if (linkPanel) linkPanel.hidden = true;
    const saved = hash === '#video-library' && homeSnapshot?.fromLibrary ? homeSnapshot : null;
    homeSnapshot = saved;
    state.showAll = saved?.showAll ?? showAll;
    state.filter = saved?.filter ?? '全部';
    state.query = saved?.query ?? '';
    try {
      history.pushState({ sceneHome: saved || { ...state, scrollY: 0 } }, '', homeURL(hash));
    } catch {
      location.href = homeURL(hash);
      return;
    }
    renderHome();
    if (saved?.scrollY > 0) window.scrollTo(0, saved.scrollY);
    else if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
    else window.scrollTo(0, 0);
  }

  app.addEventListener('click', event => {
    const open = event.target.closest('[data-open]');
    if (open) {
      event.preventDefault();
      const clip = clips.find(item => item.id === open.dataset.open);
      navigateToClip(clip, true, Boolean(open.closest('#video-library')));
      return;
    }
    const share = event.target.closest('[data-share]');
    if (share) {
      const clip = clips.find(item => item.id === share.dataset.share);
      if (clip) shareClip(clip);
      return;
    }
    const copy = event.target.closest('[data-copy]');
    if (copy) {
      const clip = clips.find(item => item.id === copy.dataset.copy);
      if (clip) copyClip(clip);
      return;
    }
    const filter = event.target.closest('[data-filter]');
    if (filter) {
      state.showAll = true;
      state.filter = filter.dataset.filter;
      renderLibraryItems();
      setNav('library');
      return;
    }
    if (event.target.closest('[data-clear-search]')) {
      state.query = '';
      state.filter = '全部';
      document.getElementById('clip-search').value = '';
      renderLibraryItems();
      document.getElementById('clip-search').focus();
      return;
    }
    if (event.target.closest('[data-library]')) {
      event.preventDefault();
      navigateHome('#video-library', true);
      return;
    }
    if (event.target.closest('[data-home]')) {
      event.preventDefault();
      navigateHome();
      return;
    }
    const moment = event.target.closest('[data-moment]');
    if (moment) {
      const video = document.getElementById('clip-video');
      if (!video) return;
      video.scrollIntoView({ block: 'center' });
      const seek = () => {
        if (video !== document.getElementById('clip-video')) return;
        video.currentTime = Math.min(Number(moment.dataset.moment), Math.max(0, (video.duration || Number(moment.dataset.moment) + 1) - .1));
      };
      if (video.readyState >= 1) seek();
      else video.addEventListener('loadedmetadata', seek, { once: true });
      playCurrent();
    }
    if (event.target.closest('[data-retry]')) playCurrent();
  });

  document.getElementById('link-close')?.addEventListener('click', () => { linkPanel.hidden = true; });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && linkPanel && !linkPanel.hidden) linkPanel.hidden = true;
  });

  app.addEventListener('input', event => {
    if (event.target.id === 'clip-search') {
      state.query = event.target.value;
      state.showAll = true;
      renderLibraryItems();
      setNav('library');
    }
  });

  app.addEventListener('click', event => {
    if (event.target.closest('#video-cover')) playCurrent();
  });

  let intentTimer = null;
  app.addEventListener('pointerover', event => {
    if (document.getElementById('clip-video') || conservativeConnection()) return;
    const open = event.target.closest('[data-open]');
    if (!open || open.contains(event.relatedTarget)) return;
    clearTimeout(intentTimer);
    intentTimer = setTimeout(() => {
      if (!open.isConnected || document.getElementById('video-stage') || requestedClipId()) return;
      prepareVideo(clips.find(item => item.id === open.dataset.open));
    }, 130);
  });
  app.addEventListener('pointerout', event => {
    const open = event.target.closest('[data-open]');
    if (open && !open.contains(event.relatedTarget)) clearTimeout(intentTimer);
  });
  app.addEventListener('pointerdown', event => {
    if (document.getElementById('clip-video')) return;
    const open = event.target.closest('[data-open]');
    if (open) prepareVideo(clips.find(item => item.id === open.dataset.open));
  });
  app.addEventListener('focusin', event => {
    if (document.getElementById('clip-video')) return;
    const open = event.target.closest('[data-open]');
    if (open) prepareVideo(clips.find(item => item.id === open.dataset.open));
  });

  document.querySelectorAll('[data-nav], #brand-link, .footer-brand').forEach(link => link.addEventListener('click', event => {
    event.preventDefault();
    const hash = link.getAttribute('href') === '#video-library' ? '#video-library' : link.getAttribute('href') === '#about' ? '#about' : '';
    navigateHome(hash, hash === '#video-library');
  }));

  const themeButton = document.getElementById('theme-toggle');
  const storedTheme = (() => { try { return localStorage.getItem('scene-theme'); } catch { return null; } })();
  document.documentElement.dataset.theme = storedTheme === 'dark' ? 'dark' : 'light';
  function syncThemeButton() {
    const dark = document.documentElement.dataset.theme === 'dark';
    themeButton.setAttribute('aria-label', dark ? '切换浅色模式' : '切换深色模式');
    themeButton.innerHTML = dark
      ? '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.5 1.5m11.2 11.2 1.5 1.5m0-14.2-1.5 1.5M6.4 17.6l-1.5 1.5"/></svg>'
      : '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M20.2 15.2A8.5 8.5 0 0 1 8.8 3.8 8.5 8.5 0 1 0 20.2 15.2Z"/></svg>';
  }
  syncThemeButton();
  themeButton.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('scene-theme', next); } catch { /* Private browsing can disable storage. */ }
    syncThemeButton();
  });

  window.addEventListener('popstate', event => {
    const id = requestedClipId();
    if (id) {
      renderWatch(clips.find(clip => clip.id === id));
      window.scrollTo(0, 0);
    }
    else {
      const saved = event.state?.sceneHome;
      state.showAll = saved?.showAll ?? (location.hash === '#video-library');
      state.filter = saved?.filter ?? '全部';
      state.query = saved?.query ?? '';
      homeSnapshot = saved || null;
      renderHome();
      if (Number.isFinite(saved?.scrollY)) window.scrollTo(0, saved.scrollY);
      else if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
    }
  });

  document.getElementById('copyright-year').textContent = String(new Date().getFullYear());
  const requested = requestedClipId();
  if (requested) renderWatch(clips.find(clip => clip.id === requested));
  else {
    renderHome();
    if (location.hash === '#video-library' || location.hash === '#about') requestAnimationFrame(() => document.getElementById(location.hash.slice(1))?.scrollIntoView());
  }
})();
