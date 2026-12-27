using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using UnityEngine;
using Nobodyworld.PlanetMaker;

namespace Nobodyworld.PlanetMaker.Editor
{
    internal sealed class PmWorldArchiveContents
    {
        public string SourcePath { get; }
        public string Fingerprint { get; }
        public string ManifestJson { get; }
        public string WorldJson { get; }
        public string MapSvg { get; }
        public string WorldBibleMarkdown { get; }
        public PortableWorldHeader Header { get; }
        public PlanetMakerPortableWorldData Document { get; }
        public IReadOnlyDictionary<string, string> Entries { get; }

        public PmWorldArchiveContents(
            string sourcePath,
            string fingerprint,
            string manifestJson,
            string worldJson,
            string mapSvg,
            string worldBibleMarkdown,
            PortableWorldHeader header,
            PlanetMakerPortableWorldData document,
            IReadOnlyDictionary<string, string> entries)
        {
            SourcePath = sourcePath;
            Fingerprint = fingerprint;
            ManifestJson = manifestJson;
            WorldJson = worldJson;
            MapSvg = mapSvg;
            WorldBibleMarkdown = worldBibleMarkdown;
            Header = header;
            Document = document;
            Entries = entries;
        }
    }

    [Serializable]
    internal sealed class PortableWorldHeader
    {
        public string format = string.Empty;
        public int formatVersion;
        public PortableProjectHeader project = new PortableProjectHeader();
    }

    [Serializable]
    internal sealed class PortableProjectHeader
    {
        public string id = string.Empty;
        public string projectName = string.Empty;
        public string seed = string.Empty;
    }

    [Serializable]
    internal sealed class PortableArchiveManifest
    {
        public string format = string.Empty;
        public int formatVersion;
        public int worldFormatVersion;
        public string exportedAt = string.Empty;
        public string generatorVersion = string.Empty;
        public string projectId = string.Empty;
        public string projectName = string.Empty;
        public string[] requiredEntries = Array.Empty<string>();
        public PortableArchiveManifestEntry[] entries = Array.Empty<PortableArchiveManifestEntry>();
    }

    [Serializable]
    internal sealed class PortableArchiveManifestEntry
    {
        public string path = string.Empty;
        public string mediaType = string.Empty;
        public long byteLength;
        public string sha256 = string.Empty;
        public bool required;
    }

    internal static class PmWorldArchiveReader
    {
        private const long MaxArchiveBytes = 25L * 1024L * 1024L;
        private const long MaxTotalUncompressedBytes = 100L * 1024L * 1024L;
        private const long MaxMemberBytes = 10L * 1024L * 1024L;
        private const int MaxMembers = 128;
        private const int MaxPathDepth = 4;
        private const double MaxCompressionRatio = 1000.0;
        private static readonly Regex StableIdPattern = new Regex(
            "^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$",
            RegexOptions.CultureInvariant);
        private static readonly Regex SemanticKeyPattern = new Regex(
            "^[a-z0-9][a-z0-9._-]{0,127}$",
            RegexOptions.CultureInvariant);

        private static readonly string[] RequiredMembers =
        {
            "manifest.json",
            "world.json",
            "schemas/pmworld.schema.json",
            "map/map.svg",
            "documents/world-bible.md"
        };

