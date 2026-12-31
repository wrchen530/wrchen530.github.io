'use strict';
const colours = {ours:'#2e5077', rgb:'#4da1a9', pi:'#7c93b2', dz:'#9ca6b1'};
const labels = {ours:'Kinvas-WAM', rgb:'RGB-only', pi:'π₀.₅', dz:'DreamZero'};
const $ = (selector) => document.querySelector(selector);
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
// Video auto-play ignores the OS reduce-motion setting (the clips are muted content).
// Decorative motion below (chart growth, label fades) still follows that setting.
const motionEnabled = !navigator.connection?.saveData;
const manualPause = new WeakSet();
const internalPause = new WeakMap();
const reloadSuppressed = new WeakSet();
function resetAfterReload(video) {
  internalPause.set(video, 0);
  reloadSuppressed.add(video);
}
const visibleVideos = new Set();
const nearVideos = new WeakSet();
const dialog = $('#video-dialog');

function pauseInternally(video) {
  if (!video.paused) {
    internalPause.set(video, (internalPause.get(video) || 0) + 1);
    video.pause();
  }
}
function canAutoPlay(video) {
  return motionEnabled && visibleVideos.has(video) && !manualPause.has(video) && !document.hidden && !dialog.open;
}
const AV1_OK = (() => {
  const probe = document.createElement('video');
  return !!probe.canPlayType && probe.canPlayType('video/webm; codecs="av01.0.08M.08"') !== '' && probe.canPlayType('audio/webm; codecs="opus"') !== '';
})();
// Only the hero ships an AV1 copy; every other clip is a single H.264 MP4 (site budget 20 MB).
const AV1_ASSETS = new Set(['assets/media/method-hero.mp4']);
// Phones get a 960x540 copy of the hero; its text stays legible at phone widths and it downloads in about half the time.
const SMALL_SCREEN = matchMedia('(max-width: 700px)').matches;
function preferredSource(url) {
  if (!(AV1_OK && AV1_ASSETS.has(url))) return url;
  return url.replace(/\.mp4$/, SMALL_SCREEN && url.endsWith('method-hero.mp4') ? '-sm.webm' : '.webm');
}
function hydrateVideo(video) {
  if (video.dataset.poster && !video.getAttribute('poster')) video.poster = video.dataset.poster;
  const mp4 = video.dataset.src || video.querySelector('source')?.dataset.src;
  if (!mp4) return;
  const url = video.dataset.forceMp4 ? mp4 : preferredSource(mp4);
  if (video.dataset.loaded === url) return;
  if (url !== mp4 && !video.dataset.av1Fallback) {
    video.dataset.av1Fallback = 'bound';
    video.addEventListener('error', () => {
      if (!video.currentSrc.endsWith('.webm')) return;
      video.dataset.forceMp4 = 'true';
      delete video.dataset.loaded;
      const wasPlaying = !video.paused || video.autoplay;
      hydrateVideo(video);
      if (wasPlaying) safePlay(video);
    });
  }
  video.dataset.loaded = url;
  video.preload = 'metadata';
  video.src = url;
  video.load();
  resetAfterReload(video);
}
function showMediaError(video) {
  video.parentElement.querySelector('.media-error')?.classList.add('show');
}
function safePlay(video) {
  hydrateVideo(video);
  const playback = video.play();
  if (playback) playback.catch(error => {
    if (error.name !== 'AbortError' && error.name !== 'NotAllowedError') showMediaError(video);
  });
}
function bindVideo(video) {
  if (video.dataset.bound) return;
  video.dataset.bound = 'true';
  video.addEventListener('pause', () => {
    if (reloadSuppressed.has(video)) return;
    const pending = internalPause.get(video) || 0;
    if (pending > 0) internalPause.set(video, pending - 1);
    // Only a pause the viewer made sticks; one from the browser or OS (app switch, screen lock) must not stop auto-play for good.
    else if (navigator.userActivation?.isActive ?? true) manualPause.add(video);
  });
  video.addEventListener('play', () => { reloadSuppressed.delete(video); manualPause.delete(video); });
  video.addEventListener('loadeddata', () => {
    video.parentElement.querySelector('.media-error')?.classList.remove('show');
    if (canAutoPlay(video)) safePlay(video);
  });
  video.addEventListener('error', () => showMediaError(video));
  const message = document.createElement('div');
  message.className = 'media-error';
  message.setAttribute('role', 'status');
  message.innerHTML = '<span>The video could not load. The poster and results remain available.</span><button type="button">Retry</button>';
  message.querySelector('button').addEventListener('click', () => {
    message.classList.remove('show');
    delete video.dataset.loaded;
    manualPause.delete(video);
    safePlay(video);
  });
  video.insertAdjacentElement('afterend', message);
}
const posterObserver = new IntersectionObserver(entries => {
  for (const entry of entries) if (entry.isIntersecting) {
    const video = entry.target;
    if (video.dataset.poster && !video.getAttribute('poster')) video.poster = video.dataset.poster;
    posterObserver.unobserve(video);
  }
}, {rootMargin:'900px 0px'});
const heroVideo = document.querySelector('.hero-media video');
const heroReady = new Promise(resolve => {
  if (!heroVideo) return resolve();
  heroVideo.addEventListener('canplay', resolve, {once:true});
  heroVideo.addEventListener('error', resolve, {once:true});
  setTimeout(resolve, 4500);
});
if (heroVideo) { hydrateVideo(heroVideo); heroVideo.preload = 'auto'; }
const lazyImageObserver = new IntersectionObserver(entries => {
  for (const entry of entries) if (entry.isIntersecting) {
    if (entry.target.dataset.lazySrc) { entry.target.src = entry.target.dataset.lazySrc; entry.target.removeAttribute('data-lazy-src'); }
    lazyImageObserver.unobserve(entry.target);
  }
}, {rootMargin:'600px 0px'});
heroReady.then(() => {
  for (const video of document.querySelectorAll('video[data-poster]')) posterObserver.observe(video);
  for (const image of document.querySelectorAll('img[data-lazy-src]')) lazyImageObserver.observe(image);
});
const preloadObserver = new IntersectionObserver(entries => {
  for (const entry of entries) if (entry.isIntersecting) {
    nearVideos.add(entry.target);
    hydrateVideo(entry.target);
    preloadObserver.unobserve(entry.target);
  }
}, {rootMargin:'300px 0px'});
const videoObserver = new IntersectionObserver(entries => {
  for (const entry of entries) {
    const video = entry.target;
    if (entry.isIntersecting) {
      visibleVideos.add(video);
      hydrateVideo(video);
      if (canAutoPlay(video)) safePlay(video);
    } else {
      visibleVideos.delete(video);
      pauseInternally(video);
    }
  }
}, {threshold:.3});
function observeVideo(video) {
  bindVideo(video);
  if (!video.dataset.observed) {
    video.dataset.observed = 'true';
    videoObserver.observe(video);
    preloadObserver.observe(video);
  }
}
function setMedia(video, name) {
  pauseInternally(video);
  video.poster = `assets/media/${name}.jpg`;
  video.dataset.src = `assets/media/${name}.mp4`;
  delete video.dataset.loaded;
  video.removeAttribute('src');
  video.querySelectorAll('source').forEach(source => source.remove());
  video.preload = 'none';
  video.load();
  resetAfterReload(video);
  if (nearVideos.has(video) || visibleVideos.has(video)) hydrateVideo(video);
}

