using UnityEngine;

namespace Nobodyworld.PlanetMaker
{
    [RequireComponent(typeof(Rigidbody2D), typeof(Collider2D))]
    public sealed class PlanetMakerTopDownController : MonoBehaviour
    {
        [SerializeField] private float movementSpeed = 5f;
        private Rigidbody2D body;
        private Vector2 input;
        private string interactionText = string.Empty;

        public string InteractionText => interactionText;

        private void Awake()
        {
            body = GetComponent<Rigidbody2D>();
            body.gravityScale = 0;
            body.freezeRotation = true;
        }

        private void Update()
        {
            // The starter intentionally uses Unity's built-in input path so no Input System
            // package or project setting is required.
            input = new Vector2(
                Input.GetAxisRaw("Horizontal"),
                Input.GetAxisRaw("Vertical")).normalized;
            if (Input.GetKeyDown(KeyCode.E))
            {
                TryInteract();
            }
        }

        private void FixedUpdate()
        {
            body.MovePosition(
                body.position + input * (movementSpeed * Time.fixedDeltaTime));
        }

        public void MoveForTest(Vector2 direction, float seconds)
        {
            var next = body.position + direction.normalized * (movementSpeed * seconds);
            body.position = next;
            transform.position = next;
            Physics2D.SyncTransforms();
        }

        public bool TryInteract(float radius = 1.5f)
        {
            var hits = Physics2D.OverlapCircleAll(transform.position, radius);
            foreach (var hit in hits)
            {
                var point = hit.GetComponent<PlanetMakerPointOfInterestBehaviour>();
                if (point == null)
                {
                    continue;
                }
                interactionText = point.Describe();
                return true;
            }
            interactionText = string.Empty;
            return false;
        }

        private void OnGUI()
        {
            if (!string.IsNullOrEmpty(interactionText))
            {
                GUI.Label(new Rect(16, 16, 600, 40), interactionText);
            }
        }
    }
}
