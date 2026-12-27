using UnityEngine;

namespace Nobodyworld.PlanetMaker
{
    public sealed class PlanetMakerImportMetadata : ScriptableObject
    {
        [SerializeField] private string packageFingerprint = string.Empty;
        [SerializeField] private string importedAt = string.Empty;
        [SerializeField] private string generatedRoot = string.Empty;
        public string PackageFingerprint => packageFingerprint;
        public string ImportedAt => importedAt;
        public string GeneratedRoot => generatedRoot;

#if UNITY_EDITOR
        public void Configure(string fingerprint, string timestamp, string root)
        {
            packageFingerprint = fingerprint;
            importedAt = timestamp;
            generatedRoot = root;
        }
#endif
    }
}
