const state = { images: [], audio: null, format: "16:9" };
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
function refresh() {
  const count = state.images.length;
  const duration = Number($("duration").value);
  photoCount.textContent = `${count} ${count === 1 ? "фото" : "фото"}`;
  $("estimated-duration").textContent = formatTime(count * duration);
  $("duration-value").textContent = duration;
  exportButton.disabled = count === 0;
  photoList.replaceChildren();
  if (!count) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "Выбранные фотографии появятся здесь.";
    photoList.append(empty);
    return;
  }
  state.images.forEach((file) => {
    const img = document.createElement("img");
    img.className = "photo-thumb";
    img.src = `file://${file.replace(/\\/g, "/")}`;
    img.alt = file.split(/[\\/]/).pop();
    img.title = img.alt;
    photoList.append(img);
  });
}
$("add-photos").addEventListener("click", async () => {
  const selected = await window.ammi.selectImages();
  if (selected.length) {
    const existing = new Set(state.images);
    state.images.push(...selected.filter((item) => !existing.has(item)));
    status.textContent = `Добавлено фотографий: ${selected.length}.`;
    refresh();
  }
});
$("add-audio").addEventListener("click", async () => {
  const selected = await window.ammi.selectAudio();
  if (selected) {
    state.audio = selected;
    $("audio-name").textContent = selected.split(/[\\/]/).pop();
    $("remove-audio").hidden = false;
  }
});
$("remove-audio").addEventListener("click", () => {
  state.audio = null;
  $("audio-name").textContent = "Музыка не выбрана";
  $("remove-audio").hidden = true;
});
document.querySelectorAll(".format-option").forEach((button) => {
  button.addEventListener("click", () => {
    state.format = button.dataset.format;
    document.querySelectorAll(".format-option").forEach((item) => item.classList.toggle("selected", item === button));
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
      audio: state.audio,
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
