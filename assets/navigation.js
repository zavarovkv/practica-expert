// One set of links serves both the desktop dropdowns and mobile navigation.
const header = document.querySelector(".site-head");
const toggle = header.querySelector(".menu-toggle");
const sections = header.querySelector("nav");

function closeMenu() {
  toggle.setAttribute("aria-expanded", "false");
  for (const group of sections.querySelectorAll("details[open]")) group.open = false;
}

toggle.addEventListener("click", () => {
  if (toggle.getAttribute("aria-expanded") === "true") closeMenu();
  else toggle.setAttribute("aria-expanded", "true");
});

document.addEventListener("click", event => {
  if (!header.contains(event.target) || event.target.closest("a")) closeMenu();
});

header.addEventListener("focusout", event => {
  if (event.relatedTarget && !header.contains(event.relatedTarget)) closeMenu();
});

document.addEventListener("keydown", event => {
  if (event.key !== "Escape") return;
  const open = sections.querySelector("details[open]");
  if (open) {
    open.open = false;
    open.querySelector("summary").focus();
  } else if (toggle.getAttribute("aria-expanded") === "true") {
    closeMenu();
    toggle.focus();
  }
});

window.matchMedia("(max-width: 62rem)").addEventListener("change", closeMenu);
header.classList.add("enhanced");