function selectTab(buttons, active) {
  for (const button of buttons) {
    const selected = button === active;
    button.setAttribute('aria-selected', String(selected));
    button.tabIndex = selected ? 0 : -1;
  }
}
function bindTabKeyboard(tablist) {
  tablist.addEventListener('keydown', event => {
    if (!['ArrowRight','ArrowLeft','ArrowDown','ArrowUp','Home','End'].includes(event.key)) return;
    const buttons = [...tablist.querySelectorAll('[role=tab]')];
    const current = buttons.indexOf(document.activeElement);
    if (current < 0) return;
    event.preventDefault();
    const step = ['ArrowRight','ArrowDown'].includes(event.key) ? 1 : -1;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (current + step + buttons.length) % buttons.length;
    buttons[next].focus();
    buttons[next].click();
  });
}

for (const tablist of document.querySelectorAll('[role=tablist]')) bindTabKeyboard(tablist);

for (const video of document.querySelectorAll('video[data-autoplay]')) observeVideo(video);

const montage = $('.hero-media video');
const montageButton = $('.media-toggle');
function updateMontageButton() {
  montageButton.textContent = montage.paused ? '▶' : 'Ⅱ';
  montageButton.setAttribute('aria-label', montage.paused ? 'Play montage' : 'Pause montage');
}
montage.addEventListener('play', updateMontageButton);
montage.addEventListener('pause', updateMontageButton);
montageButton.addEventListener('click', () => {
  if (montage.paused) { manualPause.delete(montage); safePlay(montage); }
  else montage.pause();
});

