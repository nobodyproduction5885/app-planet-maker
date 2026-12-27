import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createMapPreviewModel } from "@/lib/worldgen/mapModel";
import { SpatialWorldEditor } from "@/components/SpatialWorldEditor";
import { defaultPlanetConfig } from "@/lib/worldgen/presets";
import { createEmptyWorldSpatial } from "@/lib/worldgen/schema";

describe("SpatialWorldEditor", () => {
  it("previews a deterministic scaffold without accepting it, then saves explicitly", () => {
    const onSpatialChange = vi.fn();
    render(
      <SpatialWorldEditor
        spatial={createEmptyWorldSpatial()}
        mapSource={createMapPreviewModel(defaultPlanetConfig, "spatial-editor")}
        onSpatialChange={onSpatialChange}
      />
    );

    expect(screen.getByRole("status")).toHaveTextContent(
      "No accepted spatial scaffold or entities yet."
    );
    expect(screen.getByRole("button", { name: "Save spatial changes" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Create deterministic scaffold" }));
    expect(screen.getByRole("group", { name: "Scaffold reset preview" })).toBeInTheDocument();
    expect(onSpatialChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Confirm scaffold draft" }));
    expect(screen.getByRole("button", { name: "Save spatial changes" })).toBeEnabled();
    expect(onSpatialChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Save spatial changes" }));
    expect(onSpatialChange).toHaveBeenCalledTimes(1);
    expect(onSpatialChange.mock.calls[0]?.[0].grid).toMatchObject({ width: 64, height: 64 });
  });

  it("reports loaded accepted spatial data after a prop update adds an entity", () => {
    const onSpatialChange = vi.fn();
    const source = createMapPreviewModel(defaultPlanetConfig, "spatial-status");
    const empty = createEmptyWorldSpatial();
    const view = render(
      <SpatialWorldEditor spatial={empty} mapSource={source} onSpatialChange={onSpatialChange} />
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      "No accepted spatial scaffold or entities yet."
    );

    const loaded = createEmptyWorldSpatial();
    loaded.settlements.push({
      id: "settlement-loaded",
      name: "Loaded settlement",
      position: { x: 10, y: 10 },
      scale: "town",
      tags: [],
      semanticKey: "loaded-settlement"
    });
    view.rerender(
      <SpatialWorldEditor spatial={loaded} mapSource={source} onSpatialChange={onSpatialChange} />
    );

    expect(screen.getByRole("status")).toHaveTextContent("Accepted spatial data is loaded.");
  });

  it("edits an entity with Unicode while keeping accepted spatial data unchanged until save", () => {
    const onSpatialChange = vi.fn();
    const source = createMapPreviewModel(defaultPlanetConfig, "spatial-unicode");
    const initial = createEmptyWorldSpatial();
    render(
      <SpatialWorldEditor spatial={initial} mapSource={source} onSpatialChange={onSpatialChange} />
    );
    fireEvent.click(screen.getByRole("button", { name: "Add settlement" }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "港町 – Łuna" } });

    expect(initial.settlements).toEqual([]);
    expect(onSpatialChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Save spatial changes" }));
    expect(onSpatialChange.mock.calls[0]?.[0].settlements[0]?.name).toBe("港町 – Łuna");
  });
});
