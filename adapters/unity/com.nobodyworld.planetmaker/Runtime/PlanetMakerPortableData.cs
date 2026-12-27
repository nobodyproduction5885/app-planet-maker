using System;
using System.Collections.Generic;
using UnityEngine;

namespace Nobodyworld.PlanetMaker
{
    [Serializable]
    public sealed class PlanetMakerPointData
    {
        public float x;
        public float y;

        public Vector2 ToVector2()
        {
            return new Vector2(x, y);
        }
    }

    [Serializable]
    public sealed class PlanetMakerRegionData
    {
        public string id = string.Empty;
        public string name = string.Empty;
        public PlanetMakerPointData[] polygon = Array.Empty<PlanetMakerPointData>();
        public string[] tags = Array.Empty<string>();
        public string semanticKey = string.Empty;
        public float traversalCost;
    }

    [Serializable]
    public sealed class PlanetMakerSettlementData
    {
        public string id = string.Empty;
        public string name = string.Empty;
        public PlanetMakerPointData position = new PlanetMakerPointData();
        public string scale = string.Empty;
        public string regionId = string.Empty;
        public string[] tags = Array.Empty<string>();
        public string semanticKey = string.Empty;
    }

    [Serializable]
    public sealed class PlanetMakerRouteData
    {
        public string id = string.Empty;
        public string name = string.Empty;
        public string kind = string.Empty;
        public PlanetMakerPointData[] path = Array.Empty<PlanetMakerPointData>();
        public float traversalCost;
        public string semanticKey = string.Empty;
    }

    [Serializable]
    public sealed class PlanetMakerPointOfInterestData
    {
        public string id = string.Empty;
        public string name = string.Empty;
        public string kind = string.Empty;
        public PlanetMakerPointData position = new PlanetMakerPointData();
        public string[] tags = Array.Empty<string>();
        public float dangerLevel;
        public string semanticKey = string.Empty;
    }

    [Serializable]
    public sealed class PlanetMakerGridCellData
    {
        public int x;
        public int y;
        public string terrain = string.Empty;
        public bool walkable;
        public float movementCost;
        public string regionId = string.Empty;
        public int elevationBand;
        public string semanticKey = string.Empty;
    }

    [Serializable]
    public sealed class PlanetMakerGridData
    {
        public int width;
        public int height;
        public PlanetMakerGridCellData[] cells = Array.Empty<PlanetMakerGridCellData>();
    }

    [Serializable]
    public sealed class PlanetMakerSpatialData
    {
        public PlanetMakerRegionData[] regions = Array.Empty<PlanetMakerRegionData>();
        public PlanetMakerSettlementData[] settlements = Array.Empty<PlanetMakerSettlementData>();
        public PlanetMakerRouteData[] routes = Array.Empty<PlanetMakerRouteData>();
        public PlanetMakerPointOfInterestData[] pointsOfInterest = Array.Empty<PlanetMakerPointOfInterestData>();
        public PlanetMakerGridData grid = new PlanetMakerGridData();
    }

    [Serializable]
    public sealed class PlanetMakerAssetBindingData
    {
        public string semanticKey = string.Empty;
        public string displayName = string.Empty;
    }

    [Serializable]
    public sealed class PlanetMakerPortableProjectData
    {
        public string id = string.Empty;
        public string projectName = string.Empty;
        public int worldSchemaVersion;
        public int storageSchemaVersion;
        public string seed = string.Empty;
    }

    [Serializable]
    public sealed class PlanetMakerPortableWorldData
    {
        public string format = string.Empty;
        public int formatVersion;
        public string exportedAt = string.Empty;
        public PlanetMakerPortableProjectData project = new PlanetMakerPortableProjectData();
        public PlanetMakerSpatialData spatial = new PlanetMakerSpatialData();
        public PlanetMakerAssetBindingData[] assetBindings = Array.Empty<PlanetMakerAssetBindingData>();
    }

    public abstract class PlanetMakerEntityAsset : ScriptableObject
    {
        [SerializeField] private string stableId = string.Empty;
        [SerializeField] private string displayName = string.Empty;
        [SerializeField] private string semanticKey = string.Empty;
        [SerializeField] private string[] tags = Array.Empty<string>();

        public string StableId => stableId;
        public string DisplayName => displayName;
        public string SemanticKey => semanticKey;
        public IReadOnlyList<string> Tags => tags;

#if UNITY_EDITOR
        public void ConfigureEntity(string id, string name, string key, string[] entityTags)
        {
            stableId = id;
            displayName = name;
            semanticKey = key;
            tags = entityTags ?? Array.Empty<string>();
        }
#endif
    }

}
