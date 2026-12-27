using System.Collections;
using NUnit.Framework;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.TestTools;

namespace Nobodyworld.PlanetMaker.Tests
{
    public sealed class PlanetMakerPlayModeTests
    {
        [UnityTest]
        public IEnumerator SceneLoadsAndPlayerSpawnsAtImportedMarker()
        {
            SceneManager.CreateScene("PlanetMakerPlayModeTest");
            var world = ScriptableObject.CreateInstance<PlanetMakerWorldAsset>();
            world.SetImportedData(
                "fixture.pmworld",
                new string('a', 64),
                1,
                "playmode",
                "PlayMode World",
                "playmode-seed",
                "{}",
                new[]
                {
                    new PlanetMakerGeneratedEntity(
                        "spawn-player-1",
                        "spawn",
                        "spawn.player",
                        new Vector2(3, 4))
                });
            var root = new GameObject("Bootstrap");
            var bootstrap = root.AddComponent<PlanetMakerSampleBootstrap>();
            bootstrap.Configure(world);

            yield return null;

            var player = bootstrap.SpawnedPlayer;
            Assert.That(player, Is.Not.Null);
            Assert.That((Vector2)player.transform.position, Is.EqualTo(new Vector2(3, 4)));
            Assert.That(bootstrap.SpawnedCamera, Is.Not.Null);
            Object.Destroy(root);
            Object.Destroy(player.gameObject);
            Object.Destroy(world);
            yield return null;
        }

        [UnityTest]
        public IEnumerator ControllerMovesAndPhysicsColliderBlocksSpace()
        {
            var player = new GameObject("Player");
            player.AddComponent<Rigidbody2D>();
            player.AddComponent<CircleCollider2D>();
            var controller = player.AddComponent<PlanetMakerTopDownController>();
            var before = player.transform.position;

            controller.MoveForTest(Vector2.right, 0.2f);
            Assert.That(player.transform.position.x, Is.GreaterThan(before.x));

            var wall = new GameObject("Wall");
            wall.transform.position = player.transform.position + Vector3.right;
            wall.AddComponent<BoxCollider2D>();
            yield return new WaitForFixedUpdate();
            Assert.That(Physics2D.OverlapPoint(wall.transform.position), Is.Not.Null);
            Object.Destroy(player);
            Object.Destroy(wall);
            yield return null;
        }

        [UnityTest]
        public IEnumerator PointOfInterestInteractionExposesNameTypeAndTags()
        {
            var player = new GameObject("Player");
            player.AddComponent<Rigidbody2D>();
            player.AddComponent<CircleCollider2D>();
            var controller = player.AddComponent<PlanetMakerTopDownController>();
            var point = new GameObject("POI");
            point.AddComponent<CircleCollider2D>().isTrigger = true;
            point.AddComponent<PlanetMakerPointOfInterestBehaviour>().Configure(
                "Áster Gate",
                "ruin",
                new[] { "ancient", "fixture" });
            point.transform.position = player.transform.position;
            yield return new WaitForFixedUpdate();

            Assert.That(controller.TryInteract(), Is.True);
            Assert.That(controller.InteractionText, Does.Contain("Áster Gate"));
            Assert.That(controller.InteractionText, Does.Contain("ruin"));
            Assert.That(controller.InteractionText, Does.Contain("fixture"));
            Object.Destroy(player);
            Object.Destroy(point);
            yield return null;
        }
    }
}
