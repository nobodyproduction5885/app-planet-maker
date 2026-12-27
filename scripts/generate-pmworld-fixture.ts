import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createMapPreviewModel } from "../src/lib/worldgen/mapModel";
import { createPmWorldArchive, readPmWorldArchive } from "../src/lib/export/archive";
import { createPmWorldPackageMembers, sha256Hex } from "../src/lib/export/packageEntries";
import { defaultPlanetConfig, generateWorldSummary } from "../src/lib/worldgen/presets";
import {
  WORLD_SCHEMA_VERSION,
  type WorldProjectSnapshot,
  type WorldRoute,
  type WorldSettlement
} from "../src/lib/worldgen/schema";
import { reviseWorldSection } from "../src/lib/worldgen/sections";
import { generateSpatialScaffold } from "../src/lib/worldgen/spatial";
import { createEmptyWorldStudioCreativeState } from "../src/lib/worldstudio/types";
import type {
  WorldAcceptedState,
  WorldStudioCreativeState,
  WorldStudioState
} from "../src/lib/worldstudio/types";

const root = process.cwd();
const fixtureRoot = path.join(root, "fixtures", "pmworld", "top-down-demo");
const archivePath = path.join(root, "fixtures", "pmworld", "top-down-demo.pmworld");
const checksumPath = path.join(root, "fixtures", "pmworld", "top-down-demo.sha256");
const comparisonPath = path.join(
  root,
  "fixtures",
  "pmworld",
  "top-down-demo.adapter-comparison.json"
);
const seed = "planet-maker-top-down-demo-v1";
const exportedAt = "2026-07-30T10:00:00.000Z";
const config = {
  ...defaultPlanetConfig,
  name: "Tír Solais Δ",
  magicLevel: 10,
  techLevel: 10,
  weirdness: 10,
  themes: "Harbor leagues, storm archives, and living roads.",
  constraints: "Portable fixture; preserve Unicode names and stable IDs."
};
const map = createMapPreviewModel(config, seed);
const summary = generateWorldSummary(config, seed);
summary.geography = reviseWorldSection(
  summary.geography,
  "Tír Solais Δ is divided by bright inland seas.\n\nThe accepted atlas names Áster Reach and 港湾 Vale.",
  "edited",
  "manual-edit"
);
summary.cultures = reviseWorldSection(
  summary.cultures,
  "Three harbor cultures share the Lantern Compact; each keeps its own calendar and naming rites.",
  "edited",
  "manual-edit"
);

const spatial = generateSpatialScaffold(map, 64, 64);
const firstRegion = spatial.regions[0];
if (!firstRegion) throw new Error("The fixture requires at least one generated region.");
while (spatial.settlements.length < 3) {
  const index = spatial.settlements.length + 1;
  const settlement: WorldSettlement = {
    id: "settlement-fixture-" + index,
    name: index === 3 ? "港町" : "Fixture Settlement " + index,
    position: {
      x: Math.min(100, map.continents[0]!.x + index),
      y: Math.min(100, map.continents[0]!.y + index)
    },
    scale: "village",
    regionId: firstRegion.id,
    tags: ["fixture"],
    semanticKey: "settlement.default"
  };
  spatial.settlements.push(settlement);
}
spatial.routes = [
  {
    id: "route-fixture-1",
    name: "Lantern Road",
    kind: "road",
    path: [spatial.settlements[0]!.position, spatial.settlements[1]!.position],
    traversalCost: 1,
    semanticKey: "route.road"
  },
  {
    id: "route-fixture-2",
    name: "Áster Trail",
    kind: "trail",
    path: [spatial.settlements[1]!.position, spatial.settlements[2]!.position],
    traversalCost: 1.5,
    semanticKey: "route.trail"
  }
] satisfies WorldRoute[];

