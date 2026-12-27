import type { PlanetConfig } from "../worldgen/schema";
import type { PmWorldMapSource } from "./pmworld";

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function continentColor(genre: string): string {
  if (genre.includes("Post-Apocalyptic")) {
    return "#a68a64";
  }
  if (genre.includes("Cyberpunk") || genre.includes("Sci-Fi") || genre.includes("Space")) {
    return "#64748b";
  }
  if (genre.includes("Horror") || genre.includes("Dark")) {
    return "#52644f";
  }

  return "#4d7c4b";
}

export function createPmWorldMapSvg(
  config: PlanetConfig,
  seed: string,
  model: PmWorldMapSource
): string {
  const worldName = config.name.trim() || "World";
  const title = `${worldName} map`;
  const description = `A stylized seeded map with ${model.continents.length} labeled landmasses, ${model.magicSites.length} magic sites, ${model.techHubs.length} technology hubs, and ${model.anomalies.length} anomalies.`;
  const fillColor = continentColor(config.genre);

  const continentMarkup = model.continents
    .map(
      (continent) => `  <g data-pmworld-id="continent-${escapeXml(continent.label.toLowerCase())}">
    <ellipse cx="${continent.x}" cy="${continent.y}" rx="${continent.radiusX}" ry="${continent.radiusY}" fill="${fillColor}" stroke="#d1fae5" stroke-width="0.35" opacity="0.92" />
    <rect x="${continent.x - 5}" y="${continent.y - 3.5}" width="10" height="7" rx="2" fill="#0f172a" opacity="0.92" />
    <text x="${continent.x}" y="${continent.y}" text-anchor="middle" dominant-baseline="middle" fill="#ffffff" font-size="5.5" font-weight="700">${escapeXml(continent.label)}</text>
  </g>`
    )
    .join("\n");

  const magicMarkup = model.magicSites
    .map(
      (site, index) =>
        `  <circle data-pmworld-id="magic-site-${index + 1}" cx="${site.x}" cy="${site.y}" r="2.4" fill="#67e8f9" stroke="#ecfeff" stroke-width="0.3" />`
    )
    .join("\n");

  const technologyMarkup = model.techHubs
    .map(
      (hub, index) =>
        `  <rect data-pmworld-id="technology-hub-${index + 1}" x="${hub.x - 2}" y="${hub.y - 2}" width="4" height="4" fill="#fb7185" stroke="#fff1f2" stroke-width="0.3" />`
    )
    .join("\n");

  const anomalyMarkup = model.anomalies
    .map(
      (anomaly, index) =>
        `  <polygon data-pmworld-id="anomaly-${index + 1}" points="${anomaly.x},${anomaly.y - 3} ${anomaly.x + 3},${anomaly.y + 3} ${anomaly.x - 3},${anomaly.y + 3}" fill="#c084fc" stroke="#f3e8ff" stroke-width="0.3" />`
    )
    .join("\n");

  const technologyGrid =
    config.techLevel > 7
      ? `  <defs>
    <pattern id="pmworld-grid" width="5" height="5" patternUnits="userSpaceOnUse">
      <path d="M 5 0 L 0 0 0 5" fill="none" stroke="#7dd3fc" stroke-width="0.12" opacity="0.35" />
    </pattern>
  </defs>
  <rect width="100" height="100" fill="url(#pmworld-grid)" />`
      : "";

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000" viewBox="0 0 100 100" role="img" aria-labelledby="pmworld-map-title pmworld-map-description" data-pmworld-format="1" data-seed="${escapeXml(seed)}">
  <title id="pmworld-map-title">${escapeXml(title)}</title>
  <desc id="pmworld-map-description">${escapeXml(description)}</desc>
  <metadata>{"format":"planet-maker-world-map","formatVersion":1,"seed":"${escapeXml(seed)}"}</metadata>
  <rect width="100" height="100" fill="#0f2742" />
${technologyGrid}
${continentMarkup}
${magicMarkup}
${technologyMarkup}
${anomalyMarkup}
</svg>
`;
}
