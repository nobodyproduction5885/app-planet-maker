import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MapPreview } from "@/components/MapPreview";
import { defaultPlanetConfig } from "@/lib/worldgen/presets";

describe("MapPreview", () => {
  it("renders landmass labels on a stable high-contrast badge", () => {
    const { container } = render(<MapPreview config={defaultPlanetConfig} seed="mobile-labels" />);

    const map = screen.getByRole("img", { name: "Aetheryn map preview" });
    const labels = Array.from(map.querySelectorAll("text"));
    const backgrounds = Array.from(map.querySelectorAll('rect[data-map-label-background="true"]'));
    const seedText = container.querySelector(".map-preview-text");

    expect(labels.length).toBeGreaterThanOrEqual(2);
    expect(backgrounds).toHaveLength(labels.length);
    expect(seedText).toHaveStyle({ overflowWrap: "anywhere" });

    for (const label of labels) {
      expect(label).toHaveAttribute("font-size", "5.5");
      expect(label).toHaveAttribute("fill", "#ffffff");
    }

    for (const background of backgrounds) {
      expect(background).toHaveAttribute("fill", "#0f172a");
      expect(background).toHaveAttribute("opacity", "0.92");
    }
  });
});
