using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using NUnit.Framework;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;

namespace Nobodyworld.PlanetMaker.Editor.Tests
{
    public sealed class PlanetMakerImporterTests
    {
        private const string GeneratedRoot = "Assets/PlanetMaker/GeneratedTests";

        [SetUp]
        public void SetUp()
        {
            AssetDatabase.DeleteAsset(GeneratedRoot);
            AssetDatabase.DeleteAsset("Assets/PlanetMaker/Bindings");
        }

        [TearDown]
        public void TearDown()
        {
            AssetDatabase.DeleteAsset(GeneratedRoot);
            AssetDatabase.DeleteAsset("Assets/PlanetMaker/Bindings");
            if (AssetDatabase.IsValidFolder("Assets/PlanetMaker"))
            {
                AssetDatabase.DeleteAsset("Assets/PlanetMaker");
            }
            AssetDatabase.Refresh();
        }

        [Test]
        public void ImportsFixtureAndReimportsWithoutDuplicatesOrBindingReplacement()
        {
            var fixturePath = FixturePath();
            var expectedWorldJson = ReadRawWorldJson(fixturePath);
            var first = PlanetMakerWorldImporter.Import(fixturePath, GeneratedRoot);
            var finalRoot = GeneratedRoot + "/pmworld-top-down-demo";
            var bindingPath = "Assets/PlanetMaker/Bindings/pmworld-top-down-demo.asset";
            var binding = AssetDatabase.LoadAssetAtPath<PlanetMakerAssetBindingProfile>(bindingPath);

            Assert.That(first.ProjectName, Is.EqualTo("Tír Solais Δ"));
            Assert.That(first.Regions, Has.Count.GreaterThanOrEqualTo(2));
            Assert.That(first.Settlements, Has.Count.GreaterThanOrEqualTo(3));
            Assert.That(first.Routes, Has.Count.GreaterThanOrEqualTo(2));
            Assert.That(first.PointsOfInterest, Has.Count.GreaterThan(3));
            Assert.That(first.RawWorldJson, Is.EqualTo(expectedWorldJson));
            Assert.That(first.RawWorldJson, Does.Contain("\"worldStudio\""));
            Assert.That(first.RawWorldJson, Does.Contain("\"snapshots\""));
            Assert.That(first.RawWorldJson, Does.Contain("\"branches\""));
            Assert.That(first.RawWorldJson, Does.Contain("\"openQuestions\""));
            Assert.That(binding, Is.Not.Null);
            Assert.That(bindingPath, Does.Not.Contain("/Generated"));
            Assert.That(AssetDatabase.LoadAssetAtPath<SceneAsset>(finalRoot + "/TopDownWorld.unity"), Is.Not.Null);

            var firstFingerprint = first.PackageFingerprint;
            var firstBindingGuid = AssetDatabase.AssetPathToGUID(bindingPath);
            var second = PlanetMakerWorldImporter.Import(fixturePath, GeneratedRoot);
            var secondBinding = AssetDatabase.LoadAssetAtPath<PlanetMakerAssetBindingProfile>(bindingPath);

            Assert.That(second.PackageFingerprint, Is.EqualTo(firstFingerprint));
            Assert.That(second.RawWorldJson, Is.EqualTo(expectedWorldJson));
            Assert.That(AssetDatabase.AssetPathToGUID(bindingPath), Is.EqualTo(firstBindingGuid));
            Assert.That(
                AssetDatabase.FindAssets("t:PlanetMakerSettlementAsset", new[] { finalRoot }).Length,
                Is.EqualTo(second.Settlements.Count));
            Assert.That(AssetDatabase.IsValidFolder(finalRoot + ".__staging"), Is.False);
            Assert.That(AssetDatabase.IsValidFolder(finalRoot + ".__backup"), Is.False);
        }

