const state = {
  images: [],
  videos: [],
  analysis: [],
  montagePlan: null,
  voice: [],
  music: [],
  musicMode: "sequence",
  format: "16:9"
};
const $ = (id) => document.getElementById(id);
const photoCount = $("photo-count");
const photoList = $("photo-list");
const exportButton = $("export");
const status = $("status");

function formatTime(seconds) {
  if (!Number.isFinite(seconds)) return "--:--";
  const safeSeconds = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const remainder = safeSeconds % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
  }
  return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

function updateExportProgress(progress) {
  const panel = $("progress-panel");
  const fill = $("progress-fill");
  const bar = $("progress-bar");
  panel.hidden = false;

  if (progress.stage === "waiting") {
    $("progress-title").textContent = "Ожидание выбора места сохранения";
    $("progress-percent").textContent = "…";
    $("progress-time").textContent = "Экспорт ещё не начался";
    $("progress-eta").textContent = "Сначала выберите, куда сохранить видео";
    $("progress-elapsed").textContent = "";
    $("progress-speed").textContent = "";
    fill.classList.add("indeterminate");
    fill.style.width = "35%";
    bar.setAttribute("aria-valuenow", "0");
    return;
  }

  if (progress.stage === "preparing") {
    $("progress-title").textContent = "Подготовка материалов к монтажу";
    $("progress-percent").textContent = "…";
    $("progress-time").textContent = "Подготавливаем материалы к обработке";
    $("progress-eta").textContent = "Расчёт времени начнётся после запуска кодирования";
    $("progress-elapsed").textContent = "";
    $("progress-speed").textContent = "";
    fill.classList.add("indeterminate");
    fill.style.width = "35%";
    bar.setAttribute("aria-valuenow", "0");
    return;
  }

  if (progress.stage === "analysis") {
    const percent = Number.isFinite(progress.percent) ? Math.max(0, Math.min(100, progress.percent)) : null;
    fill.classList.toggle("indeterminate", percent === null);
    fill.style.width = percent === null ? "35%" : `${percent}%`;
    if (percent !== null) bar.setAttribute("aria-valuenow", String(percent));
    $("progress-title").textContent = "Анализ исходных видеозаписей";
    $("progress-percent").textContent = percent === null ? `${progress.currentIndex || 0}/${progress.totalFiles}` : `${percent}%`;
    $("progress-time").textContent = progress.currentFile || "Подготовка анализа";
    $("progress-eta").textContent = "Определяем смены сцен, чёрные кадры и зависания изображения";
    $("progress-elapsed").textContent = progress.currentIndex ? `Файл ${progress.currentIndex} из ${progress.totalFiles}` : "";
    $("progress-speed").textContent = "Локальная обработка";
    return;
  }

  if (progress.stage === "analysis-completed") {
    fill.classList.remove("indeterminate");
    fill.style.width = "100%";
    $("progress-title").textContent = "Анализ исходников завершён";
    $("progress-percent").textContent = "100%";
    $("progress-time").textContent = `Проверено файлов: ${progress.totalFiles}`;
    $("progress-eta").textContent = "Результаты анализа показаны в списке материалов";
    $("progress-elapsed").textContent = "";
    $("progress-speed").textContent = "";
    return;
  }

  if (progress.stage === "encoding") {
    const percent = Math.max(0, Math.min(99, Number(progress.percent) || 0));
    fill.classList.remove("indeterminate");
    fill.style.width = `${percent}%`;
    bar.setAttribute("aria-valuenow", String(Math.round(percent)));
    $("progress-title").textContent = "Создание видео";
    $("progress-percent").textContent = `${Math.floor(percent)}%`;
    $("progress-time").textContent =
      `Готово ${formatTime(progress.processedSeconds)} из ${formatTime(progress.totalSeconds)}`;
    $("progress-elapsed").textContent = `Прошло: ${formatTime(progress.elapsedSeconds)}`;
    $("progress-speed").textContent = Number.isFinite(progress.speed) && progress.speed > 0
      ? `Скорость: ${progress.speed.toFixed(1)}×`
      : "Скорость: рассчитывается";
    $("progress-eta").textContent = Number.isFinite(progress.remainingSeconds)
      ? `Осталось примерно ${formatTime(progress.remainingSeconds)}`
      : "Осталось: рассчитываем…";
    return;
  }

  if (progress.stage === "completed") {
    fill.classList.remove("indeterminate");
    fill.style.width = "100%";
    bar.setAttribute("aria-valuenow", "100");
    $("progress-title").textContent = "Видео успешно создано";
    $("progress-percent").textContent = "100%";
    $("progress-time").textContent = `Готово ${formatTime(progress.totalSeconds)} из ${formatTime(progress.totalSeconds)}`;
    $("progress-elapsed").textContent = `Время обработки: ${formatTime(progress.elapsedSeconds)}`;
    $("progress-speed").textContent = "Файл готов к просмотру";
    $("progress-eta").textContent = "Обработка завершена";
    return;
  }

  if (progress.stage === "cancelled") {
    fill.classList.remove("indeterminate");
    panel.hidden = true;
    return;
  }

  if (progress.stage === "error") {
    fill.classList.remove("indeterminate");
    $("progress-title").textContent = "Не удалось завершить обработку";
    $("progress-eta").textContent = "Проверьте сообщение об ошибке ниже";
    $("progress-speed").textContent = "";
  }
}

