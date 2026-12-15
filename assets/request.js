const form = document.getElementById("request");
const task = document.getElementById("task");
const result = document.getElementById("result");
const draft = document.getElementById("draft");
const feedback = document.getElementById("feedback");
const topic = document.getElementById("topic");

function editDraft() {
  result.hidden = true;
  form.hidden = false;
  draft.value = "";
  feedback.textContent = "";
}

function formatDraft() {
  const { people, timing, person, role, company, email } = form.elements;
  const options = [topic, people, timing]
    .filter(field => field.value.trim())
    .map(field => {
      const value = field === topic ? topic.selectedOptions[0].label : field.value.trim();
      return field.labels[0].textContent + " — " + value;
    });
  const contact = [person, role, company, email].map(field => field.value.trim()).filter(Boolean);
  return ["Заявка на корпоративное обучение", task.value.trim(),
    options.join("\n"), contact.join(", ")].filter(Boolean).join("\n\n");
}

for (const link of document.querySelectorAll("[data-topic]")) {
  link.addEventListener("click", () => {
    topic.value = link.dataset.topic;
    editDraft();
  });
}

task.addEventListener("input", () => task.setCustomValidity(""));

form.addEventListener("submit", event => {
  event.preventDefault();
  if (!task.value.trim()) {
    task.setCustomValidity("Опишите задачу обучения.");
    task.reportValidity();
    return;
  }

  draft.value = formatDraft();
  form.hidden = true;
  result.hidden = false;
  draft.focus();
});

document.getElementById("edit").addEventListener("click", () => {
  editDraft();
  task.focus();
});

document.getElementById("copy").addEventListener("click", async () => {
  try {
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(draft.value);
    } else {
      // Some browsers only expose the Clipboard API over HTTPS.
      draft.select();
      if (!document.execCommand("copy")) throw new Error("Copy unavailable");
    }
    feedback.textContent = "Текст скопирован.";
  } catch {
    draft.focus();
    draft.select();
    feedback.textContent = "Текст выделен. Выберите «Копировать» или нажмите Ctrl+C либо ⌘C.";
  }
});

// Reveal collapsed optional fields before the browser focuses an invalid control.
form.addEventListener("invalid", event => {
  const extras = event.target.closest("details");
  if (extras) extras.open = true;
}, true);

document.getElementById("brief-fallback").hidden = true;
document.getElementById("brief").hidden = false;
