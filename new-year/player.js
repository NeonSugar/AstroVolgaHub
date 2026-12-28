(() => {
  const player = document.querySelector('.results-player');
  const video = player.querySelector('video');
  const controls = player.querySelector('.player-controls');
  const play = controls.querySelector('.player-play');
  const sound = controls.querySelector('.player-sound');
  const volume = controls.querySelector('.player-volume');
  const fullscreen = controls.querySelector('.player-fullscreen');
  const seek = controls.querySelector('.player-seek');
  const elapsed = controls.querySelector('[data-elapsed]');
  const duration = controls.querySelector('[data-duration]');
  const skips = controls.querySelectorAll('[data-skip]');
  const error = player.querySelector('.player-error');
  let idleTimer;
  let previousVolume = 1;

  function showControls() {
    clearTimeout(idleTimer);
    player.classList.remove('player-idle');
    if (!video.paused) {
      idleTimer = setTimeout(() => player.classList.add('player-idle'), 3000);
    }
  }

  function label(button, text) {
    button.setAttribute('aria-label', text);
    button.title = text;
  }

  function formatTime(seconds) {
    const minutes = Math.floor(seconds / 60);
    return minutes + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
  }

  function updateTime() {
    const current = formatTime(video.currentTime);
    elapsed.textContent = current;
    seek.value = video.currentTime;
    seek.setAttribute('aria-valuetext', current + ' из ' + duration.textContent);
    const progress = video.duration ? video.currentTime / video.duration : 0;
    seek.style.setProperty('--progress', progress * 100 + '%');
  }

  function updateDuration() {
    const ready = Number.isFinite(video.duration) && video.duration > 0;
    seek.disabled = !ready;
    seek.max = ready ? video.duration : 0;
    for (const skip of skips) skip.disabled = !ready;
    duration.textContent = ready ? formatTime(video.duration) : '–:––';
    updateTime();
  }

  function updatePlayback() {
    player.classList.toggle('is-playing', !video.paused);
    label(play, video.paused ? 'Воспроизвести' : 'Пауза');
    showControls();
  }

  function showError() {
    error.hidden = false;
    controls.hidden = true;
  }

  async function togglePlayback() {
    if (!video.paused) {
      video.pause();
      return;
    }
    try {
      await video.play();
    } catch (reason) {
      if (reason.name === 'AbortError') return;
      if (video.error) showError();
      else {
        controls.hidden = true;
        video.controls = true;
      }
    }
  }

  function skipBy(seconds) {
    if (seek.disabled) return;
    video.currentTime = Math.max(0, Math.min(video.currentTime + seconds, video.duration));
    showControls();
  }

  function updateSound() {
    const silent = video.muted || video.volume === 0;
    if (video.volume > 0) previousVolume = video.volume;
    player.classList.toggle('is-muted', silent);
    label(sound, silent ? 'Включить звук' : 'Выключить звук');
    volume.value = silent ? 0 : video.volume;
    const percent = Math.round(volume.value * 100) + '%';
    volume.style.setProperty('--progress', percent);
    volume.setAttribute('aria-valuetext', percent);
  }

  function toggleSound() {
    if (video.volume === 0) {
      video.volume = previousVolume;
      video.muted = false;
    } else {
      video.muted = !video.muted;
    }
  }

  async function toggleFullscreen() {
    if (document.fullscreenElement === player) {
      await document.exitFullscreen();
    } else if (document.fullscreenEnabled && player.requestFullscreen) {
      await player.requestFullscreen();
    } else {
      video.webkitEnterFullscreen();
    }
  }

  play.addEventListener('click', togglePlayback);
  video.addEventListener('click', () => {
    if (player.classList.contains('player-idle') && matchMedia('(pointer: coarse)').matches) {
      showControls();
      return;
    }
    togglePlayback();
  });
  video.addEventListener('play', updatePlayback);
  video.addEventListener('pause', updatePlayback);
  video.addEventListener('durationchange', updateDuration);
  video.addEventListener('timeupdate', updateTime);
  video.addEventListener('volumechange', updateSound);
  video.addEventListener('error', showError);
  seek.addEventListener('input', () => {
    video.currentTime = Number(seek.value);
    updateTime();
  });
  for (const skip of skips) {
    skip.title = skip.getAttribute('aria-label');
    skip.addEventListener('click', () => skipBy(Number(skip.dataset.skip)));
  }
  sound.addEventListener('click', toggleSound);
  volume.addEventListener('input', () => {
    video.volume = Number(volume.value);
    video.muted = false;
  });
  fullscreen.hidden = !document.fullscreenEnabled && !video.webkitEnterFullscreen;
  fullscreen.addEventListener('click', () => {
    toggleFullscreen().catch(() => {
      video.controls = true;
      controls.hidden = true;
    });
  });
  document.addEventListener('fullscreenchange', () => {
    label(fullscreen, document.fullscreenElement === player ? 'Выйти из полноэкранного режима' : 'На весь экран');
    showControls();
  });
  player.addEventListener('pointermove', showControls);
  player.addEventListener('focusin', showControls);
  player.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    showControls();
    if (event.code === 'KeyM') toggleSound();
    if (event.code === 'KeyF') fullscreen.click();
    if (event.target === volume) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      skipBy(event.key === 'ArrowRight' ? 5 : -5);
    }
    if (event.code === 'Space' && event.target.tagName !== 'BUTTON') {
      event.preventDefault();
      togglePlayback();
    }
  });

  updateDuration();
  updatePlayback();
  updateSound();
  video.controls = false;
  controls.hidden = false;
  if (video.error) showError();
})();