const accepted: WorldAcceptedState = {
  projectName: config.name,
  config,
  generation: { seed, schemaVersion: WORLD_SCHEMA_VERSION },
  summary,
  spatial,
  assetBindings: [
    { semanticKey: "terrain.land", displayName: "Land placeholder" },
    { semanticKey: "terrain.water", displayName: "Water placeholder" },
    { semanticKey: "settlement.default", displayName: "Settlement placeholder" },
    { semanticKey: "route.road", displayName: "Road placeholder" },
    { semanticKey: "route.trail", displayName: "Trail placeholder" },
    { semanticKey: "spawn.player", displayName: "Player spawn" },
    { semanticKey: "poi.magic-site", displayName: "Magic-site placeholder" }
  ]
};
const emptyCreativeState = createEmptyWorldStudioCreativeState();
const fixtureCreativeState: WorldStudioCreativeState = {
  ...emptyCreativeState,
  sparkHistory: [
    {
      id: "spark-tir-solais",
      mode: "guided",
      seed,
      answers: {
        medium: "tabletop",
        emotionalTone: "Hopeful storms and contested memory",
        strangeness: 8,
        requiredTruths: "The living roads must remember every sworn promise.",
        excludedConcepts: "No disposable Unicode names or generic harbor cultures."
      },
      items: [
        {
          id: "spark-tir-premise",
          kind: "premise",
          text: "Tír Solais Δ survives by bargaining with storm archives that remember every oath.",
          variant: 0,
          locked: true,
          edited: false,
          rerollHistory: [
            "Tír Solais Δ survives by bargaining with storm archives that remember every oath."
          ]
        },
        {
          id: "spark-tir-location",
          kind: "iconic-location",
          text: "港町 keeps its tide-lanterns lit for ships that have not yet been born.",
          variant: 1,
          locked: false,
          edited: true,
          rerollHistory: ["港町 keeps its tide-lanterns lit for ships that have not yet been born."]
        }
      ]
    }
  ],
  discoveryDecisions: [
    {
      cardId: "discovery-hidden-cost-fixture",
      status: "accepted",
      acceptedText: "Every Lantern Compact voyage gives one future memory to the storm archive.",
      targetSection: "cultures",
      decidedAt: "2026-07-30T09:20:00.000Z"
    },
    {
      cardId: "discovery-dismissed-fixture",
      status: "dismissed",
      decidedAt: "2026-07-30T09:21:00.000Z"
    }
  ],
  dismissedDiscoveryCardIds: ["discovery-dismissed-fixture"],
  openQuestions: [
    {
      id: "question-tide-lantern",
      title: "Who tends the tide-lanterns?",
      question: "Which guild can refuse a storm archive request at 港町?",
      status: "open",
      priority: "high",
      linkedSections: ["cultures", "mythology"],
      linkedEntityIds: [spatial.settlements[0]!.id],
      source: "discovery",
      sourceId: "discovery-hidden-cost-fixture",
      createdAt: "2026-07-30T09:20:00.000Z",
      resolutionNotes: ""
    },
    {
      id: "question-resolved-aster",
      title: "Why does Áster Trail remain open?",
      question: "Why is the trail safe during archive storms?",
      status: "resolved",
      priority: "medium",
      linkedSections: ["geography"],
      linkedEntityIds: [spatial.routes[1]!.id],
      source: "manual",
      createdAt: "2026-07-30T09:10:00.000Z",
      resolvedAt: "2026-07-30T09:22:00.000Z",
      resolutionNotes: "The trail follows a basalt seam that absorbs archive lightning."
    }
  ],
  coherenceDecisions: [
    {
      challengeId: "coherence-climate-geography-fixture",
      status: "intentionally-ignored",
      explanation:
        "The bright inland sea has a deliberate impossible current; it is an explicit storm-archive exception, not an accidental climate error.",
      updatedAt: "2026-07-30T09:23:00.000Z"
    }
  ],
  outputProfileSettings: {
    defaultProfile: "writer-bible",
    includeResolvedQuestions: true,
    includeCoherenceNotes: true,
    playerSafe: false,
    gmHiddenSectionKeys: ["mythology"]
  }
};
const alternateAccepted: WorldAcceptedState = structuredClone(accepted);
alternateAccepted.summary.geography = {
  ...alternateAccepted.summary.geography,
  text: "Tír Solais Δ is divided by bright inland seas in this alternate timeline, where Áster Reach floods 港湾 Vale every seventh storm.",
  origin: "edited",
  revision: alternateAccepted.summary.geography.revision + 1,
  history: [
    ...alternateAccepted.summary.geography.history,
    {
      id: "geography-alternate-revision-1",
      text: accepted.summary.geography.text,
      origin: "edited",
      generationSeed: seed,
      generationVariant: 0,
      reason: "manual-edit"
    }
  ]
};
const worldStudio: WorldStudioState = {
  schemaVersion: 1,
  activeBranchId: "branch-main",
  snapshots: [
    {
      id: "snapshot-initial",
      name: "Initial accepted world",
      description: "Portable v4 fixture baseline.",
      createdAt: "2026-07-30T09:00:00.000Z",
      reason: "migration",
      branchId: "branch-main",
      state: structuredClone(accepted),
      creativeState: createEmptyWorldStudioCreativeState()
    },
    {
      id: "snapshot-main-harbor",
      name: "Lantern Compact accepted",
      description: "Main timeline with Spark, Discovery, and coherence provenance.",
      createdAt: "2026-07-30T09:20:00.000Z",
      reason: "manual",
      branchId: "branch-main",
      parentSnapshotId: "snapshot-initial",
      state: structuredClone(accepted),
      creativeState: structuredClone(fixtureCreativeState)
    },
    {
      id: "snapshot-alternate-storm",
      name: "Seventh storm alternate",
      description: "A What-if branch where the inland sea floods 港湾 Vale.",
      createdAt: "2026-07-30T09:25:00.000Z",
      reason: "what-if-accept",
      branchId: "branch-seventh-storm",
      parentSnapshotId: "snapshot-initial",
      state: alternateAccepted,
      creativeState: structuredClone(fixtureCreativeState)
    }
  ],
  branches: [
    {
      id: "branch-main",
      name: "Main",
      description: "Primary accepted world timeline.",
      createdAt: "2026-07-30T09:00:00.000Z",
      baseSnapshotId: "snapshot-initial",
      headSnapshotId: "snapshot-main-harbor",
      isMain: true
    },
    {
      id: "branch-seventh-storm",
      name: "Seventh storm",
      description: "Alternate flood chronology.",
      createdAt: "2026-07-30T09:25:00.000Z",
      parentBranchId: "branch-main",
      baseSnapshotId: "snapshot-initial",
      headSnapshotId: "snapshot-alternate-storm",
      isMain: false
    }
  ],
  undoStack: [],
  redoStack: [],
  ...structuredClone(fixtureCreativeState)
};
const snapshot: WorldProjectSnapshot = {
  ...accepted,
  worldStudio
};
const options = {
  exportedAt,
  generatorVersion: "0.1.0",
  projectId: "pmworld-top-down-demo",
  createdAt: "2026-07-30T09:00:00.000Z",
  updatedAt: "2026-07-30T09:30:00.000Z"
} as const;

