const form = document.getElementById("request");
const task = document.getElementById("task");
const result = document.getElementById("result");
const draft = document.getElementById("draft");
const feedback = document.getElementById("feedback");
const topic = document.getElementById("topic");

for (const link of document.querySelectorAll("[data-topic]")) {
  link.addEventListener("click", () => {
    topic.value = link.dataset.topic;
    result.hidden = true;
    form.hidden = false;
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

  const options = [topic, form.elements.people, form.elements.timing]
    .filter(field => field.value.trim())
    .map(field => field.labels[0].textContent + " — " + field.value.trim());
  const contact = [form.elements.person, form.elements.role, form.elements.company, form.elements.email]
    .map(field => field.value.trim()).filter(Boolean);
  draft.value = ["Заявка на корпоративное обучение", task.value.trim(),
    options.join("\n"), contact.join(", ")].filter(Boolean).join("\n\n");
  feedback.textContent = "";
  form.hidden = true;
  result.hidden = false;
  draft.focus();
});

document.getElementById("edit").addEventListener("click", () => {
  result.hidden = true;
  form.hidden = false;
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

document.getElementById("brief").hidden = false;
