using System;
using UnityEditor;
using UnityEngine;

namespace Nobodyworld.PlanetMaker.Editor
{
    internal sealed class PlanetMakerImportWindow : EditorWindow
    {
        private string sourcePath = string.Empty;
        private string generatedRoot = PlanetMakerWorldImporter.DefaultGeneratedRoot;
        private Vector2 scroll;

        [MenuItem("Tools/Planet Maker/Import .pmworld")]
        private static void OpenWindow()
        {
            var window = GetWindow<PlanetMakerImportWindow>();
            window.titleContent = new GUIContent("Planet Maker Import");
            window.minSize = new Vector2(520f, 280f);
            window.Show();
        }

        private void OnGUI()
        {
            scroll = EditorGUILayout.BeginScrollView(scroll);
            EditorGUILayout.LabelField("Import Planet Maker World", EditorStyles.boldLabel);
            EditorGUILayout.HelpBox(
                "Imports a portable .pmworld archive into Assets/PlanetMaker/Generated. Generated assets are replaceable; keep project-specific bindings and gameplay outside that directory.",
                MessageType.Info);

            using (new EditorGUILayout.HorizontalScope())
            {
                sourcePath = EditorGUILayout.TextField("Source package", sourcePath);
                if (GUILayout.Button("Browse", GUILayout.Width(90f)))
                {
                    var selected = EditorUtility.OpenFilePanel("Select Planet Maker world", string.Empty, "pmworld");
                    if (!string.IsNullOrWhiteSpace(selected))
                    {
                        sourcePath = selected;
                    }
                }
            }

            generatedRoot = EditorGUILayout.TextField("Generated root", generatedRoot);

            EditorGUILayout.Space();
            using (new EditorGUI.DisabledScope(string.IsNullOrWhiteSpace(sourcePath)))
            {
                if (GUILayout.Button("Import or Reimport", GUILayout.Height(36f)))
                {
                    ImportSelectedPackage();
                }
            }

            EditorGUILayout.Space();
            EditorGUILayout.LabelField("Ownership boundary", EditorStyles.boldLabel);
            EditorGUILayout.LabelField("Generated: Assets/PlanetMaker/Generated", EditorStyles.wordWrappedLabel);
            EditorGUILayout.LabelField("User-owned: Assets/PlanetMaker/Bindings, Overrides, Gameplay", EditorStyles.wordWrappedLabel);
            EditorGUILayout.EndScrollView();
        }

        private void ImportSelectedPackage()
        {
            try
            {
                var asset = PlanetMakerWorldImporter.Import(sourcePath, generatedRoot);
                ShowNotification(new GUIContent($"Imported {asset.ProjectName}"));
                Debug.Log($"Planet Maker imported '{asset.ProjectName}' from {sourcePath}.", asset);
            }
            catch (Exception exception)
            {
                Debug.LogException(exception);
                EditorUtility.DisplayDialog(
                    "Planet Maker import failed",
                    exception.Message,
                    "Close");
            }
        }
    }
}
