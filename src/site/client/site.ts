// The public site's only script. Every page works without it; it adds focus handling to
// the mobile menu, closes the language menu on Escape or an outside click, and switches
// the news listing between grid and list.
import "./site.css";

document.documentElement.classList.add("js");

const toggle = document.getElementById("navToggle");
const close = document.getElementById("navClose");
const overlay = document.getElementById("navOverlay");
if (toggle && close && overlay) {
  const open = () => {
    overlay.classList.add("open");
    toggle.setAttribute("aria-expanded", "true");
    document.body.style.overflow = "hidden";
    close.focus();
  };
  const shut = () => {
    overlay.classList.remove("open");
    toggle.setAttribute("aria-expanded", "false");
    document.body.style.overflow = "";
    if (location.hash === "#navOverlay")
      history.replaceState(null, "", location.pathname + location.search);
    toggle.focus();
  };
  toggle.addEventListener("click", (e) => (e.preventDefault(), open()));
  close.addEventListener("click", (e) => (e.preventDefault(), shut()));
  document.addEventListener(
    "keydown",
    (e) => e.key === "Escape" && overlay.classList.contains("open") && shut(),
  );
}

for (const menu of document.querySelectorAll<HTMLDetailsElement>("details.lang-menu")) {
  document.addEventListener("click", (e) => {
    if (menu.open && !menu.contains(e.target as Node)) menu.open = false;
  });
  menu.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && menu.open) {
      menu.open = false;
      menu.querySelector("summary")?.focus();
    }
  });
}

const news = document.querySelector<HTMLElement>(".news[data-view]");
const buttons = document.querySelectorAll<HTMLButtonElement>(".view-toggle button[data-view]");
if (news && buttons.length) {
  const set = (view: string) => {
    news.dataset.view = view;
    for (const b of buttons) b.setAttribute("aria-pressed", String(b.dataset.view === view));
    try {
      localStorage.setItem("dp-news-view", view);
    } catch {}
  };
  for (const b of buttons) b.addEventListener("click", () => set(b.dataset.view!));
  try {
    if (localStorage.getItem("dp-news-view") === "list") set("list");
  } catch {}
}
