// The menu and its nested disclosures open without JavaScript.
const header = document.querySelector(".site-head");
const mobileMenu = header.querySelector(".mobile-menu");
const sections = header.querySelector("nav");

function closeGroups() {
  for (const group of sections.querySelectorAll("details[open]")) group.open = false;
}

function closeMenu() {
  mobileMenu.open = false;
  closeGroups();
}

mobileMenu.addEventListener("toggle", () => {
  if (!mobileMenu.open) closeGroups();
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
  } else if (mobileMenu.open) {
    closeMenu();
    mobileMenu.querySelector("summary").focus();
  }
});

window.matchMedia("(max-width: 62rem)").addEventListener("change", closeMenu);
