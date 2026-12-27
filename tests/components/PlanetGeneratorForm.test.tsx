import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { PlanetGeneratorForm } from "@/components/PlanetGeneratorForm";
import type { PlanetConfig } from "@/lib/worldgen/schema";

describe("PlanetGeneratorForm", () => {
  const mockConfig: PlanetConfig = {
    name: "Test Planet",
    genre: "High Fantasy",
    tone: "Epic",
    magicLevel: 5,
    techLevel: 3,
    weirdness: 4,
    themes: "Test themes",
    constraints: "Test constraints"
  };

  const mockOnChange = vi.fn();
  const mockOnGenerate = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should render all form fields", () => {
    render(
      <PlanetGeneratorForm
        config={mockConfig}
        onChange={mockOnChange}
        onGenerate={mockOnGenerate}
      />
    );

    expect(screen.getByLabelText("Planet name")).toBeInTheDocument();
    expect(screen.getByLabelText("Genre")).toBeInTheDocument();
    expect(screen.getByLabelText("Tone")).toBeInTheDocument();
    expect(screen.getByLabelText("Magic level")).toBeInTheDocument();
    expect(screen.getByLabelText("Technology level")).toBeInTheDocument();
    expect(screen.getByLabelText("Weirdness / strangeness")).toBeInTheDocument();
    expect(screen.getByLabelText("Key themes")).toBeInTheDocument();
    expect(screen.getByLabelText("Notes & constraints")).toBeInTheDocument();
  });

  it("should call onChange when name input changes", () => {
    render(
      <PlanetGeneratorForm
        config={mockConfig}
        onChange={mockOnChange}
        onGenerate={mockOnGenerate}
      />
    );

    const nameInput = screen.getByLabelText("Planet name");
    fireEvent.change(nameInput, { target: { value: "New Planet Name" } });

    expect(mockOnChange).toHaveBeenCalledWith({
      ...mockConfig,
      name: "New Planet Name"
    });
  });

  it("should call onChange when genre select changes", () => {
    render(
      <PlanetGeneratorForm
        config={mockConfig}
        onChange={mockOnChange}
        onGenerate={mockOnGenerate}
      />
    );

    const genreSelect = screen.getByLabelText("Genre");
    fireEvent.change(genreSelect, { target: { value: "Space Opera" } });

    expect(mockOnChange).toHaveBeenCalledWith({
      ...mockConfig,
      genre: "Space Opera"
    });
  });

  it("should call onChange when magic level slider changes", () => {
    render(
      <PlanetGeneratorForm
        config={mockConfig}
        onChange={mockOnChange}
        onGenerate={mockOnGenerate}
      />
    );

    const magicSlider = screen.getByLabelText("Magic level slider");
    fireEvent.change(magicSlider, { target: { value: "8" } });

    expect(mockOnChange).toHaveBeenCalledWith({
      ...mockConfig,
      magicLevel: 8
    });
  });

  it("should call onGenerate when form is submitted", () => {
    render(
      <PlanetGeneratorForm
        config={mockConfig}
        onChange={mockOnChange}
        onGenerate={mockOnGenerate}
      />
    );

    const submitButton = screen.getByRole("button", { name: "Generate planet" });
    fireEvent.click(submitButton);

    expect(mockOnGenerate).toHaveBeenCalled();
  });

  it("should prevent submission and surface validation errors when inputs are invalid", () => {
    render(
      <PlanetGeneratorForm
        config={{ ...mockConfig, name: "" }}
        onChange={mockOnChange}
        onGenerate={mockOnGenerate}
      />
    );

    const submitButton = screen.getByRole("button", { name: "Generate planet" });
    fireEvent.click(submitButton);

    expect(mockOnGenerate).not.toHaveBeenCalled();
    expect(screen.getByText("Planet name is required")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("We need a few fixes");
  });
});