let seekGeneration = 0;
let focusBeforeDialog = null;
const fullVideo = $('#full-video');
bindVideo(fullVideo);
for (const button of document.querySelectorAll('[data-open-video]')) button.addEventListener('click', () => {
  focusBeforeDialog = document.activeElement;
  for (const video of document.querySelectorAll('video')) pauseInternally(video);
  dialog.showModal();
  document.body.classList.add('modal-open');
  safePlay(fullVideo);
});
$('#close-dialog').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', event => {
  if (event.target !== dialog) return;
  const r = dialog.getBoundingClientRect();
  if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close();
});
dialog.addEventListener('cancel', () => { seekGeneration++; fullVideo.pause(); });
dialog.addEventListener('close', () => {
  seekGeneration++;
  fullVideo.pause();
  document.body.classList.remove('modal-open');
  focusBeforeDialog?.focus();
  if (motionEnabled && !document.hidden) for (const video of visibleVideos) if (!manualPause.has(video)) safePlay(video);
});
for (const button of document.querySelectorAll('[data-video-time]')) button.addEventListener('click', () => {
  hydrateVideo(fullVideo);
  const generation = ++seekGeneration;
  const seek = () => {
    if (generation !== seekGeneration || !dialog.open || document.hidden) return;
    fullVideo.currentTime = Number(button.dataset.videoTime);
    safePlay(fullVideo);
  };
  if (fullVideo.readyState >= 1) seek();
  else fullVideo.addEventListener('loadedmetadata', seek, {once:true});
});
// Chapter bar: the playing chapter is marked and its track fills; on phones the row scrolls to keep it in view.
const chapters = [...document.querySelectorAll('[data-video-time]')];
let shownChapter = -1;
function updateChapters() {
  const t = fullVideo.currentTime;
  chapters.forEach((button, k) => {
    const start = Number(button.dataset.videoTime);
    const stop = k + 1 < chapters.length ? Number(chapters[k + 1].dataset.videoTime) : (fullVideo.duration || Infinity);
    button.style.setProperty('--p', Math.min(1, Math.max(0, (t - start) / (stop - start))));
    const current = t >= start && (t < stop || k === chapters.length - 1);
    if (!current) { button.removeAttribute('aria-current'); return; }
    button.setAttribute('aria-current', 'true');
    const row = button.parentElement;
    if (k !== shownChapter && row.scrollWidth > row.clientWidth) row.scrollTo({left: button.offsetLeft - chapters[0].offsetLeft, behavior: motionPreference.matches ? 'auto' : 'smooth'});
    shownChapter = k;
  });
}
for (const type of ['timeupdate', 'seeked', 'loadedmetadata']) fullVideo.addEventListener(type, updateChapters);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) for (const video of document.querySelectorAll('video')) pauseInternally(video);
  else if (motionEnabled && !dialog.open) for (const video of visibleVideos) if (!manualPause.has(video)) safePlay(video);
});

