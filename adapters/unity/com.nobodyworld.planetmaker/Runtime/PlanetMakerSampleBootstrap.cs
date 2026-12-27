using UnityEngine;

namespace Nobodyworld.PlanetMaker
{
    public sealed class PlanetMakerSampleBootstrap : MonoBehaviour
    {
        [SerializeField] private PlanetMakerWorldAsset world;
        public PlanetMakerTopDownController SpawnedPlayer { get; private set; }
        public PlanetMakerCameraFollow SpawnedCamera { get; private set; }

        public void Configure(PlanetMakerWorldAsset importedWorld)
        {
            world = importedWorld;
        }

        private void Start()
        {
            if (SpawnedPlayer != null)
            {
                return;
            }
            var player = new GameObject("PlanetMakerPlayer");
            player.AddComponent<Rigidbody2D>();
            player.AddComponent<CircleCollider2D>();
            SpawnedPlayer = player.AddComponent<PlanetMakerTopDownController>();
            var spawn = FindSpawn();
            player.transform.position = new Vector3(spawn.x, spawn.y, 0);

            var cameraObject = new GameObject("PlanetMakerCamera");
            var camera = cameraObject.AddComponent<Camera>();
            camera.orthographic = true;
            camera.orthographicSize = 12;
            cameraObject.transform.position = new Vector3(spawn.x, spawn.y, -10);
            SpawnedCamera = cameraObject.AddComponent<PlanetMakerCameraFollow>();
            SpawnedCamera.Configure(player.transform);
        }

        private Vector2 FindSpawn()
        {
            if (world != null)
            {
                foreach (var entity in world.GeneratedEntities)
                {
                    if (entity.Kind == "spawn")
                    {
                        return entity.NormalizedPosition;
                    }
                }
            }
            return Vector2.zero;
        }
    }
}
