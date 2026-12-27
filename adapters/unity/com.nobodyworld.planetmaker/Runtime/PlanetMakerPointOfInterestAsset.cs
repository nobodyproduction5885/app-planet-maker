using UnityEngine;

namespace Nobodyworld.PlanetMaker
{
    public sealed class PlanetMakerPointOfInterestAsset : PlanetMakerEntityAsset
    {
        [SerializeField] private Vector2 normalizedPosition;
        [SerializeField] private string pointKind = string.Empty;
        [SerializeField] private float dangerLevel;
        public Vector2 NormalizedPosition => normalizedPosition;
        public string PointKind => pointKind;
        public float DangerLevel => dangerLevel;

#if UNITY_EDITOR
        public void ConfigurePoint(PlanetMakerPointOfInterestData data)
        {
            ConfigureEntity(data.id, data.name, data.semanticKey, data.tags);
            normalizedPosition = data.position.ToVector2();
            pointKind = data.kind;
            dangerLevel = data.dangerLevel;
        }
#endif
    }
}
