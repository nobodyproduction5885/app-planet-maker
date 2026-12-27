using System;
using UnityEngine;

namespace Nobodyworld.PlanetMaker
{
    [RequireComponent(typeof(Collider2D))]
    public sealed class PlanetMakerPointOfInterestBehaviour : MonoBehaviour
    {
        [SerializeField] private string pointName = string.Empty;
        [SerializeField] private string pointType = string.Empty;
        [SerializeField] private string[] tags = Array.Empty<string>();

        public void Configure(string name, string type, string[] importedTags)
        {
            pointName = name;
            pointType = type;
            tags = importedTags ?? Array.Empty<string>();
        }

        public string Describe()
        {
            var tagText = tags.Length == 0 ? "no tags" : string.Join(", ", tags);
            return pointName + " — " + pointType + " (" + tagText + ")";
        }
    }
}