        public static PmWorldArchiveContents Read(string sourcePath)
        {
            if (string.IsNullOrWhiteSpace(sourcePath))
            {
                throw new ArgumentException("A .pmworld source path is required.", nameof(sourcePath));
            }

            var file = new FileInfo(sourcePath);
            if (!file.Exists)
            {
                throw new FileNotFoundException("The selected .pmworld file does not exist.", sourcePath);
            }

            if (!string.Equals(file.Extension, ".pmworld", StringComparison.OrdinalIgnoreCase))
            {
                throw new InvalidDataException("Planet Maker imports require a .pmworld archive.");
            }

            if (file.Length > MaxArchiveBytes)
            {
                throw new InvalidDataException("The .pmworld archive exceeds the 25 MiB compressed-size limit.");
            }

            // Inspect raw ZIP metadata before ZipArchive can open or decompress any member.
            // This keeps unsupported flags, paths, methods, and malformed local headers outside
            // the extraction boundary.
            var archiveBytes = File.ReadAllBytes(sourcePath);
            ValidateZipPreflight(archiveBytes);

            var entries = new Dictionary<string, string>(StringComparer.Ordinal);
            var seenPaths = new HashSet<string>(StringComparer.Ordinal);
            long totalUncompressedBytes = 0;

            using (var archiveStream = new MemoryStream(archiveBytes, writable: false))
            using (var archive = new ZipArchive(archiveStream, ZipArchiveMode.Read, leaveOpen: false))
            {
                if (archive.Entries.Count > MaxMembers)
                {
                    throw new InvalidDataException("The .pmworld archive contains too many members.");
                }

                foreach (var entry in archive.Entries)
                {
                    var normalizedPath = NormalizeAndValidatePath(entry.FullName);
                    if (normalizedPath.EndsWith("/", StringComparison.Ordinal))
                    {
                        continue;
                    }

                    if (!seenPaths.Add(normalizedPath))
                    {
                        throw new InvalidDataException($"Duplicate archive member: {normalizedPath}");
                    }

                    RejectSymlink(entry, normalizedPath);

                    if (entry.Length > MaxMemberBytes)
                    {
                        throw new InvalidDataException($"Archive member exceeds the 10 MiB limit: {normalizedPath}");
                    }

                    totalUncompressedBytes = checked(totalUncompressedBytes + entry.Length);
                    if (totalUncompressedBytes > MaxTotalUncompressedBytes)
                    {
                        throw new InvalidDataException("The .pmworld archive exceeds the 100 MiB uncompressed-size limit.");
                    }

                    if (entry.Length > 0)
                    {
                        if (entry.CompressedLength <= 0)
                        {
                            throw new InvalidDataException($"Archive member has an invalid compressed length: {normalizedPath}");
                        }

                        var ratio = (double)entry.Length / entry.CompressedLength;
                        if (ratio > MaxCompressionRatio)
                        {
                            throw new InvalidDataException($"Archive member has a suspicious compression ratio: {normalizedPath}");
                        }
                    }

                    using (var stream = entry.Open())
                    using (var reader = new StreamReader(
                        stream,
                        new UTF8Encoding(false, true),
                        detectEncodingFromByteOrderMarks: true,
                        bufferSize: 4096,
                        leaveOpen: false))
                    {
                        entries[normalizedPath] = reader.ReadToEnd();
                    }
                }
            }

            var missing = RequiredMembers.Where(path => !entries.ContainsKey(path)).ToArray();
            if (missing.Length > 0)
            {
                throw new InvalidDataException($"The .pmworld archive is missing: {string.Join(", ", missing)}");
            }

            var header = JsonUtility.FromJson<PortableWorldHeader>(entries["world.json"]);
            if (header == null || header.format != "planet-maker-world" || header.formatVersion != 1)
            {
                throw new InvalidDataException("world.json is not a supported Planet Maker world document.");
            }

            if (header.project == null || string.IsNullOrWhiteSpace(header.project.projectName) || string.IsNullOrWhiteSpace(header.project.seed))
            {
                throw new InvalidDataException("world.json is missing required project identity fields.");
            }

            var manifest = JsonUtility.FromJson<PortableArchiveManifest>(entries["manifest.json"]);
            ValidateManifest(manifest, entries);
            var document = JsonUtility.FromJson<PlanetMakerPortableWorldData>(entries["world.json"]);
            ValidatePortableWorld(document);

            return new PmWorldArchiveContents(
                sourcePath,
                ComputeSha256(sourcePath),
                entries["manifest.json"],
                entries["world.json"],
                entries["map/map.svg"],
                entries["documents/world-bible.md"],
                header,
                document,
                entries);
        }