        [Test]
        public void GeneratedSceneHasStableOwnedHierarchyAndPlayableComponents()
        {
            PlanetMakerWorldImporter.Import(FixturePath(), GeneratedRoot);
            var scenePath = GeneratedRoot + "/pmworld-top-down-demo/TopDownWorld.unity";
            var scene = EditorSceneManager.OpenScene(scenePath, OpenSceneMode.Single);
            var root = scene.GetRootGameObjects().Single(gameObject =>
                gameObject.name == "PlanetMakerGeneratedWorld");

            Assert.That(root.transform.Find("Grid/Terrain"), Is.Not.Null);
            Assert.That(root.transform.Find("Grid/Routes"), Is.Not.Null);
            Assert.That(root.transform.Find("Grid/Collision"), Is.Not.Null);
            Assert.That(root.transform.Find("Regions"), Is.Not.Null);
            Assert.That(root.transform.Find("Settlements"), Is.Not.Null);
            Assert.That(root.transform.Find("PointsOfInterest"), Is.Not.Null);
            Assert.That(root.transform.Find("Spawn"), Is.Not.Null);
            Assert.That(root.transform.Find("CameraRig")?.GetComponent<Camera>(), Is.Not.Null);
            Assert.That(root.GetComponent<PlanetMakerSampleBootstrap>(), Is.Not.Null);
            Assert.That(
                root.GetComponentsInChildren<PlanetMakerGeneratedMarker>(true)
                    .Select(marker => marker.StableId)
                    .Distinct()
                    .Count(),
                Is.EqualTo(
                    root.GetComponentsInChildren<PlanetMakerGeneratedMarker>(true).Length));
        }

        [Test]
        public void ImportsIslandWarriorFixtureAndPreservesConsumerOwnedBindingsOnReimport()
        {
            var fixturePath = IslandWarriorFixturePath();
            var first = PlanetMakerWorldImporter.Import(fixturePath, GeneratedRoot);
            var finalRoot = GeneratedRoot + "/island-warrior-home-island";
            var bindingPath = "Assets/PlanetMaker/Bindings/island-warrior-home-island.asset";
            var binding = AssetDatabase.LoadAssetAtPath<PlanetMakerAssetBindingProfile>(bindingPath);

            Assert.That(first.ProjectId, Is.EqualTo("island-warrior-home-island"));
            Assert.That(first.ProjectName, Is.EqualTo("Island Warrior Home Island"));
            Assert.That(first.PackageFingerprint, Is.EqualTo("61db2267ef2746b3cd602d1c70fd848b3eb24cb66789431bb3db75796a51ea74"));
            Assert.That(first.Regions, Has.Count.EqualTo(2));
            Assert.That(first.Settlements, Has.Count.EqualTo(1));
            Assert.That(first.Routes, Has.Count.EqualTo(3));
            Assert.That(first.PointsOfInterest, Has.Count.EqualTo(5));
            Assert.That(first.RawWorldJson, Does.Contain("\"region-home-island\""));
            Assert.That(first.RawWorldJson, Does.Contain("\"resource.wood\""));
            Assert.That(first.RawWorldJson, Does.Contain("\"resource.stone\""));
            Assert.That(first.RawWorldJson, Does.Contain("\"route.enemy-approach\""));
            Assert.That(binding, Is.Not.Null);
            Assert.That(bindingPath, Does.Not.Contain("/Generated"));

            var proofFolder = "Assets/PlanetMaker/Bindings/ConsumerProof";
            if (!AssetDatabase.IsValidFolder(proofFolder))
            {
                AssetDatabase.CreateFolder("Assets/PlanetMaker/Bindings", "ConsumerProof");
            }
            var prefabPath = proofFolder + "/WoodBindingProbe.prefab";
            var probe = new GameObject("WoodBindingProbe");
            PrefabUtility.SaveAsPrefabAsset(probe, prefabPath);
            UnityEngine.Object.DestroyImmediate(probe);
            var prefab = AssetDatabase.LoadAssetAtPath<GameObject>(prefabPath);
            var woodBinding = binding.Find("resource.wood");
            Assert.That(woodBinding, Is.Not.Null);
            woodBinding.prefab = prefab;
            EditorUtility.SetDirty(binding);
            AssetDatabase.SaveAssets();

            var bindingGuid = AssetDatabase.AssetPathToGUID(bindingPath);
            var prefabGuid = AssetDatabase.AssetPathToGUID(prefabPath);
            var second = PlanetMakerWorldImporter.Import(fixturePath, GeneratedRoot);
            var secondBinding = AssetDatabase.LoadAssetAtPath<PlanetMakerAssetBindingProfile>(bindingPath);

            Assert.That(second.PackageFingerprint, Is.EqualTo(first.PackageFingerprint));
            Assert.That(AssetDatabase.AssetPathToGUID(bindingPath), Is.EqualTo(bindingGuid));
            Assert.That(AssetDatabase.AssetPathToGUID(prefabPath), Is.EqualTo(prefabGuid));
            Assert.That(secondBinding.Find("resource.wood").prefab, Is.EqualTo(prefab));
            Assert.That(AssetDatabase.LoadAssetAtPath<SceneAsset>(finalRoot + "/TopDownWorld.unity"), Is.Not.Null);
            Assert.That(AssetDatabase.IsValidFolder(finalRoot + ".__staging"), Is.False);
            Assert.That(AssetDatabase.IsValidFolder(finalRoot + ".__backup"), Is.False);
        }

