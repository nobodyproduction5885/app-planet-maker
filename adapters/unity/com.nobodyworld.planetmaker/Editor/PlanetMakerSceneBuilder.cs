using System;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Tilemaps;

namespace Nobodyworld.PlanetMaker.Editor
{
    internal static class PlanetMakerSceneBuilder
    {
        public static string Build(
            string projectFolder,
            PlanetMakerPortableWorldData document,
            float unitsPerCell = 1f)
        {
            var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            var root = new GameObject("PlanetMakerGeneratedWorld");
            var gridObject = Child(root, "Grid");
            gridObject.AddComponent<Grid>();
            var terrain = TilemapChild(gridObject, "Terrain");
            var routes = Child(gridObject, "Routes");
            var collision = TilemapChild(gridObject, "Collision");
            collision.gameObject.AddComponent<TilemapCollider2D>();
            TilemapChild(gridObject, "Overlay");
            var regions = Child(root, "Regions");
            var settlements = Child(root, "Settlements");
            var points = Child(root, "PointsOfInterest");
            var spawn = Child(root, "Spawn");
            var cameraRig = Child(root, "CameraRig");
            Child(root, "GeneratedMetadata");

            var placeholderFolder = projectFolder + "/Placeholders";
            EnsureFolder(placeholderFolder);
            var land = CreateTile(placeholderFolder + "/Land.asset", new Color(0.30f, 0.49f, 0.29f));
            var water = CreateTile(placeholderFolder + "/Water.asset", new Color(0.06f, 0.22f, 0.38f));
            var blocked = CreateTile(placeholderFolder + "/Blocked.asset", new Color(0.02f, 0.05f, 0.08f, 0.25f));
            var markerSprite = CreateSprite(placeholderFolder + "/Marker.asset");

            foreach (var cell in document.spatial.grid.cells ?? Array.Empty<PlanetMakerGridCellData>())
            {
                var position = new Vector3Int(cell.x, document.spatial.grid.height - 1 - cell.y, 0);
                terrain.SetTile(position, cell.walkable ? land : water);
                if (!cell.walkable)
                {
                    collision.SetTile(position, blocked);
                }
            }

            foreach (var region in document.spatial.regions ?? Array.Empty<PlanetMakerRegionData>())
            {
                var regionObject = Child(regions, "Region_" + Sanitize(region.id));
                var label = regionObject.AddComponent<TextMesh>();
                label.text = region.name;
                label.characterSize = 0.35f;
                label.anchor = TextAnchor.MiddleCenter;
                label.color = Color.white;
                var center = Average(region.polygon);
                regionObject.transform.position = ToScene(center, document.spatial.grid, unitsPerCell);
                regionObject.AddComponent<PlanetMakerGeneratedMarker>().Configure(region.id, region.semanticKey);
            }

            foreach (
                var settlement in
                document.spatial.settlements ?? Array.Empty<PlanetMakerSettlementData>())
            {
                var entity = Marker(
                    settlements,
                    "Settlement_" + Sanitize(settlement.id),
                    settlement.position,
                    settlement.id,
                    settlement.semanticKey,
                    markerSprite,
                    new Color(1f, 0.72f, 0.25f),
                    document.spatial.grid,
                    unitsPerCell);
                entity.transform.localScale = Vector3.one * 1.4f;
            }

            foreach (var route in document.spatial.routes ?? Array.Empty<PlanetMakerRouteData>())
            {
                var routeObject = Child(routes, "Route_" + Sanitize(route.id));
                var line = routeObject.AddComponent<LineRenderer>();
                line.useWorldSpace = true;
                line.widthMultiplier = 0.18f;
                line.positionCount = route.path == null ? 0 : route.path.Length;
                line.material = new Material(Shader.Find("Sprites/Default"));
                line.startColor = new Color(1f, 0.76f, 0.2f);
                line.endColor = line.startColor;
                if (route.path != null)
                {
                    line.SetPositions(
                        route.path.Select(point => ToScene(point, document.spatial.grid, unitsPerCell))
                            .ToArray());
                }
                routeObject.AddComponent<PlanetMakerGeneratedMarker>().Configure(
                    route.id,
                    route.semanticKey);
            }

            foreach (
                var point in
                document.spatial.pointsOfInterest ?? Array.Empty<PlanetMakerPointOfInterestData>())
            {
                var parent = point.kind == "spawn" ? spawn : points;
                var entity = Marker(
                    parent,
                    (point.kind == "spawn" ? "Spawn_" : "POI_") + Sanitize(point.id),
                    point.position,
                    point.id,
                    point.semanticKey,
                    markerSprite,
                    point.kind == "spawn" ? Color.green : new Color(0.75f, 0.35f, 1f),
                    document.spatial.grid,
                    unitsPerCell);
                if (point.kind != "spawn")
                {
                    entity.AddComponent<CircleCollider2D>().isTrigger = true;
                    entity.AddComponent<PlanetMakerPointOfInterestBehaviour>().Configure(
                        point.name,
                        point.kind,
                        point.tags);
                }
            }

            var camera = cameraRig.AddComponent<Camera>();
            camera.orthographic = true;
            camera.orthographicSize = Mathf.Max(
                8,
                Mathf.Max(document.spatial.grid.width, document.spatial.grid.height) * unitsPerCell * 0.55f);
            cameraRig.transform.position = new Vector3(0, 0, -10);
            var currentWorldAsset = AssetDatabase.LoadAssetAtPath<PlanetMakerWorldAsset>(
                projectFolder + "/World.asset");
            if (currentWorldAsset == null)
            {
                throw new InvalidOperationException(
                    "The generated world asset could not be reloaded while building its scene.");
            }
            root.AddComponent<PlanetMakerSampleBootstrap>().Configure(currentWorldAsset);

            var scenePath = projectFolder + "/TopDownWorld.unity";
            EditorSceneManager.SaveScene(scene, scenePath);
            return scenePath;
        }

