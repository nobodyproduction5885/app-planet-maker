using System;
using System.Collections.Generic;
using UnityEngine;

namespace Nobodyworld.PlanetMaker
{
    public sealed class PlanetMakerRouteAsset : PlanetMakerEntityAsset
    {
        [SerializeField] private Vector2[] path = Array.Empty<Vector2>();
        [SerializeField] private string routeKind = string.Empty;
        [SerializeField] private float traversalCost;
        public IReadOnlyList<Vector2> Path => path;
        public string RouteKind => routeKind;
        public float TraversalCost => traversalCost;

#if UNITY_EDITOR
        public void ConfigureRoute(PlanetMakerRouteData data)
        {
            ConfigureEntity(data.id, data.name, data.semanticKey, Array.Empty<string>());
            path = Array.ConvertAll(
                data.path ?? Array.Empty<PlanetMakerPointData>(),
                point => point.ToVector2());
            routeKind = data.kind;
            traversalCost = data.traversalCost;
        }
#endif
    }
}