const members = await createPmWorldPackageMembers(snapshot, map, options);
const archive = await createPmWorldArchive(snapshot, map, options, new Date(1980, 0, 1, 0, 0, 0));
await mkdir(fixtureRoot, { recursive: true });
for (const entry of members.entries) {
  const destination = path.join(fixtureRoot, ...entry.path.split("/"));
  await mkdir(path.dirname(destination), { recursive: true });
  await writeFile(destination, entry.contents, "utf8");
}
await writeFile(archivePath, archive);
const archiveHash = await sha256Hex(archive);
await writeFile(checksumPath, archiveHash + "  top-down-demo.pmworld\n", "utf8");

const imported = await readPmWorldArchive(archive);
const sectionHashes = Object.fromEntries(
  await Promise.all(
    Object.entries(imported.document.project.sections).map(async ([key, section]) => [
      key,
      await sha256Hex(section.text)
    ])
  )
);
const expected = {
  formatVersion: imported.document.formatVersion,
  projectId: imported.document.project.id,
  projectName: imported.document.project.projectName,
  seed: imported.document.project.seed,
  worldStudio: {
    schemaVersion: imported.document.project.worldStudio.schemaVersion,
    activeBranchId: imported.document.project.worldStudio.activeBranchId,
    snapshotIds: imported.document.project.worldStudio.snapshots.map((snapshot) => snapshot.id),
    branchIds: imported.document.project.worldStudio.branches.map((branch) => branch.id),
    openQuestionIds: imported.document.project.worldStudio.openQuestions.map(
      (question) => question.id
    ),
    resolvedQuestionIds: imported.document.project.worldStudio.openQuestions
      .filter((question) => question.status === "resolved")
      .map((question) => question.id),
    discoveryDecisionIds: imported.document.project.worldStudio.discoveryDecisions.map(
      (decision) => decision.cardId
    ),
    sparkProposalIds: imported.document.project.worldStudio.sparkHistory.map(
      (proposal) => proposal.id
    ),
    intentionalCoherenceChallengeIds: imported.document.project.worldStudio.coherenceDecisions
      .filter((decision) => decision.status === "intentionally-ignored")
      .map((decision) => decision.challengeId)
  },
  sectionHashes,
  regionIds: imported.document.spatial.regions.map((entity) => entity.id),
  settlementIds: imported.document.spatial.settlements.map((entity) => entity.id),
  routeIds: imported.document.spatial.routes.map((entity) => entity.id),
  pointOfInterestIds: imported.document.spatial.pointsOfInterest.map((entity) => entity.id),
  spawnIds: imported.document.spatial.pointsOfInterest
    .filter((entity) => entity.kind === "spawn")
    .map((entity) => entity.id),
  grid: {
    width: imported.document.spatial.grid.width,
    height: imported.document.spatial.grid.height,
    walkable: imported.document.spatial.grid.cells.filter((cell) => cell.walkable).length,
    blocked: imported.document.spatial.grid.cells.filter((cell) => !cell.walkable).length
  },
  semanticKeys: [
    ...new Set([
      ...imported.document.assetBindings.map((binding) => binding.semanticKey),
      ...imported.document.spatial.grid.cells.map((cell) => cell.semanticKey),
      ...imported.document.spatial.pointsOfInterest.map((entity) => entity.semanticKey)
    ])
  ].sort(),
  mapMarkerCount: imported.document.map.markers.length
};
await writeFile(
  comparisonPath,
  JSON.stringify(
    {
      fixtureSha256: archiveHash,
      expected,
      verification: {
        scope: "fixture-contract-only",
        note: "This deterministic artifact deliberately records no Unity or Unreal test verdict. Collect adapter evidence from the exact fixture SHA under test."
      }
    },
    null,
    2
  ) + "\n",
  "utf8"
);
