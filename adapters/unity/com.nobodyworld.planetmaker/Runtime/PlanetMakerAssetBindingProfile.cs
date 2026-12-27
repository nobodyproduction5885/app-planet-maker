using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Tilemaps;

namespace Nobodyworld.PlanetMaker
{
    [Serializable]
    public sealed class PlanetMakerAssetBinding
    {
        public string semanticKey = string.Empty;
        public TileBase tile;
        public GameObject prefab;
        public Sprite sprite;
        public Material material;
    }

    [CreateAssetMenu(fileName = "PlanetMakerBindings", menuName = "Planet Maker/Asset Binding Profile")]
    public sealed class PlanetMakerAssetBindingProfile : ScriptableObject
    {
        [SerializeField] private List<PlanetMakerAssetBinding> bindings = new List<PlanetMakerAssetBinding>();
        public IReadOnlyList<PlanetMakerAssetBinding> Bindings => bindings;

        public PlanetMakerAssetBinding Find(string semanticKey)
        {
            return bindings.Find(binding => binding.semanticKey == semanticKey);
        }

#if UNITY_EDITOR
        public void EnsureSemanticKeys(IEnumerable<string> semanticKeys)
        {
            foreach (var semanticKey in semanticKeys)
            {
                if (Find(semanticKey) == null)
                {
                    bindings.Add(new PlanetMakerAssetBinding { semanticKey = semanticKey });
                }
            }
        }
#endif
    }
}
