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
  const link = event.target.closest('a[href^="#"]');
  if (!header.contains(event.target) || link) closeMenu();

  // Keep native links for deep links, modified clicks and script-free navigation.
  if (!link || event.defaultPrevented || event.button !== 0 ||
      event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const target = document.getElementById(link.hash.slice(1));
  if (!target) return;
  event.preventDefault();
  if (location.hash) history.replaceState(history.state, "", location.pathname + location.search);
  if (!target.hasAttribute("tabindex")) target.tabIndex = -1;
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: "start" });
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