window.ammi.onExportProgress(updateExportProgress);

function fileName(filePath) {
  return filePath.split(/[\\/]/).pop();
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return "размер неизвестен";
  const units = ["Б", "КБ", "МБ", "ГБ"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1; }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

function renderVideos() {
  const list = $("video-list");
  list.replaceChildren();
  if (!state.videos.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "Исходные видеозаписи ещё не добавлены.";
    list.append(empty);
  } else {
    state.videos.forEach((file) => {
      const row = document.createElement("div");
      row.className = "video-row";
      const name = document.createElement("strong");
      name.textContent = file.split(/[\\/]/).pop();
      name.title = file;
      const remove = document.createElement("button");
      remove.className = "track-action remove-track";
      remove.type = "button";
      remove.textContent = "×";
      remove.title = "Удалить видео";
      remove.addEventListener("click", () => {
        state.videos = state.videos.filter((item) => item !== file);
        state.analysis = state.analysis.filter((item) => item.path !== file);
        state.montagePlan = null;
        renderMontagePlan();
        renderVideos();
        renderAnalysis();
      });
      row.append(name, remove);
      list.append(row);
    });
  }
  $("analyze-videos").disabled = state.videos.length === 0;
  $("create-montage-plan").disabled = !state.analysis.some((item) => !item.error);
  $("render-montage").disabled = !state.montagePlan || state.montagePlan.shotCount === 0;
}

function renderAnalysis() {
  const container = $("analysis-results");
  container.replaceChildren();
  state.analysis.forEach((item) => {
    const card = document.createElement("article");
    card.className = "analysis-card";
    const heading = document.createElement("strong");
    heading.textContent = item.name;
    card.append(heading);
    if (item.error) {
      const error = document.createElement("p");
      error.textContent = "Ошибка анализа: " + item.error;
      card.append(error);
    } else {
      const duration = formatTime(item.durationSeconds || 0);
      const details = document.createElement("p");
      details.textContent = `${item.width}×${item.height} · ${item.frameRate || "—"} FPS · ${duration} · ${formatBytes(item.sizeBytes)}`;
      const scene = document.createElement("p");
      const blackCount = Array.isArray(item.blackSegments) ? item.blackSegments.length : 0;
      const freezeCount = Array.isArray(item.freezeSegments) ? item.freezeSegments.length : 0;
      scene.textContent = `Смен сцен: ${item.detectedSceneChanges} · чёрных фрагментов: ${blackCount} · возможных зависаний: ${freezeCount}. Это технический контроль, а не распознавание содержания.`;
      card.append(details, scene);
    }
    container.append(card);
  });
}

function renderMontagePlan() {
  const container = $("montage-plan");
  container.replaceChildren();
  const plan = state.montagePlan;
  $("render-montage").disabled = !plan || plan.shotCount === 0;
  if (!plan) return;

  const summary = document.createElement("article");
  summary.className = "analysis-card";
  const heading = document.createElement("strong");
  heading.textContent = `Черновой план: ${plan.shotCount} сцен · ${formatTime(plan.totalDurationSeconds)}`;
  const note = document.createElement("p");
  note.textContent = `Сцены проверены технически: проблемных фрагментов с низкой оценкой — ${plan.lowQualityShots || 0}. Чёрные кадры и зависания отмечаются, но материал пока не удаляется автоматически. Смысл происходящего AMMI ещё не распознаёт.`;
  summary.append(heading, note);
  container.append(summary);

  plan.shots.forEach((shot) => {
    const row = document.createElement("article");
    row.className = "analysis-card";
    const title = document.createElement("strong");
    title.textContent = `${String(shot.sceneIndex).padStart(2, "0")} · ${shot.sourceName}`;
    const details = document.createElement("p");
    const quality = Number.isFinite(shot.qualityScore) ? ` · техническая оценка ${shot.qualityScore}/100` : "";
    const flags = Array.isArray(shot.qualityFlags) && shot.qualityFlags.length ? ` · обнаружено: ${shot.qualityFlags.join(", ")}` : "";
    details.textContent = `Исходник ${formatTime(shot.sourceStart)}–${formatTime(shot.sourceEnd)} · длительность ${shot.durationSeconds.toFixed(2)} с · позиция в фильме ${formatTime(shot.timelineStart)}${quality}${flags}${shot.reviewFlag ? " · требует проверки: " + shot.reviewFlag : ""}`;
    row.append(title, details);
    container.append(row);
  });

  const skipped = plan.sources.filter((source) => source.status !== "included");
  skipped.forEach((source) => {
    const warning = document.createElement("p");
    warning.className = "empty-state";
    warning.textContent = `Источник пропущен: ${source.name}. ${source.error || ""}`;
    container.append(warning);
  });
}

function renderTrackList(containerId, files, kind) {
  const container = $(containerId);
  container.replaceChildren();
  if (!files.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = kind === "voice"
      ? "Голосовые файлы не добавлены."
      : "Музыкальные файлы не добавлены.";
    container.append(empty);
    return;
  }

  files.forEach((filePath, index) => {
    const row = document.createElement("div");
    row.className = "track-row";

    const number = document.createElement("span");
    number.className = "track-number";
    number.textContent = String(index + 1).padStart(2, "0");

    const name = document.createElement("span");
    name.className = "track-name";
    name.textContent = fileName(filePath);
    name.title = filePath;

    const actions = document.createElement("div");
    actions.className = "track-actions";

    const up = document.createElement("button");
    up.type = "button";
    up.className = "track-action";
    up.textContent = "↑";
    up.title = "Переместить выше";
    up.setAttribute("aria-label", "Переместить выше");
    up.disabled = index === 0;
    up.addEventListener("click", () => moveTrack(kind, index, -1));

    const down = document.createElement("button");
    down.type = "button";
    down.className = "track-action";
    down.textContent = "↓";
    down.title = "Переместить ниже";
    down.setAttribute("aria-label", "Переместить ниже");
    down.disabled = index === files.length - 1;
    down.addEventListener("click", () => moveTrack(kind, index, 1));

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "track-action remove-track";
    remove.textContent = "×";
    remove.title = "Удалить файл";
    remove.setAttribute("aria-label", "Удалить файл");
    remove.addEventListener("click", () => {
      state[kind].splice(index, 1);
      renderAudio();
    });

    actions.append(up, down, remove);
    row.append(number, name, actions);
    container.append(row);
  });
}

function moveTrack(kind, index, offset) {
  const targetIndex = index + offset;
  const files = state[kind];
  if (targetIndex < 0 || targetIndex >= files.length) return;
  [files[index], files[targetIndex]] = [files[targetIndex], files[index]];
  renderAudio();
}

function renderAudio() {
  renderTrackList("voice-list", state.voice, "voice");
  renderTrackList("music-list", state.music, "music");
  document.querySelectorAll("[data-music-mode]").forEach((button) => {
    button.classList.toggle("selected", button.dataset.musicMode === state.musicMode);
  });
  $("music-mode-description").textContent = state.musicMode === "sequence"
    ? "Следующий файл начнётся после окончания предыдущего."
    : "Все музыкальные файлы начнут играть одновременно.";
}

function refresh() {
  const count = state.images.length;
  const duration = Number($("duration").value);
  photoCount.textContent = `${count} фото`;
  $("estimated-duration").textContent = formatTime(count * duration);
  $("duration-value").textContent = duration;
  exportButton.disabled = count === 0;
  photoList.replaceChildren();

  if (!count) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "Выбранные фотографии появятся здесь.";
    photoList.append(empty);
  } else {
    state.images.forEach((file) => {
      const img = document.createElement("img");
      img.className = "photo-thumb";
      img.src = `file://${file.replace(/\\/g, "/")}`;
      img.alt = fileName(file);
      img.title = img.alt;
      photoList.append(img);
    });
  }
  renderAudio();
  renderVideos();
}

