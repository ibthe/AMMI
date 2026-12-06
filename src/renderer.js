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
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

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
  status.textContent = "Идёт обработка на компьютере. Большой проект может занять несколько минут.";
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
  } catch (error) {
    status.textContent = error.message || "Не удалось создать видео.";
  } finally {
    exportButton.innerHTML = "<span>✦</span> Создать видео";
    exportButton.disabled = state.images.length === 0;
  }
});

refresh();
