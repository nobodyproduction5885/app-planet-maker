using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using UnityEditor;
using UnityEngine;

namespace Nobodyworld.PlanetMaker.Editor
{
    internal static class PlanetMakerWorldImporter
    {
        public const string DefaultGeneratedRoot = "Assets/PlanetMaker/Generated";
        public const string DefaultBindingsRoot = "Assets/PlanetMaker/Bindings";

        public static PlanetMakerWorldAsset Import(
            string sourcePath,
            string generatedRoot = DefaultGeneratedRoot,
            float unitsPerCell = 1f)
        {
            // The complete archive is parsed, bounded, hashed, and cross-reference validated
            // before any AssetDatabase mutation starts.
            var archive = PmWorldArchiveReader.Read(sourcePath);
            var projectFolderName = SanitizeAssetName(
                string.IsNullOrWhiteSpace(archive.Document.project.id)
                    ? archive.Document.project.projectName
                    : archive.Document.project.id);
            var projectFolder = $"{generatedRoot.TrimEnd('/')}/{projectFolderName}";
            var stagingFolder = projectFolder + ".__staging";
            var backupFolder = projectFolder + ".__backup";

            EnsureFolder(generatedRoot);
            DeleteIfPresent(stagingFolder);
            DeleteIfPresent(backupFolder);
            EnsureFolder(stagingFolder);

            try
            {
                var sourceFolder = stagingFolder + "/Source";
                EnsureFolder(sourceFolder);
                foreach (var entry in archive.Entries)
                {
                    var safeName = entry.Key.Replace('/', '_');
                    WriteTextAsset(sourceFolder + "/" + safeName, entry.Value);
                }

                var bindingProfile = GetOrCreateBindingProfile(
                    projectFolderName,
                    CollectSemanticKeys(archive.Document));
                var regions = CreateRegions(stagingFolder, archive.Document.spatial.regions);
                var settlements = CreateSettlements(
                    stagingFolder,
                    archive.Document.spatial.settlements);
                var routes = CreateRoutes(stagingFolder, archive.Document.spatial.routes);
                var points = CreatePoints(
                    stagingFolder,
                    archive.Document.spatial.pointsOfInterest);
                var metadata = CreateAsset<PlanetMakerImportMetadata>(
                    stagingFolder + "/ImportMetadata.asset");
                metadata.Configure(
                    archive.Fingerprint,
                    archive.Document.exportedAt,
                    projectFolder);

                var entities = CreateGeneratedEntities(archive.Document);
                bindingProfile = AssetDatabase.LoadAssetAtPath<PlanetMakerAssetBindingProfile>(
                    DefaultBindingsRoot + "/" + projectFolderName + ".asset");
                if (bindingProfile == null)
                {
                    throw new InvalidOperationException(
                        "The user-owned binding profile could not be reloaded before world creation.");
                }
                var worldAsset = CreateAsset<PlanetMakerWorldAsset>(
                    stagingFolder + "/World.asset");
                worldAsset.SetImportedData(
                    archive.SourcePath,
                    archive.Fingerprint,
                    archive.Document.formatVersion,
                    archive.Document.project.id,
                    archive.Document.project.projectName,
                    archive.Document.project.seed,
                    archive.WorldJson,
                    entities,
                    regions,
                    settlements,
                    routes,
                    points,
                    bindingProfile,
                    metadata);

                // Persist native assets before placeholder texture/sprite creation can trigger an
                // AssetDatabase reimport and invalidate freshly created managed object handles.
                EditorUtility.SetDirty(metadata);
                EditorUtility.SetDirty(worldAsset);
                AssetDatabase.SaveAssets();
                PlanetMakerSceneBuilder.Build(
                    stagingFolder,
                    archive.Document,
                    Mathf.Max(0.05f, unitsPerCell));

                AssetDatabase.SaveAssets();
                AssetDatabase.Refresh();

                SwapGeneratedFolder(stagingFolder, projectFolder, backupFolder);
                var bindingPath =
                    DefaultBindingsRoot + "/" + projectFolderName + ".asset";
                AssetDatabase.ImportAsset(
                    bindingPath,
                    ImportAssetOptions.ForceSynchronousImport |
                        ImportAssetOptions.ForceUpdate);
                if (
                    AssetDatabase.LoadAssetAtPath<PlanetMakerAssetBindingProfile>(bindingPath) ==
                    null)
                {
                    throw new InvalidOperationException(
                        "The user-owned binding profile was unavailable after import.");
                }
                var finalAsset = AssetDatabase.LoadAssetAtPath<PlanetMakerWorldAsset>(
                    projectFolder + "/World.asset");
                if (finalAsset == null)
                {
                    throw new InvalidOperationException(
                        "The generated world asset was not available after the transactional swap.");
                }
                Selection.activeObject = finalAsset;
                EditorGUIUtility.PingObject(finalAsset);
                return finalAsset;
            }
            catch
            {
                DeleteIfPresent(stagingFolder);
                if (
                    AssetDatabase.IsValidFolder(backupFolder) &&
                    !AssetDatabase.IsValidFolder(projectFolder))
                {
                    var rollbackError = AssetDatabase.MoveAsset(backupFolder, projectFolder);
                    if (!string.IsNullOrEmpty(rollbackError))
                    {
                        Debug.LogError("Planet Maker rollback failed: " + rollbackError);
                    }
                }
                AssetDatabase.Refresh();
                throw;
            }
        }