function appendUnique(target, selected) {
  const existing = new Set(target);
  const fresh = selected.filter((item) => !existing.has(item));
  target.push(...fresh);
  return fresh.length;
}

$("add-videos").addEventListener("click", async () => {
  try {
    const selected = await window.ammi.selectVideos();
    if (selected.length) {
      const added = appendUnique(state.videos, selected);
      state.analysis = [];
      state.montagePlan = null;
      renderMontagePlan();
      status.textContent = added ? `Добавлено исходных видео: ${added}.` : "Эти видео уже добавлены.";
      renderVideos();
      renderAnalysis();
    }
  } catch (error) {
    status.textContent = error.message || "Не удалось добавить видеозаписи.";
  }
});

$("analyze-videos").addEventListener("click", async () => {
  const button = $("analyze-videos");
  button.disabled = true;
  button.textContent = "Идёт анализ…";
  state.analysis = [];
  renderAnalysis();
  updateExportProgress({ stage: "analysis", currentIndex: 0, totalFiles: state.videos.length });
  try {
    state.analysis = await window.ammi.analyzeVideos(state.videos);
    state.montagePlan = null;
    renderAnalysis();
    renderMontagePlan();
    $("create-montage-plan").disabled = !state.analysis.some((item) => !item.error);
    const failed = state.analysis.filter((item) => item.error).length;
    status.textContent = failed
      ? `Анализ завершён. Не удалось обработать файлов: ${failed}.`
      : `Анализ завершён: проверено файлов ${state.analysis.length}.`;
  } catch (error) {
    status.textContent = error.message || "Не удалось проанализировать материалы.";
  } finally {
    button.disabled = state.videos.length === 0;
    button.textContent = "Проанализировать материалы";
  }
});

