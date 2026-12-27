"use client";

import { useId } from "react";
import { createMapPreviewModel } from "../lib/worldgen/mapModel";
import type { PlanetConfig } from "../lib/worldgen/schema";

type Props = {
  config: PlanetConfig;
  seed: string;
};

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

export function MapPreview({ config, seed }: Props) {
  const reactId = useId().replaceAll(":", "");
  const titleId = `map-title-${reactId}`;
  const descriptionId = `map-description-${reactId}`;
  const patternId = `map-grid-${reactId}`;
  const model = createMapPreviewModel(config, seed);
  const fillColor = continentColor(config.genre);

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h2 className="card-title">World Map</h2>
          <p className="card-subtitle">
            Seeded visual aid for {config.name || "your world"}; not a geophysical simulation.
          </p>
        </div>
      </div>

      <div className="map-preview-container">
        <svg
          width="100%"
          height="240"
          viewBox="0 0 100 100"
          className="map-preview-svg"
          role="img"
          aria-labelledby={titleId}
          aria-describedby={descriptionId}
        >
          <title id={titleId}>{`${config.name || "World"} map preview`}</title>
          <desc id={descriptionId}>
            A stylized seeded map with {model.continents.length} labeled landmasses,{" "}
            {model.magicSites.length} magic sites, {model.techHubs.length} technology hubs, and{" "}
            {model.anomalies.length} anomalies.
          </desc>

          <defs>
            <pattern id={patternId} width="5" height="5" patternUnits="userSpaceOnUse">
              <path
                d="M 5 0 L 0 0 0 5"
                fill="none"
                stroke="#7dd3fc"
                strokeWidth="0.12"
                opacity="0.35"
              />
            </pattern>
          </defs>

          <rect width="100" height="100" fill="#0f2742" />

          {model.continents.map((continent) => (
            <g key={continent.label}>
              <ellipse
                cx={continent.x}
                cy={continent.y}
                rx={continent.radiusX}
                ry={continent.radiusY}
                fill={fillColor}
                stroke="#d1fae5"
                strokeWidth="0.35"
                opacity="0.92"
              />
              <rect
                data-map-label-background="true"
                x={continent.x - 5}
                y={continent.y - 3.5}
                width="10"
                height="7"
                rx="2"
                fill="#0f172a"
                opacity="0.92"
              />
              <text
                x={continent.x}
                y={continent.y}
                textAnchor="middle"
                dominantBaseline="middle"
                fill="#ffffff"
                fontSize="5.5"
                fontWeight="700"
              >
                {continent.label}
              </text>
            </g>
          ))}

          {model.magicSites.map((site, index) => (
            <circle
              key={`magic-${index}`}
              cx={site.x}
              cy={site.y}
              r="2.4"
              fill="#67e8f9"
              stroke="#ecfeff"
              strokeWidth="0.3"
            />
          ))}

          {model.techHubs.map((hub, index) => (
            <rect
              key={`technology-${index}`}
              x={hub.x - 2}
              y={hub.y - 2}
              width="4"
              height="4"
              fill="#fb7185"
              stroke="#fff1f2"
              strokeWidth="0.3"
            />
          ))}

          {model.anomalies.map((anomaly, index) => (
            <polygon
              key={`anomaly-${index}`}
              points={`${anomaly.x},${anomaly.y - 3} ${anomaly.x + 3},${anomaly.y + 3} ${anomaly.x - 3},${anomaly.y + 3}`}
              fill="#c084fc"
              stroke="#f3e8ff"
              strokeWidth="0.3"
            />
          ))}

          {config.techLevel > 7 && <rect width="100" height="100" fill={`url(#${patternId})`} />}
        </svg>

        <div className="map-preview-section">
          <p className="map-preview-text" style={{ overflowWrap: "anywhere" }}>
            <strong>Seed:</strong> {seed}
          </p>
          <ul className="map-preview-list">
            <li>
              <strong>Landmasses:</strong> {model.continents.length} labeled regions
            </li>
            <li>
              <strong>Magic sites:</strong> {model.magicSites.length}
            </li>
            <li>
              <strong>Technology hubs:</strong> {model.techHubs.length}
            </li>
            <li>
              <strong>Anomalies:</strong> {model.anomalies.length}
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}