        private static void SwapGeneratedFolder(
            string stagingFolder,
            string projectFolder,
            string backupFolder)
        {
            if (AssetDatabase.IsValidFolder(projectFolder))
            {
                var backupError = AssetDatabase.MoveAsset(projectFolder, backupFolder);
                if (!string.IsNullOrEmpty(backupError))
                {
                    throw new InvalidOperationException(
                        "Could not stage the previous generated world for rollback: " + backupError);
                }
            }

            var moveError = AssetDatabase.MoveAsset(stagingFolder, projectFolder);
            if (!string.IsNullOrEmpty(moveError))
            {
                if (AssetDatabase.IsValidFolder(backupFolder))
                {
                    AssetDatabase.MoveAsset(backupFolder, projectFolder);
                }
                throw new InvalidOperationException(
                    "Could not commit the staged generated world: " + moveError);
            }
            DeleteIfPresent(backupFolder);
            AssetDatabase.SaveAssets();
            AssetDatabase.Refresh();
        }

        private static List<PlanetMakerRegionAsset> CreateRegions(
            string root,
            PlanetMakerRegionData[] values)
        {
            var folder = root + "/Regions";
            EnsureFolder(folder);
            return (values ?? Array.Empty<PlanetMakerRegionData>()).Select(value =>
            {
                var asset = CreateAsset<PlanetMakerRegionAsset>(
                    folder + "/Region_" + SanitizeAssetName(value.id) + ".asset");
                asset.ConfigureEntity(value.id, value.name, value.semanticKey, value.tags);
                asset.ConfigurePolygon(value.polygon);
                EditorUtility.SetDirty(asset);
                return asset;
            }).ToList();
        }

        private static List<PlanetMakerSettlementAsset> CreateSettlements(
            string root,
            PlanetMakerSettlementData[] values)
        {
            var folder = root + "/Settlements";
            EnsureFolder(folder);
            return (values ?? Array.Empty<PlanetMakerSettlementData>()).Select(value =>
            {
                var asset = CreateAsset<PlanetMakerSettlementAsset>(
                    folder + "/Settlement_" + SanitizeAssetName(value.id) + ".asset");
                asset.ConfigureSettlement(value);
                EditorUtility.SetDirty(asset);
                return asset;
            }).ToList();
        }

        private static List<PlanetMakerRouteAsset> CreateRoutes(
            string root,
            PlanetMakerRouteData[] values)
        {
            var folder = root + "/Routes";
            EnsureFolder(folder);
            return (values ?? Array.Empty<PlanetMakerRouteData>()).Select(value =>
            {
                var asset = CreateAsset<PlanetMakerRouteAsset>(
                    folder + "/Route_" + SanitizeAssetName(value.id) + ".asset");
                asset.ConfigureRoute(value);
                EditorUtility.SetDirty(asset);
                return asset;
            }).ToList();
        }

        private static List<PlanetMakerPointOfInterestAsset> CreatePoints(
            string root,
            PlanetMakerPointOfInterestData[] values)
        {
            var folder = root + "/PointsOfInterest";
            EnsureFolder(folder);
            return (values ?? Array.Empty<PlanetMakerPointOfInterestData>()).Select(value =>
            {
                var asset = CreateAsset<PlanetMakerPointOfInterestAsset>(
                    folder + "/Point_" + SanitizeAssetName(value.id) + ".asset");
                asset.ConfigurePoint(value);
                EditorUtility.SetDirty(asset);
                return asset;
            }).ToList();
        }

        private static List<PlanetMakerGeneratedEntity> CreateGeneratedEntities(
            PlanetMakerPortableWorldData document)
        {
            var entities = new List<PlanetMakerGeneratedEntity>();
            entities.AddRange(
                (document.spatial.settlements ?? Array.Empty<PlanetMakerSettlementData>())
                    .Select(value => new PlanetMakerGeneratedEntity(
                        value.id,
                        "settlement",
                        value.semanticKey,
                        value.position.ToVector2())));
            entities.AddRange(
                (document.spatial.pointsOfInterest ?? Array.Empty<PlanetMakerPointOfInterestData>())
                    .Select(value => new PlanetMakerGeneratedEntity(
                        value.id,
                        value.kind,
                        value.semanticKey,
                        value.position.ToVector2())));
            return entities.OrderBy(entity => entity.StableId, StringComparer.Ordinal).ToList();
        }