$("create-montage-plan").addEventListener("click", async () => {
  const button = $("create-montage-plan");
  button.disabled = true;
  button.textContent = "Строим план…";
  try {
    state.montagePlan = await window.ammi.buildMontagePlan(state.analysis);
    renderMontagePlan();
    status.textContent = `План сформирован: ${state.montagePlan.shotCount} сцен, ${formatTime(state.montagePlan.totalDurationSeconds)}. Весь материал сохранён.`;
  } catch (error) {
    status.textContent = error.message || "Не удалось сформировать монтажный план.";
  } finally {
    button.textContent = "Сформировать монтажный план";
    button.disabled = !state.analysis.some((item) => !item.error);
  }
});

$("render-montage").addEventListener("click", async () => {
  const button = $("render-montage");
  if (!state.montagePlan || !state.montagePlan.shotCount) return;
  button.disabled = true;
  button.textContent = "Создаём MP4…";
  updateExportProgress({ stage: "waiting" });
  status.textContent = "Выберите место сохранения автоматического видеомонтажа.";
  try {
    const result = await window.ammi.renderMontage(state.analysis, state.format);
    status.textContent = result.canceled
      ? "Экспорт видеомонтажа отменён."
      : `Видеомонтаж сохранён: ${result.filePath}`;
    if (result.canceled) updateExportProgress({ stage: "cancelled" });
  } catch (error) {
    updateExportProgress({ stage: "error" });
    status.textContent = error.message || "Не удалось создать видеомонтаж.";
  } finally {
    button.textContent = "Создать видеомонтаж MP4";
    button.disabled = !state.montagePlan || state.montagePlan.shotCount === 0;
  }
});

