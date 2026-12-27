using UnityEngine;

namespace Nobodyworld.PlanetMaker
{
    public sealed class PlanetMakerGeneratedMarker : MonoBehaviour
    {
        [SerializeField] private string stableId = string.Empty;
        [SerializeField] private string semanticKey = string.Empty;

        public string StableId => stableId;
        public string SemanticKey => semanticKey;

#if UNITY_EDITOR
        public void Configure(string generatedStableId, string generatedSemanticKey)
        {
            stableId = generatedStableId;
            semanticKey = generatedSemanticKey;
        }
#endif
    }
}