const menuToggle = $('#menu-toggle');
const nav = $('#primary-nav');
function closeMenu() { nav.classList.remove('menu-open'); menuToggle.setAttribute('aria-expanded', 'false'); }
menuToggle.addEventListener('click', () => {
  const open = menuToggle.getAttribute('aria-expanded') !== 'true';
  nav.classList.toggle('menu-open', open);
  menuToggle.setAttribute('aria-expanded', String(open));
});
for (const link of nav.querySelectorAll('a')) link.addEventListener('click', closeMenu);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && menuToggle.getAttribute('aria-expanded') === 'true') { closeMenu(); menuToggle.focus(); }
});

updateMontageButton();

const sectionObserver = new IntersectionObserver(entries => {
  for (const entry of entries) if (entry.isIntersecting) for (const link of nav.querySelectorAll('a')) link.classList.toggle('active', link.hash === `#${entry.target.dataset.nav || entry.target.id}`);
}, {rootMargin:'-20% 0px -65% 0px'});
for (const section of document.querySelectorAll('main section[id]')) sectionObserver.observe(section);
let progressPending = false;
function updateReadingProgress() {
  const height = document.documentElement.scrollHeight - innerHeight;
  $('.reading-progress').style.transform = `scaleX(${height > 0 ? Math.min(1, Math.max(0, scrollY / height)) : 0})`;
  progressPending = false;
}
addEventListener('scroll', () => { if (!progressPending) { progressPending = true; requestAnimationFrame(updateReadingProgress); } }, {passive:true});
addEventListener('resize', updateReadingProgress);
updateReadingProgress();

const carousel = $('#rw-carousel');
if (carousel) {
  const track = carousel.querySelector('.carousel-track');
  const cards = [...track.querySelectorAll('.rw-card')];
  const bar = carousel.querySelector('.carousel-thumbs');
  const thumbs = [...bar.querySelectorAll('.cthumb')];
  let current = 0;
  let shown = -1;
  const behavior = () => (motionPreference.matches ? 'auto' : 'smooth');
  function go(index) {
    const i = Math.max(0, Math.min(cards.length - 1, index));
    track.scrollTo({left: cards[i].offsetLeft - cards[0].offsetLeft, behavior: behavior()});
  }
  function update() {
    const step = cards.length > 1 ? cards[1].offsetLeft - cards[0].offsetLeft : 1;
    current = Math.max(0, Math.min(cards.length - 1, Math.round(track.scrollLeft / step)));
    if (track.scrollLeft + track.clientWidth >= track.scrollWidth - 2) current = cards.length - 1;
    thumbs.forEach((thumb, i) => thumb.setAttribute('aria-current', String(i === current)));
    if (current !== shown && bar.scrollWidth > bar.clientWidth + 1) {
      const thumb = thumbs[current];
      bar.scrollTo({left: thumb.offsetLeft - (bar.clientWidth - thumb.offsetWidth) / 2, behavior: behavior()});
    }
    shown = current;
  }
  thumbs.forEach((thumb, i) => thumb.addEventListener('click', event => { event.preventDefault(); go(i); }));
  track.addEventListener('keydown', event => {
    if (event.key === 'ArrowRight') { event.preventDefault(); go(current + 1); }
    else if (event.key === 'ArrowLeft') { event.preventDefault(); go(current - 1); }
  });
  let carouselPending = false;
  track.addEventListener('scroll', () => {
    if (carouselPending) return;
    carouselPending = true;
    requestAnimationFrame(() => { carouselPending = false; update(); });
  }, {passive:true});
  addEventListener('resize', update);
  update();
  // Warm every example as soon as the carousel is near: posters at once, then each clip in turn (the visible one first),
  // so switching examples never waits for a download. Off-screen cards in the scroll track never intersect on their own.
  const clips = cards.map(card => card.querySelector('video')).filter(Boolean);
  let warmed = false;
  const startWarm = () => {
    if (warmed) return;
    warmed = true;
    warm.disconnect();
    for (const video of clips) if (video.dataset.poster && !video.getAttribute('poster')) video.poster = video.dataset.poster;
    for (const image of carousel.querySelectorAll('img[data-lazy-src]')) { image.src = image.dataset.lazySrc; image.removeAttribute('data-lazy-src'); }
    const order = [clips[current], ...clips.filter((_, i) => i !== current)].filter(Boolean);
    const next = k => {
      const video = order[k];
      if (!video) return;
      nearVideos.add(video);
      video.preload = 'auto';
      hydrateVideo(video);
      let done = false;
      const go = () => { if (!done) { done = true; next(k + 1); } };
      if (video.readyState >= 3) go();
      else { video.addEventListener('canplaythrough', go, {once: true}); video.addEventListener('error', go, {once: true}); setTimeout(go, 2500); }
    };
    next(0);
  };
  const warm = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) startWarm(); }, {rootMargin: '900px 0px'});
  warm.observe(track);
  // The examples load from the start: right after the hero can play, posters and thumbnails first, then the clips one by one.
  heroReady.then(() => setTimeout(startWarm, 200));
}