$("add-photos").addEventListener("click", async () => {
  try {
    const selected = await window.ammi.selectImages();
    if (selected.length) {
      const added = appendUnique(state.images, selected);
      status.textContent = `Добавлено фотографий: ${added}.`;
      refresh();
    }
  } catch (error) {
    status.textContent = error.message || "Не удалось добавить фотографии.";
  }
});

$("add-voice").addEventListener("click", async () => {
  try {
    const selected = await window.ammi.selectVoice();
    if (selected.length) {
      const added = appendUnique(state.voice, selected);
      status.textContent = added ? `Добавлено файлов голоса: ${added}.` : "Эти файлы уже добавлены.";
      renderAudio();
    }
  } catch (error) {
    status.textContent = error.message || "Не удалось добавить голосовые файлы.";
  }
});

$("add-music").addEventListener("click", async () => {
  try {
    const selected = await window.ammi.selectMusic();
    if (selected.length) {
      const added = appendUnique(state.music, selected);
      status.textContent = added ? `Добавлено музыкальных файлов: ${added}.` : "Эти файлы уже добавлены.";
      renderAudio();
    }
  } catch (error) {
    status.textContent = error.message || "Не удалось добавить музыку.";
  }
});

document.querySelectorAll("[data-music-mode]").forEach((button) => {
  button.addEventListener("click", () => {
    state.musicMode = button.dataset.musicMode;
    renderAudio();
  });
});

document.querySelectorAll(".format-option").forEach((button) => {
  button.addEventListener("click", () => {
    state.format = button.dataset.format;
    document.querySelectorAll(".format-option").forEach((item) => {
      item.classList.toggle("selected", item === button);
    });
  });
});

$("duration").addEventListener("input", refresh);

exportButton.addEventListener("click", async () => {
  exportButton.disabled = true;
  exportButton.textContent = "Создаём видео…";
  updateExportProgress({ stage: "waiting" });
  status.textContent = "Выберите место сохранения видео, затем начнётся обработка.";
  try {
    const result = await window.ammi.exportVideo({
      images: state.images,
      voiceFiles: state.voice,
      musicFiles: state.music,
      musicMode: state.musicMode,
      secondsPerPhoto: Number($("duration").value),
      format: state.format
    });
    status.textContent = result.canceled ? "Экспорт отменён." : `Видео сохранено: ${result.filePath}`;
    if (result.canceled) updateExportProgress({ stage: "cancelled" });
  } catch (error) {
    updateExportProgress({ stage: "error" });
    status.textContent = error.message || "Не удалось создать видео.";
  } finally {
    exportButton.innerHTML = "<span>✦</span> Создать фото-слайдшоу";
    exportButton.disabled = state.images.length === 0;
  }
});

refresh();
