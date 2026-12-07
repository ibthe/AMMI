const state = {
  images: [],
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
    $("progress-title").textContent = "Подготовка фотографий и аудио";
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
}

function appendUnique(target, selected) {
  const existing = new Set(target);
  const fresh = selected.filter((item) => !existing.has(item));
  target.push(...fresh);
  return fresh.length;
}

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
    exportButton.innerHTML = "<span>✦</span> Создать видео";
    exportButton.disabled = state.images.length === 0;
  }
});

refresh();