        private static PlanetMakerAssetBindingProfile GetOrCreateBindingProfile(
            string projectFolderName,
            IEnumerable<string> semanticKeys)
        {
            EnsureFolder("Assets/PlanetMaker");
            EnsureFolder(DefaultBindingsRoot);
            var path = DefaultBindingsRoot + "/" + projectFolderName + ".asset";
            var profile = AssetDatabase.LoadAssetAtPath<PlanetMakerAssetBindingProfile>(path);
            if (profile == null)
            {
                profile = ScriptableObject.CreateInstance<PlanetMakerAssetBindingProfile>();
                AssetDatabase.CreateAsset(profile, path);
            }
            profile.EnsureSemanticKeys(semanticKeys);
            foreach (var binding in profile.Bindings)
            {
                if (
                    binding.tile == null &&
                    binding.prefab == null &&
                    binding.sprite == null &&
                    binding.material == null)
                {
                    Debug.LogWarning(
                        "Planet Maker uses a visible generated placeholder for missing optional binding " +
                        binding.semanticKey +
                        ".");
                }
            }
            EditorUtility.SetDirty(profile);
            AssetDatabase.SaveAssetIfDirty(profile);
            return AssetDatabase.LoadAssetAtPath<PlanetMakerAssetBindingProfile>(path);
        }

        private static IEnumerable<string> CollectSemanticKeys(
            PlanetMakerPortableWorldData document)
        {
            return (document.assetBindings ?? Array.Empty<PlanetMakerAssetBindingData>())
                .Select(value => value.semanticKey)
                .Concat(
                    (document.spatial.grid.cells ?? Array.Empty<PlanetMakerGridCellData>())
                        .Select(value => value.semanticKey))
                .Concat(
                    (document.spatial.regions ?? Array.Empty<PlanetMakerRegionData>())
                        .Select(value => value.semanticKey))
                .Concat(
                    (document.spatial.settlements ?? Array.Empty<PlanetMakerSettlementData>())
                        .Select(value => value.semanticKey))
                .Concat(
                    (document.spatial.routes ?? Array.Empty<PlanetMakerRouteData>())
                        .Select(value => value.semanticKey))
                .Concat(
                    (
                        document.spatial.pointsOfInterest ??
                        Array.Empty<PlanetMakerPointOfInterestData>())
                    .Select(value => value.semanticKey))
                .Where(value => !string.IsNullOrWhiteSpace(value))
                .Distinct(StringComparer.Ordinal)
                .OrderBy(value => value, StringComparer.Ordinal);
        }

        private static T CreateAsset<T>(string path) where T : ScriptableObject
        {
            var asset = ScriptableObject.CreateInstance<T>();
            AssetDatabase.CreateAsset(asset, path);
            return asset;
        }

        private static string SanitizeAssetName(string value)
        {
            var invalid = Path.GetInvalidFileNameChars();
            var characters = (value ?? string.Empty).Trim().ToCharArray();
            for (var index = 0; index < characters.Length; index += 1)
            {
                if (
                    Array.IndexOf(invalid, characters[index]) >= 0 ||
                    characters[index] == '/' ||
                    characters[index] == '\\')
                {
                    characters[index] = '-';
                }
            }

            var sanitized = new string(characters).Trim(' ', '.', '-');
            return string.IsNullOrWhiteSpace(sanitized) ? "ImportedWorld" : sanitized;
        }

        private static void DeleteIfPresent(string assetPath)
        {
            if (AssetDatabase.IsValidFolder(assetPath) || AssetDatabase.LoadAssetAtPath<UnityEngine.Object>(assetPath) != null)
            {
                AssetDatabase.DeleteAsset(assetPath);
            }
        }

        private static void EnsureFolder(string assetPath)
        {
            var normalized = assetPath.Replace('\\', '/').TrimEnd('/');
            if (!normalized.StartsWith("Assets/", StringComparison.Ordinal) && normalized != "Assets")
            {
                throw new InvalidOperationException("Generated Unity assets must remain below Assets/.");
            }

            if (AssetDatabase.IsValidFolder(normalized))
            {
                return;
            }

            var parent = Path.GetDirectoryName(normalized)?.Replace('\\', '/');
            var leaf = Path.GetFileName(normalized);
            if (string.IsNullOrWhiteSpace(parent) || string.IsNullOrWhiteSpace(leaf))
            {
                throw new InvalidOperationException("Invalid generated asset folder: " + assetPath);
            }

            EnsureFolder(parent);
            AssetDatabase.CreateFolder(parent, leaf);
        }

        private static void WriteTextAsset(string assetPath, string contents)
        {
            var fullPath = Path.GetFullPath(assetPath);
            var assetsRoot = Path.GetFullPath(Application.dataPath).TrimEnd(
                Path.DirectorySeparatorChar,
                Path.AltDirectorySeparatorChar);
            var assetsRootWithSeparator = assetsRoot + Path.DirectorySeparatorChar;
            if (
                !fullPath.StartsWith(assetsRootWithSeparator, StringComparison.OrdinalIgnoreCase) &&
                !string.Equals(fullPath, assetsRoot, StringComparison.OrdinalIgnoreCase))
            {
                throw new InvalidOperationException(
                    "Generated source files must remain below the project Assets directory.");
            }

            File.WriteAllText(fullPath, contents, new UTF8Encoding(false));
            AssetDatabase.ImportAsset(assetPath, ImportAssetOptions.ForceUpdate);
        }
    }
}