        [Test]
        public void FailedImportLeavesPreviousGeneratedStateAndUserOwnedAssetUntouched()
        {
            var first = PlanetMakerWorldImporter.Import(FixturePath(), GeneratedRoot);
            var finalAssetPath = AssetDatabase.GetAssetPath(first);
            var userFolder = "Assets/PlanetMaker/UserOwnedTests";
            if (!AssetDatabase.IsValidFolder("Assets/PlanetMaker"))
            {
                AssetDatabase.CreateFolder("Assets", "PlanetMaker");
            }
            if (!AssetDatabase.IsValidFolder(userFolder))
            {
                AssetDatabase.CreateFolder("Assets/PlanetMaker", "UserOwnedTests");
            }
            var userPath = userFolder + "/KeepMe.asset";
            var userAsset = ScriptableObject.CreateInstance<PlanetMakerImportMetadata>();
            AssetDatabase.CreateAsset(userAsset, userPath);
            var invalidPath = Path.Combine(Path.GetTempPath(), "planet-maker-invalid.pmworld");
            File.WriteAllText(invalidPath, "not a zip");

            Assert.Throws<InvalidDataException>(() =>
                PlanetMakerWorldImporter.Import(invalidPath, GeneratedRoot));
            var restored = AssetDatabase.LoadAssetAtPath<PlanetMakerWorldAsset>(finalAssetPath);
            Assert.That(restored, Is.Not.Null);
            Assert.That(restored.PackageFingerprint, Is.EqualTo(first.PackageFingerprint));
            Assert.That(AssetDatabase.LoadAssetAtPath<PlanetMakerImportMetadata>(userPath), Is.Not.Null);

            File.Delete(invalidPath);
            AssetDatabase.DeleteAsset(userFolder);
        }

        private static string FixturePath()
        {
            var package = UnityEditor.PackageManager.PackageInfo.FindForAssembly(
                typeof(PmWorldArchiveReader).Assembly);
            return Path.GetFullPath(
                Path.Combine(
                    package.resolvedPath,
                    "..",
                    "..",
                    "..",
                    "fixtures",
                    "pmworld",
                    "top-down-demo.pmworld"));
        }

        private static string IslandWarriorFixturePath()
        {
            var package = UnityEditor.PackageManager.PackageInfo.FindForAssembly(
                typeof(PmWorldArchiveReader).Assembly);
            return Path.GetFullPath(
                Path.Combine(
                    package.resolvedPath,
                    "..",
                    "..",
                    "..",
                    "fixtures",
                    "pmworld",
                    "island-warrior-home-island.pmworld"));
        }

        private static string ReadRawWorldJson(string fixturePath)
        {
            using (var archive = ZipFile.OpenRead(fixturePath))
            {
                var entry = archive.GetEntry("world.json");
                Assert.That(entry, Is.Not.Null);
                using (var stream = entry.Open())
                using (var reader = new StreamReader(stream, new UTF8Encoding(false, true)))
                {
                    return reader.ReadToEnd();
                }
            }
        }
    }
}