        private static GameObject Child(GameObject parent, string name)
        {
            var child = new GameObject(name);
            child.transform.SetParent(parent.transform, false);
            return child;
        }

        private static Tilemap TilemapChild(GameObject parent, string name)
        {
            var child = Child(parent, name);
            var tilemap = child.AddComponent<Tilemap>();
            child.AddComponent<TilemapRenderer>();
            return tilemap;
        }

        private static Tile CreateTile(string path, Color color)
        {
            var existing = AssetDatabase.LoadAssetAtPath<Tile>(path);
            if (existing != null)
            {
                return existing;
            }
            var tile = ScriptableObject.CreateInstance<Tile>();
            tile.color = color;
            AssetDatabase.CreateAsset(tile, path);
            return tile;
        }

        private static Sprite CreateSprite(string path)
        {
            var existing = AssetDatabase.LoadAssetAtPath<Sprite>(path);
            if (existing != null)
            {
                return existing;
            }
            var texture = new Texture2D(1, 1);
            texture.name = "PlanetMakerMarkerTexture";
            texture.SetPixel(0, 0, Color.white);
            texture.Apply();
            AssetDatabase.CreateAsset(texture, path);
            var sprite = Sprite.Create(
                texture,
                new Rect(0, 0, 1, 1),
                new Vector2(0.5f, 0.5f),
                1);
            sprite.name = "PlanetMakerMarkerSprite";
            AssetDatabase.AddObjectToAsset(sprite, texture);
            return sprite;
        }

        private static GameObject Marker(
            GameObject parent,
            string name,
            PlanetMakerPointData point,
            string stableId,
            string semanticKey,
            Sprite sprite,
            Color color,
            PlanetMakerGridData grid,
            float scale)
        {
            var entity = Child(parent, name);
            entity.transform.position = ToScene(point, grid, scale);
            var renderer = entity.AddComponent<SpriteRenderer>();
            renderer.sprite = sprite;
            renderer.color = color;
            entity.AddComponent<PlanetMakerGeneratedMarker>().Configure(stableId, semanticKey);
            return entity;
        }

        private static Vector3 ToScene(
            PlanetMakerPointData point,
            PlanetMakerGridData grid,
            float unitsPerCell)
        {
            var x = (point.x / 100f * grid.width - grid.width / 2f) * unitsPerCell;
            var y = (grid.height / 2f - point.y / 100f * grid.height) * unitsPerCell;
            return new Vector3(x, y, 0);
        }

        private static PlanetMakerPointData Average(PlanetMakerPointData[] points)
        {
            if (points == null || points.Length == 0)
            {
                return new PlanetMakerPointData { x = 50, y = 50 };
            }
            return new PlanetMakerPointData
            {
                x = points.Average(point => point.x),
                y = points.Average(point => point.y)
            };
        }

        private static string Sanitize(string value)
        {
            return string.Concat(
                (value ?? string.Empty).Select(character =>
                    char.IsLetterOrDigit(character) || character == '-' || character == '_'
                        ? character
                        : '_'));
        }

        private static void EnsureFolder(string assetPath)
        {
            if (AssetDatabase.IsValidFolder(assetPath))
            {
                return;
            }
            var parent = Path.GetDirectoryName(assetPath)?.Replace('\\', '/');
            if (string.IsNullOrEmpty(parent))
            {
                throw new InvalidOperationException("Invalid generated folder: " + assetPath);
            }
            EnsureFolder(parent);
            AssetDatabase.CreateFolder(parent, Path.GetFileName(assetPath));
        }
    }
}