        private static void ValidateManifest(
            PortableArchiveManifest manifest,
            IReadOnlyDictionary<string, string> entries)
        {
            if (
                manifest == null ||
                manifest.format != "planet-maker-world-archive" ||
                manifest.formatVersion != 1 ||
                manifest.worldFormatVersion != 1 ||
                string.IsNullOrWhiteSpace(manifest.exportedAt) ||
                string.IsNullOrWhiteSpace(manifest.generatorVersion))
            {
                throw new InvalidDataException("manifest.json is not a supported Planet Maker archive manifest.");
            }

            var declared = new HashSet<string>(StringComparer.Ordinal);
            foreach (var member in manifest.entries ?? Array.Empty<PortableArchiveManifestEntry>())
            {
                var path = NormalizeAndValidatePath(member.path);
                if (!declared.Add(path))
                {
                    throw new InvalidDataException($"manifest.json declares duplicate member: {path}");
                }
                if (!entries.TryGetValue(path, out var contents))
                {
                    throw new InvalidDataException($"manifest.json references a missing member: {path}");
                }
                var bytes = new UTF8Encoding(false, true).GetBytes(contents);
                if (bytes.LongLength != member.byteLength)
                {
                    throw new InvalidDataException($"Archive member size does not match manifest.json: {path}");
                }
                if (!string.Equals(ComputeSha256(bytes), member.sha256, StringComparison.OrdinalIgnoreCase))
                {
                    throw new InvalidDataException($"Archive member SHA-256 does not match manifest.json: {path}");
                }
            }

            foreach (var required in RequiredMembers)
            {
                if (
                    manifest.requiredEntries == null ||
                    !manifest.requiredEntries.Contains(required, StringComparer.Ordinal))
                {
                    throw new InvalidDataException($"manifest.json does not mark {required} as required.");
                }
            }
            var undeclared = entries.Keys
                .Where(path => path != "manifest.json" && !declared.Contains(path))
                .ToArray();
            if (undeclared.Length > 0)
            {
                throw new InvalidDataException(
                    $"The archive contains members not declared in manifest.json: {string.Join(", ", undeclared)}");
            }
        }

        private static void ValidatePortableWorld(PlanetMakerPortableWorldData document)
        {
            if (
                document == null ||
                document.format != "planet-maker-world" ||
                document.formatVersion != 1 ||
                document.project == null ||
                !HasSupportedProjectSchemaVersions(document.project) ||
                string.IsNullOrWhiteSpace(document.project.projectName) ||
                string.IsNullOrWhiteSpace(document.project.seed) ||
                document.spatial == null ||
                document.spatial.grid == null)
            {
                throw new InvalidDataException(
                    "world.json is not a complete Planet Maker schema-v3 or schema-v4 document.");
            }
            if (
                document.spatial.grid.width < 0 ||
                document.spatial.grid.width > 128 ||
                document.spatial.grid.height < 0 ||
                document.spatial.grid.height > 128)
            {
                throw new InvalidDataException("world.json contains unsupported grid dimensions.");
            }

            var ids = new HashSet<string>(StringComparer.Ordinal);
            var regionIds = new HashSet<string>(StringComparer.Ordinal);
            foreach (var region in document.spatial.regions ?? Array.Empty<PlanetMakerRegionData>())
            {
                RegisterId(ids, region.id);
                regionIds.Add(region.id);
                ValidateSemanticKey(region.semanticKey);
                foreach (var point in region.polygon ?? Array.Empty<PlanetMakerPointData>())
                {
                    ValidatePoint(point);
                }
            }
            foreach (var settlement in document.spatial.settlements ?? Array.Empty<PlanetMakerSettlementData>())
            {
                RegisterId(ids, settlement.id);
                ValidateSemanticKey(settlement.semanticKey);
                ValidatePoint(settlement.position);
                if (!string.IsNullOrEmpty(settlement.regionId) && !regionIds.Contains(settlement.regionId))
                {
                    throw new InvalidDataException($"Settlement {settlement.id} references a missing region.");
                }
            }
            foreach (var route in document.spatial.routes ?? Array.Empty<PlanetMakerRouteData>())
            {
                RegisterId(ids, route.id);
                ValidateSemanticKey(route.semanticKey);
                if (route.path == null || route.path.Length < 2)
                {
                    throw new InvalidDataException($"Route {route.id} requires at least two points.");
                }
                foreach (var point in route.path)
                {
                    ValidatePoint(point);
                }
            }
            foreach (
                var pointOfInterest in
                document.spatial.pointsOfInterest ?? Array.Empty<PlanetMakerPointOfInterestData>())
            {
                RegisterId(ids, pointOfInterest.id);
                ValidateSemanticKey(pointOfInterest.semanticKey);
                ValidatePoint(pointOfInterest.position);
            }

            var cells = new HashSet<string>(StringComparer.Ordinal);
            foreach (var cell in document.spatial.grid.cells ?? Array.Empty<PlanetMakerGridCellData>())
            {
                if (
                    cell.x < 0 ||
                    cell.y < 0 ||
                    cell.x >= document.spatial.grid.width ||
                    cell.y >= document.spatial.grid.height)
                {
                    throw new InvalidDataException("world.json contains an out-of-bounds grid cell.");
                }
                if (!cells.Add($"{cell.x},{cell.y}"))
                {
                    throw new InvalidDataException("world.json contains duplicate grid cells.");
                }
                ValidateSemanticKey(cell.semanticKey);
                if (!string.IsNullOrEmpty(cell.regionId) && !regionIds.Contains(cell.regionId))
                {
                    throw new InvalidDataException("world.json contains a grid cell with a missing region.");
                }
            }
            foreach (var binding in document.assetBindings ?? Array.Empty<PlanetMakerAssetBindingData>())
            {
                ValidateSemanticKey(binding.semanticKey);
            }
        }

