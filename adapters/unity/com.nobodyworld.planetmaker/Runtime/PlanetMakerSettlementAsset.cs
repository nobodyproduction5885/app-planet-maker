using UnityEngine;

namespace Nobodyworld.PlanetMaker
{
    public sealed class PlanetMakerSettlementAsset : PlanetMakerEntityAsset
    {
        [SerializeField] private Vector2 normalizedPosition;
        [SerializeField] private string scale = string.Empty;
        [SerializeField] private string regionId = string.Empty;
        public Vector2 NormalizedPosition => normalizedPosition;
        public string Scale => scale;
        public string RegionId => regionId;

#if UNITY_EDITOR
        public void ConfigureSettlement(PlanetMakerSettlementData data)
        {
            ConfigureEntity(data.id, data.name, data.semanticKey, data.tags);
            normalizedPosition = data.position.ToVector2();
            scale = data.scale;
            regionId = data.regionId;
        }
#endif
    }
}
