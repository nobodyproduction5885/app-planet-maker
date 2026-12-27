using System;
using System.Collections.Generic;
using UnityEngine;

namespace Nobodyworld.PlanetMaker
{
    [CreateAssetMenu(fileName = "PlanetMakerWorld", menuName = "Planet Maker/World Asset")]
    public sealed class PlanetMakerWorldAsset : ScriptableObject
    {
        [SerializeField] private string sourcePackagePath = string.Empty;
        [SerializeField] private string packageFingerprint = string.Empty;
        [SerializeField] private int formatVersion;
        [SerializeField] private string projectId = string.Empty;
        [SerializeField] private string projectName = string.Empty;
        [SerializeField] private string seed = string.Empty;
        [SerializeField, TextArea(8, 40)] private string rawWorldJson = string.Empty;
        [SerializeField] private List<PlanetMakerGeneratedEntity> generatedEntities = new List<PlanetMakerGeneratedEntity>();
        [SerializeField] private List<PlanetMakerRegionAsset> regions = new List<PlanetMakerRegionAsset>();
        [SerializeField] private List<PlanetMakerSettlementAsset> settlements = new List<PlanetMakerSettlementAsset>();
        [SerializeField] private List<PlanetMakerRouteAsset> routes = new List<PlanetMakerRouteAsset>();
        [SerializeField] private List<PlanetMakerPointOfInterestAsset> pointsOfInterest = new List<PlanetMakerPointOfInterestAsset>();
        [SerializeField] private PlanetMakerAssetBindingProfile bindingProfile;
        [SerializeField] private PlanetMakerImportMetadata importMetadata;

        public string SourcePackagePath => sourcePackagePath;
        public string PackageFingerprint => packageFingerprint;
        public int FormatVersion => formatVersion;
        public string ProjectId => projectId;
        public string ProjectName => projectName;
        public string Seed => seed;
        public string RawWorldJson => rawWorldJson;
        public IReadOnlyList<PlanetMakerGeneratedEntity> GeneratedEntities => generatedEntities;
        public IReadOnlyList<PlanetMakerRegionAsset> Regions => regions;
        public IReadOnlyList<PlanetMakerSettlementAsset> Settlements => settlements;
        public IReadOnlyList<PlanetMakerRouteAsset> Routes => routes;
        public IReadOnlyList<PlanetMakerPointOfInterestAsset> PointsOfInterest => pointsOfInterest;
        public PlanetMakerAssetBindingProfile BindingProfile => bindingProfile;
        public PlanetMakerImportMetadata ImportMetadata => importMetadata;

#if UNITY_EDITOR
        public void SetImportedData(
            string sourcePath,
            string fingerprint,
            int importedFormatVersion,
            string importedProjectId,
            string importedProjectName,
            string importedSeed,
            string worldJson,
            IEnumerable<PlanetMakerGeneratedEntity> entities,
            IEnumerable<PlanetMakerRegionAsset> importedRegions = null,
            IEnumerable<PlanetMakerSettlementAsset> importedSettlements = null,
            IEnumerable<PlanetMakerRouteAsset> importedRoutes = null,
            IEnumerable<PlanetMakerPointOfInterestAsset> importedPoints = null,
            PlanetMakerAssetBindingProfile importedBindingProfile = null,
            PlanetMakerImportMetadata metadata = null)
        {
            sourcePackagePath = sourcePath;
            packageFingerprint = fingerprint;
            formatVersion = importedFormatVersion;
            projectId = importedProjectId;
            projectName = importedProjectName;
            seed = importedSeed;
            rawWorldJson = worldJson;
            generatedEntities = new List<PlanetMakerGeneratedEntity>(entities);
            regions = new List<PlanetMakerRegionAsset>(importedRegions ?? Array.Empty<PlanetMakerRegionAsset>());
            settlements = new List<PlanetMakerSettlementAsset>(importedSettlements ?? Array.Empty<PlanetMakerSettlementAsset>());
            routes = new List<PlanetMakerRouteAsset>(importedRoutes ?? Array.Empty<PlanetMakerRouteAsset>());
            pointsOfInterest = new List<PlanetMakerPointOfInterestAsset>(importedPoints ?? Array.Empty<PlanetMakerPointOfInterestAsset>());
            bindingProfile = importedBindingProfile;
            importMetadata = metadata;
        }
#endif
    }

    [Serializable]
    public sealed class PlanetMakerGeneratedEntity
    {
        [SerializeField] private string stableId = string.Empty;
        [SerializeField] private string kind = string.Empty;
        [SerializeField] private string semanticKey = string.Empty;
        [SerializeField] private Vector2 normalizedPosition;

        public string StableId => stableId;
        public string Kind => kind;
        public string SemanticKey => semanticKey;
        public Vector2 NormalizedPosition => normalizedPosition;

        public PlanetMakerGeneratedEntity(
            string generatedStableId,
            string generatedKind,
            string generatedSemanticKey,
            Vector2 generatedPosition)
        {
            stableId = generatedStableId;
            kind = generatedKind;
            semanticKey = generatedSemanticKey;
            normalizedPosition = generatedPosition;
        }
    }

}
