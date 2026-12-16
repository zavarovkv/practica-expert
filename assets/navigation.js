const header = document.querySelector(".site-head");
const mobileMenu = header.querySelector(".mobile-menu");
const toggle = mobileMenu.querySelector("summary");
const sections = header.querySelector("nav");
const mobile = window.matchMedia("(max-width: 62rem)");
const background = document.querySelectorAll("body > :is(main, footer, .skip)");

function syncMenu() {
  const open = mobile.matches && mobileMenu.open;
  sections.inert = mobile.matches && !open;
  for (const element of background) element.inert = open;
  if (open) {
    // The header can be partly offscreen when the menu button is tapped.
    header.scrollIntoView({ block: "start", behavior: "instant" });
    sections.scrollTop = 0;
  }
}

function closeMenu() {
  if (!mobileMenu.open) return;
  mobileMenu.open = false;
  // Restore focus targets before following an in-page link.
  syncMenu();
}

// Only animate user interaction, never the first paint or a breakpoint change.
toggle.addEventListener("click", () => sections.classList.add("menu-overlay"));
mobileMenu.addEventListener("toggle", syncMenu);
mobile.addEventListener("change", () => {
  sections.classList.remove("menu-overlay");
  mobileMenu.open = false;
  syncMenu();
});
syncMenu();

document.addEventListener("click", event => {
  const link = event.target.closest('a[href^="#"]');
  if (!header.contains(event.target)) closeMenu();

  // Keep native links for deep links, modified clicks and script-free navigation.
  if (!link || event.defaultPrevented || event.button !== 0 ||
      event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const target = document.getElementById(link.hash.slice(1));
  if (!target) return;
  event.preventDefault();
  closeMenu();
  if (location.hash) history.replaceState(history.state, "", location.pathname + location.search);
  if (!target.hasAttribute("tabindex")) target.tabIndex = -1;
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: "start" });
});

header.addEventListener("focusout", event => {
  if (event.relatedTarget && !header.contains(event.relatedTarget)) closeMenu();
});

document.addEventListener("keydown", event => {
  if (event.key !== "Escape" || !mobileMenu.open || event.defaultPrevented || event.isComposing) return;
  event.preventDefault();
  closeMenu();
  toggle.focus({ preventScroll: true });
});
