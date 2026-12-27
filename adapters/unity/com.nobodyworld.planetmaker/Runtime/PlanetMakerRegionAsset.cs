using System;
using System.Collections.Generic;
using UnityEngine;

namespace Nobodyworld.PlanetMaker
{
    public sealed class PlanetMakerRegionAsset : PlanetMakerEntityAsset
    {
        [SerializeField] private Vector2[] polygon = Array.Empty<Vector2>();
        public IReadOnlyList<Vector2> Polygon => polygon;

#if UNITY_EDITOR
        public void ConfigurePolygon(PlanetMakerPointData[] points)
        {
            polygon = Array.ConvertAll(
                points ?? Array.Empty<PlanetMakerPointData>(),
                point => point.ToVector2());
        }
#endif
    }
}
