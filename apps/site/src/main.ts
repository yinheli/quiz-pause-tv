const navToggle = document.querySelector<HTMLButtonElement>(".nav-toggle");
const siteNav = document.querySelector<HTMLElement>("#site-nav");

if (navToggle && siteNav) {
  navToggle.addEventListener("click", () => {
    const open = navToggle.getAttribute("aria-expanded") === "true";
    navToggle.setAttribute("aria-expanded", String(!open));
    siteNav.classList.toggle("is-open", !open);
  });
  for (const link of siteNav.querySelectorAll<HTMLAnchorElement>("a")) {
    link.addEventListener("click", () => {
      navToggle.setAttribute("aria-expanded", "false");
      siteNav.classList.remove("is-open");
    });
  }
}

const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-mode-tab]"));
const panels = Array.from(document.querySelectorAll<HTMLElement>(".mock-panel"));

function selectMode(mode: string): void {
  for (const tab of tabs) {
    const selected = tab.dataset.modeTab === mode;
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
  }
  for (const panel of panels) {
    panel.hidden = panel.id !== `mock-${mode}`;
  }
}

for (const tab of tabs) {
  tab.addEventListener("click", () => {
    selectMode(tab.dataset.modeTab ?? "challenge");
  });
  tab.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const index = tabs.indexOf(tab);
    const offset = event.key === "ArrowRight" ? 1 : -1;
    const next = tabs[(index + offset + tabs.length) % tabs.length];
    if (!next) return;
    selectMode(next.dataset.modeTab ?? "challenge");
    next.focus();
  });
}

const year = document.querySelector<HTMLElement>("#year");
if (year) year.textContent = String(new Date().getFullYear());
