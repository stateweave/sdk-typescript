/// <reference types="vite/client" />
export function html(markup: string): DocumentFragment {
  const template = document.createElement("template");
  template.innerHTML = markup.trim();
  return template.content;
}

export function escape(value: unknown): string {
  return String(value).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

export function compact(value: number): string {
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

export function asset(path: string): string {
  return `${import.meta.env.BASE_URL}${path}`;
}

export interface Series {
  name: string;
  slot: 1 | 2;
  points: Array<[number, number]>;
  dashed?: boolean;
}

export interface LineChartOptions {
  label: string;
  xLabel: string;
  yFormat: (value: number) => string;
  xFormat?: (value: number) => string;
  markers?: Array<{ x: number; y: number; tone: "kept" | "reverted"; note: string }>;
  yMin?: number;
  yMax?: number;
}

export function lineChart(series: Series[], options: LineChartOptions): HTMLElement {
  const width = 720;
  const height = 260;
  const pad = { top: 16, right: 112, bottom: 36, left: 56 };
  const all = series.flatMap((s) => s.points);
  const xMax = Math.max(1, ...all.map(([x]) => x));
  const yMin = options.yMin ?? 0;
  const yMax = options.yMax ?? Math.max(1, ...all.map(([, y]) => y)) * 1.08;
  const xs = (x: number) => pad.left + (x / xMax) * (width - pad.left - pad.right);
  const ys = (y: number) => height - pad.bottom - ((y - yMin) / (yMax - yMin)) * (height - pad.top - pad.bottom);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => yMin + t * (yMax - yMin));
  const xFormat = options.xFormat ?? ((value: number) => String(Math.round(value)));
  const path = (points: Array<[number, number]>) => points.map(([x, y], i) => `${i ? "L" : "M"}${xs(x).toFixed(1)},${ys(y).toFixed(1)}`).join("");
  const ends = series.map((s) => ({ s, y: ys(s.points.at(-1)?.[1] ?? 0) })).sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 16);

  const figure = document.createElement("figure");
  figure.className = "chart";
  figure.innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${escape(options.label)}">
      ${ticks.map((t) => `<line class="grid" x1="${pad.left}" x2="${width - pad.right}" y1="${ys(t)}" y2="${ys(t)}"/><text class="tick" x="${pad.left - 8}" y="${ys(t) + 4}" text-anchor="end">${escape(options.yFormat(t))}</text>`).join("")}
      <line class="axis" x1="${pad.left}" x2="${width - pad.right}" y1="${height - pad.bottom}" y2="${height - pad.bottom}"/>
      <text class="tick" x="${pad.left}" y="${height - 12}">${escape(xFormat(0))}</text>
      <text class="tick" x="${width - pad.right}" y="${height - 12}" text-anchor="end">${escape(xFormat(xMax))}</text>
      <text class="tick" x="${(pad.left + width - pad.right) / 2}" y="${height - 12}" text-anchor="middle">${escape(options.xLabel)}</text>
      ${series.map((s) => `<path class="line s${s.slot}${s.dashed ? " dashed" : ""}" d="${path(s.points)}"/>`).join("")}
      ${ends.map(({ s, y }) => `<text class="end-label" x="${width - pad.right + 8}" y="${y + 4}"><tspan class="swatch s${s.slot}">■</tspan> ${escape(s.name)}</text>`).join("")}
      ${(options.markers ?? []).map((m) => `<circle class="marker ${m.tone}" cx="${xs(m.x)}" cy="${ys(m.y)}" r="5"><title>${escape(m.note)}</title></circle>`).join("")}
      <line class="crosshair" y1="${pad.top}" y2="${height - pad.bottom}" visibility="hidden"/>
      <rect class="hit" x="${pad.left}" y="${pad.top}" width="${width - pad.left - pad.right}" height="${height - pad.top - pad.bottom}"/>
    </svg>
    <div class="tooltip" hidden></div>`;

  const svg = figure.querySelector("svg")!;
  const crosshair = figure.querySelector<SVGLineElement>(".crosshair")!;
  const tooltip = figure.querySelector<HTMLElement>(".tooltip")!;
  const hit = figure.querySelector<SVGRectElement>(".hit")!;
  const xsAll = [...new Set(all.map(([x]) => x))].sort((a, b) => a - b);
  hit.addEventListener("pointermove", (event) => {
    const box = svg.getBoundingClientRect();
    const px = ((event.clientX - box.left) / box.width) * width;
    const x = xsAll.reduce((best, value) => (Math.abs(xs(value) - px) < Math.abs(xs(best) - px) ? value : best), xsAll[0]);
    crosshair.setAttribute("x1", String(xs(x)));
    crosshair.setAttribute("x2", String(xs(x)));
    crosshair.setAttribute("visibility", "visible");
    const rows = series.map((s) => {
      const point = s.points.reduce((best, p) => (Math.abs(p[0] - x) < Math.abs(best[0] - x) ? p : best), s.points[0]);
      return `<div><span class="swatch s${s.slot}">■</span> ${escape(s.name)} <b>${escape(options.yFormat(point[1]))}</b></div>`;
    });
    const marker = options.markers?.find((m) => m.x === x);
    tooltip.innerHTML = `<div class="tip-head">${escape(options.xLabel)} ${escape(xFormat(x))}</div>${rows.join("")}${marker ? `<div class="tip-note">${escape(marker.note)}</div>` : ""}`;
    tooltip.hidden = false;
    const left = (xs(x) / width) * box.width;
    tooltip.style.left = `${Math.min(left + 12, box.width - 220)}px`;
  });
  hit.addEventListener("pointerleave", () => {
    crosshair.setAttribute("visibility", "hidden");
    tooltip.hidden = true;
  });
  return figure;
}