for (const button of document.querySelectorAll('[data-copy]')) button.addEventListener('click', async () => {
  const text = document.querySelector(button.dataset.copy).textContent;
  try { await navigator.clipboard.writeText(text); button.textContent = 'Copied'; }
  catch { const range = document.createRange(); range.selectNodeContents(document.querySelector(button.dataset.copy)); getSelection().removeAllRanges(); getSelection().addRange(range); button.textContent = 'Selected'; }
  setTimeout(() => { button.textContent = 'Copy'; }, 1600);
});

const animObserver = new IntersectionObserver(entries => {
  for (const entry of entries) if (entry.isIntersecting) { entry.target.classList.add('in-view'); animObserver.unobserve(entry.target); }
}, {threshold:0.25});
for (const element of document.querySelectorAll('[data-anim]')) animObserver.observe(element);
// Bar charts grow the first time they are seen.
if (motionEnabled && !motionPreference.matches) document.documentElement.classList.add('anim-ready');
for (const element of document.querySelectorAll('.rw-card, .sp-chart, .abl, .rwc, .cam2-metrics')) animObserver.observe(element);
const shift = $('#cam-shift');
if (shift) {
  const fit = JSON.parse(shift.dataset.fit);
  const X0 = 54, X1 = 548, Y0 = 18, Y1 = 286, MAX = 50;
  const x = d => X0 + (X1 - X0) * d / MAX, y = p => Y1 - (Y1 - Y0) * p / 100;
  function updateShift() {
    const d = Number(shift.value), ours = fit.ours[d], base = fit.baseline[d];
    for (const id of ['cam-cursor-line']) { $('#' + id).setAttribute('x1', x(d)); $('#' + id).setAttribute('x2', x(d)); }
    $('#cam-cursor-ours').setAttribute('cx', x(d)); $('#cam-cursor-ours').setAttribute('cy', y(ours));
    $('#cam-cursor-base').setAttribute('cx', x(d)); $('#cam-cursor-base').setAttribute('cy', y(base));
    $('#cam-read-ours').textContent = `${Math.round(ours)}%`;
    $('#cam-read-base').textContent = `${Math.round(base)}%`;
    $('#cam-shift-out').textContent = `${d}°`;
  }
  shift.addEventListener('input', updateShift);
  updateShift();
}

