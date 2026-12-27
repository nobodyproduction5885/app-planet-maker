using UnityEngine;

namespace Nobodyworld.PlanetMaker
{
    public sealed class PlanetMakerCameraFollow : MonoBehaviour
    {
        [SerializeField] private Transform target;
        [SerializeField] private float smoothing = 8f;

        public void Configure(Transform followTarget)
        {
            target = followTarget;
        }

        private void LateUpdate()
        {
            if (target == null)
            {
                return;
            }
            var desired = new Vector3(
                target.position.x,
                target.position.y,
                transform.position.z);
            transform.position = Vector3.Lerp(
                transform.position,
                desired,
                1f - Mathf.Exp(-smoothing * Time.deltaTime));
        }
    }
}