        private static bool HasSupportedProjectSchemaVersions(PlanetMakerPortableProjectData project)
        {
            return
                (project.worldSchemaVersion == 3 && project.storageSchemaVersion == 3) ||
                (project.worldSchemaVersion == 4 && project.storageSchemaVersion == 4);
        }

        private static void RegisterId(ISet<string> ids, string id)
        {
            if (string.IsNullOrEmpty(id) || !StableIdPattern.IsMatch(id) || !ids.Add(id))
            {
                throw new InvalidDataException($"world.json contains an invalid or duplicate stable id: {id}");
            }
        }

        private static void ValidateSemanticKey(string semanticKey)
        {
            if (string.IsNullOrEmpty(semanticKey) || !SemanticKeyPattern.IsMatch(semanticKey))
            {
                throw new InvalidDataException($"world.json contains an invalid semantic key: {semanticKey}");
            }
        }

        private static void ValidatePoint(PlanetMakerPointData point)
        {
            if (
                point == null ||
                float.IsNaN(point.x) ||
                float.IsInfinity(point.x) ||
                float.IsNaN(point.y) ||
                float.IsInfinity(point.y) ||
                point.x < 0 ||
                point.x > 100 ||
                point.y < 0 ||
                point.y > 100)
            {
                throw new InvalidDataException("world.json contains an invalid normalized coordinate.");
            }
        }

        private static string NormalizeAndValidatePath(string value)
        {
            if (string.IsNullOrWhiteSpace(value) || value.Contains("\\"))
            {
                throw new InvalidDataException($"Unsafe archive path: {value}");
            }

            var normalized = value;
            if (normalized.StartsWith("/", StringComparison.Ordinal) || Path.IsPathRooted(normalized))
            {
                throw new InvalidDataException($"Unsafe archive path: {value}");
            }

            var segments = normalized.Split('/');
            if (
                segments.Length > MaxPathDepth ||
                segments.Any(segment => string.IsNullOrEmpty(segment) || segment == "." || segment == ".."))
            {
                throw new InvalidDataException($"Unsafe or excessively nested archive path: {value}");
            }

            return string.Join("/", segments);
        }

        private static void RejectSymlink(ZipArchiveEntry entry, string path)
        {
            const int UnixFileTypeMask = 0xF000;
            const int UnixSymlink = 0xA000;
            var unixFileType = (entry.ExternalAttributes >> 16) & UnixFileTypeMask;
            if (unixFileType == UnixSymlink)
            {
                throw new InvalidDataException($"Symbolic-link archive members are not supported: {path}");
            }
        }

