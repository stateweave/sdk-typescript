import { renderData } from "./data.js";
import { renderHillClimb } from "./hillclimb.js";

const app = document.querySelector<HTMLElement>("#app")!;
const tabs = { data: renderData, hillclimb: renderHillClimb } as const;
type Tab = keyof typeof tabs;

function route(): void {
  const hash = location.hash.slice(1);
  const tab: Tab = hash in tabs ? (hash as Tab) : "data";
  document.querySelectorAll<HTMLAnchorElement>("nav a").forEach((link) => link.setAttribute("aria-current", String(link.dataset.tab === tab)));
  app.replaceChildren();
  void tabs[tab](app);
}

addEventListener("hashchange", route);
route();