// Hero teaser: the page draws the labels and the step bar from the video clock; the steps seek like chapters.
const heroSplit = document.querySelector('[data-hero-split]');
if (heroSplit) {
  const video = heroSplit.querySelector('video');
  const steps = [...heroSplit.querySelectorAll('.hs-steps button')];
  const caption = heroSplit.querySelector('.hs-caption');
  const tags = {side: heroSplit.querySelector('[data-hs-state=side]'), side2: heroSplit.querySelector('[data-hs-state=side2]'), wrist: heroSplit.querySelector('[data-hs-state=wrist]')};
  const SEG = 5;
  const TITLES = ['The robot knows its own geometry', 'Camera canvas', 'Robot canvas', 'Active foveation', 'Kinematic canvas'];
  const titleBox = heroSplit.querySelector('.hs-title'), titleText = heroSplit.querySelector('[data-hs-title]'), eyebrow = heroSplit.querySelector('[data-hs-eyebrow]');
  const CAPTIONS = [
    'The robot already knows its geometry: calibrated cameras, its joint state and its URDF.',
    'Camera canvas: every pixel casts a ray, and the 3D point 1 m along it becomes the pixel’s colour.',
    'Robot canvas: forward kinematics poses the robot, and each robot pixel stores its 3D surface point.',
    'Active foveation: both side views crop around the hand; the wrist view already sees it up close.',
    'Kinematic canvas: camera, robot and foveation merge into one pixel-aligned canvas per view.',
  ];
  const STATES = {
    side: [[0, 'RGB'], [5.9, 'Camera canvas'], [10.4, 'Robot canvas'], [15.2, 'RGB'], [16.9, 'Foveated crop'], [20.9, 'Kinematic canvas'], [27.6, 'RGB']],
    side2: [[0, 'RGB'], [5.9, 'Camera canvas'], [10.4, 'Robot canvas'], [15.2, 'RGB'], [16.9, 'Foveated crop'], [21.0, 'Kinematic canvas'], [27.6, 'RGB']],
    wrist: [[0, 'RGB'], [5.9, 'Camera canvas'], [10.4, 'Robot canvas'], [15.2, 'RGB'], [21.1, 'Kinematic canvas'], [27.6, 'RGB']],
  };
  const swap = (el, text) => {
    if (el.dataset.text === text) return;
    el.dataset.text = text;
    if (!motionEnabled || motionPreference.matches || !el.textContent) { el.textContent = text; return; }
    el.classList.add('is-swap');
    setTimeout(() => { el.textContent = el.dataset.text; el.classList.remove('is-swap'); }, 200);
  };
  const update = () => {
    const t = video.currentTime || 0, index = Math.min(steps.length - 1, Math.floor(t / SEG));
    steps.forEach((button, k) => {
      button.style.setProperty('--p', k < index ? 1 : k === index ? Math.min(1, (t - k * SEG) / SEG) : 0);
      if (k === index) button.setAttribute('aria-current', 'step'); else button.removeAttribute('aria-current');
    });
    if (caption) swap(caption, CAPTIONS[index]);
    heroSplit.classList.toggle('is-finale', t > 20.2 && t < 27.6);
    if (titleBox && titleBox.dataset.index !== String(index)) {
      const first = titleBox.dataset.index === undefined;
      titleBox.dataset.index = String(index);
      const set = () => { titleText.textContent = TITLES[index]; eyebrow.textContent = String(index + 1).padStart(2, '0'); titleBox.classList.remove('is-swap'); };
      if (first || !motionEnabled || motionPreference.matches) set(); else { titleBox.classList.add('is-swap'); setTimeout(set, 220); }
    }
    for (const [name, list] of Object.entries(STATES)) { let text = list[0][1]; for (const [at, label] of list) if (t >= at) text = label; swap(tags[name], text); }
  };
  let frame = 0;
  const loop = () => { update(); frame = video.paused ? 0 : requestAnimationFrame(loop); };
  video.addEventListener('play', () => { if (!frame) frame = requestAnimationFrame(loop); });
  for (const type of ['seeked', 'timeupdate', 'loadedmetadata']) video.addEventListener(type, update);
  steps.forEach((button, k) => button.addEventListener('click', () => {
    hydrateVideo(video);
    const go = () => { video.currentTime = k * SEG + 0.05; update(); };
    if (video.readyState >= 1) go(); else video.addEventListener('loadedmetadata', go, {once: true});
    manualPause.delete(video);
    safePlay(video);
  }));
  update();
}