        private static string ComputeSha256(string path)
        {
            using (var stream = File.OpenRead(path))
            using (var hash = SHA256.Create())
            {
                var digest = hash.ComputeHash(stream);
                return BitConverter.ToString(digest).Replace("-", string.Empty).ToLowerInvariant();
            }
        }

        internal static void ValidateZipPreflight(byte[] archive)
        {
            const uint EndSignature = 0x06054b50;
            const uint CentralSignature = 0x02014b50;
            const uint LocalSignature = 0x04034b50;
            if (archive == null)
            {
                throw new ArgumentNullException(nameof(archive));
            }
            if (archive.LongLength > MaxArchiveBytes)
            {
                throw new InvalidDataException("The .pmworld archive exceeds the 25 MiB compressed-size limit.");
            }

            var searchStart = Math.Max(0, archive.Length - 65557);
            var endOffset = -1;
            for (var offset = archive.Length - 22; offset >= searchStart; offset -= 1)
            {
                if (ReadUInt32(archive, offset) == EndSignature)
                {
                    endOffset = offset;
                    break;
                }
            }
            if (endOffset < 0 || endOffset + 22 + ReadUInt16(archive, endOffset + 20) != archive.Length)
            {
                throw new InvalidDataException("The ZIP end record is malformed.");
            }
            var disk = ReadUInt16(archive, endOffset + 4);
            var centralDisk = ReadUInt16(archive, endOffset + 6);
            var diskEntries = ReadUInt16(archive, endOffset + 8);
            var entryCount = ReadUInt16(archive, endOffset + 10);
            var centralSize = ReadUInt32(archive, endOffset + 12);
            var centralOffset = (long)ReadUInt32(archive, endOffset + 16);
            if (disk != 0 || centralDisk != 0 || diskEntries != entryCount)
            {
                throw new InvalidDataException("Multi-disk ZIP archives are not supported.");
            }
            if (
                entryCount == ushort.MaxValue ||
                centralSize == uint.MaxValue ||
                centralOffset == uint.MaxValue ||
                centralOffset + centralSize > endOffset)
            {
                throw new InvalidDataException("ZIP64 or malformed central directories are not supported.");
            }
            if (entryCount > MaxMembers)
            {
                throw new InvalidDataException("The .pmworld archive contains too many members.");
            }

            var centralEnd = centralOffset + centralSize;
            var cursor = centralOffset;
            var seenPaths = new HashSet<string>(StringComparer.Ordinal);
            long totalUncompressedBytes = 0;
            for (var index = 0; index < entryCount; index += 1)
            {
                if (cursor + 46 > centralEnd || ReadUInt32(archive, (int)cursor) != CentralSignature)
                {
                    throw new InvalidDataException("A ZIP central-directory entry is malformed.");
                }

                var versionMadeBy = ReadUInt16(archive, (int)cursor + 4);
                var flags = ReadUInt16(archive, (int)cursor + 8);
                var compressionMethod = ReadUInt16(archive, (int)cursor + 10);
                var compressedSize = ReadUInt32(archive, (int)cursor + 20);
                var uncompressedSize = ReadUInt32(archive, (int)cursor + 24);
                var filenameLength = ReadUInt16(archive, (int)cursor + 28);
                var extraLength = ReadUInt16(archive, (int)cursor + 30);
                var commentLength = ReadUInt16(archive, (int)cursor + 32);
                var externalAttributes = ReadUInt32(archive, (int)cursor + 38);
                var localHeaderOffset = (long)ReadUInt32(archive, (int)cursor + 42);
                var headerLength = 46L + filenameLength + extraLength + commentLength;
                if (cursor + headerLength > centralEnd)
                {
                    throw new InvalidDataException("The ZIP central directory is truncated.");
                }
                if ((flags & 0x0001) != 0 || (flags & 0x0040) != 0)
                {
                    throw new InvalidDataException("Encrypted ZIP entries are not supported.");
                }
                if (compressionMethod != 0 && compressionMethod != 8)
                {
                    throw new InvalidDataException(
                        $"Unsupported ZIP compression method {compressionMethod}.");
                }

                var path = DecodeUtf8(archive, (int)cursor + 46, filenameLength, "A ZIP member path");
                NormalizeAndValidatePath(path);
                if (!seenPaths.Add(path))
                {
                    throw new InvalidDataException($"Duplicate archive member: {path}");
                }

                var hostSystem = versionMadeBy >> 8;
                var unixMode = (externalAttributes >> 16) & 0xffff;
                if (hostSystem == 3 && (unixMode & 0xf000) == 0xa000)
                {
                    throw new InvalidDataException($"Symbolic-link archive members are not supported: {path}");
                }
                if (uncompressedSize > MaxMemberBytes)
                {
                    throw new InvalidDataException($"Archive member exceeds the 10 MiB limit: {path}");
                }
                totalUncompressedBytes = checked(totalUncompressedBytes + uncompressedSize);
                if (totalUncompressedBytes > MaxTotalUncompressedBytes)
                {
                    throw new InvalidDataException("The .pmworld archive exceeds the 100 MiB uncompressed-size limit.");
                }
                if (uncompressedSize > 0 && compressedSize == 0)
                {
                    throw new InvalidDataException($"Archive member has an invalid compressed length: {path}");
                }
                if (compressedSize > 0 && (double)uncompressedSize / compressedSize > MaxCompressionRatio)
                {
                    throw new InvalidDataException($"Archive member has a suspicious compression ratio: {path}");
                }

                if (
                    localHeaderOffset + 30 > centralOffset ||
                    ReadUInt32(archive, (int)localHeaderOffset) != LocalSignature)
                {
                    throw new InvalidDataException($"Archive member has an invalid local header: {path}");
                }
                var localFlags = ReadUInt16(archive, (int)localHeaderOffset + 6);
                var localMethod = ReadUInt16(archive, (int)localHeaderOffset + 8);
                var localNameLength = ReadUInt16(archive, (int)localHeaderOffset + 26);
                var localExtraLength = ReadUInt16(archive, (int)localHeaderOffset + 28);
                var localNameEnd = localHeaderOffset + 30 + localNameLength;
                var localDataEnd = localNameEnd + localExtraLength + compressedSize;
                if (localDataEnd > centralOffset)
                {
                    throw new InvalidDataException($"Archive member exceeds the local-data boundary: {path}");
                }
                var localPath = DecodeUtf8(
                    archive,
                    (int)localHeaderOffset + 30,
                    localNameLength,
                    "A local ZIP member path");
                if (localPath != path || localFlags != flags || localMethod != compressionMethod)
                {
                    throw new InvalidDataException(
                        $"Archive member local metadata does not match its directory entry: {path}");
                }

                cursor += headerLength;
            }
            if (cursor != centralEnd)
            {
                throw new InvalidDataException("The ZIP central-directory length is inconsistent.");
            }
        }

        private static string DecodeUtf8(byte[] value, int offset, int length, string context)
        {
            try
            {
                return new UTF8Encoding(false, true).GetString(value, offset, length);
            }
            catch (DecoderFallbackException)
            {
                throw new InvalidDataException($"{context} is not valid UTF-8.");
            }
        }

        private static ushort ReadUInt16(byte[] value, int offset)
        {
            if (offset < 0 || offset + 2 > value.Length)
            {
                throw new InvalidDataException("The ZIP structure is truncated.");
            }
            return (ushort)(value[offset] | (value[offset + 1] << 8));
        }

        private static uint ReadUInt32(byte[] value, int offset)
        {
            if (offset < 0 || offset + 4 > value.Length)
            {
                throw new InvalidDataException("The ZIP structure is truncated.");
            }
            return (uint)(
                value[offset] |
                (value[offset + 1] << 8) |
                (value[offset + 2] << 16) |
                (value[offset + 3] << 24));
        }

        private static string ComputeSha256(byte[] bytes)
        {
            using (var hash = SHA256.Create())
            {
                var digest = hash.ComputeHash(bytes);
                return BitConverter.ToString(digest).Replace("-", string.Empty).ToLowerInvariant();
            }
        }
    }
}
