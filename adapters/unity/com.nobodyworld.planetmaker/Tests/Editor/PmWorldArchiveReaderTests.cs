using System;
using System.IO;
using System.IO.Compression;
using System.Text;
using NUnit.Framework;
using UnityEditor.PackageManager;

namespace Nobodyworld.PlanetMaker.Editor.Tests
{
    public sealed class PmWorldArchiveReaderTests
    {
        private string temporaryDirectory = string.Empty;

        [SetUp]
        public void SetUp()
        {
            temporaryDirectory = Path.Combine(Path.GetTempPath(), "planet-maker-unity-tests", Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(temporaryDirectory);
        }

        [TearDown]
        public void TearDown()
        {
            if (Directory.Exists(temporaryDirectory))
            {
                Directory.Delete(temporaryDirectory, recursive: true);
            }
        }

        [Test]
        public void ReadsAValidPortableWorldArchive()
        {
            var path = FixturePath();

            var contents = PmWorldArchiveReader.Read(path);

            Assert.That(contents.Header.format, Is.EqualTo("planet-maker-world"));
            Assert.That(contents.Header.formatVersion, Is.EqualTo(1));
            Assert.That(contents.Header.project.projectName, Is.EqualTo("Tír Solais Δ"));
            Assert.That(contents.Header.project.seed, Is.EqualTo("planet-maker-top-down-demo-v1"));
            Assert.That(contents.Fingerprint, Has.Length.EqualTo(64));
            Assert.That(contents.Document.spatial.regions, Has.Length.GreaterThanOrEqualTo(2));
            Assert.That(contents.Document.spatial.settlements, Has.Length.GreaterThanOrEqualTo(3));
            Assert.That(contents.Document.spatial.routes, Has.Length.GreaterThanOrEqualTo(2));
        }

        [Test]
        public void AcceptsSchemaFourAndRetainsRawWorldStudioJson()
        {
            var fixturePath = FixturePath();
            var contents = PmWorldArchiveReader.Read(fixturePath);
            string expectedWorldJson;
            using (var archive = ZipFile.OpenRead(fixturePath))
            using (var stream = archive.GetEntry("world.json").Open())
            using (var reader = new StreamReader(stream, new UTF8Encoding(false, true)))
            {
                expectedWorldJson = reader.ReadToEnd();
            }

            Assert.That(contents.Header.formatVersion, Is.EqualTo(1));
            Assert.That(contents.Document.project.worldSchemaVersion, Is.EqualTo(4));
            Assert.That(contents.Document.project.storageSchemaVersion, Is.EqualTo(4));
            Assert.That(contents.WorldJson, Is.EqualTo(expectedWorldJson));
            Assert.That(contents.WorldJson, Does.Contain("\"worldStudio\""));
            Assert.That(contents.WorldJson, Does.Contain("\"openQuestions\""));
        }

        [Test]
        public void RejectsPathTraversal()
        {
            var path = CreateArchive(archive =>
            {
                AddRequiredMembers(archive);
                AddText(archive, "../outside.txt", "unsafe");
            });

            var exception = Assert.Throws<InvalidDataException>(() => PmWorldArchiveReader.Read(path));
            Assert.That(exception?.Message, Does.Contain("Unsafe"));
        }

        [Test]
        public void RejectsDuplicateMembers()
        {
            var path = CreateArchive(archive =>
            {
                AddRequiredMembers(archive);
                AddText(archive, "world.json", ValidWorldJson());
            });

            var exception = Assert.Throws<InvalidDataException>(() => PmWorldArchiveReader.Read(path));
            Assert.That(exception?.Message, Does.Contain("Duplicate"));
        }

        [Test]
        public void RejectsMissingRequiredMembers()
        {
            var path = CreateArchive(archive =>
            {
                AddText(archive, "manifest.json", "{}");
                AddText(archive, "world.json", ValidWorldJson());
            });

            var exception = Assert.Throws<InvalidDataException>(() => PmWorldArchiveReader.Read(path));
            Assert.That(exception?.Message, Does.Contain("missing"));
        }

        [Test]
        public void RejectsEncryptedMemberFlagsDuringCentralDirectoryPreflight()
        {
            var bytes = File.ReadAllBytes(FixturePath());
            var centralOffset = FindSignature(bytes, 0x02014b50);
            Assert.That(centralOffset, Is.GreaterThanOrEqualTo(0));
            var localOffset = (int)ReadUInt32(bytes, centralOffset + 42);
            bytes[centralOffset + 8] |= 1;
            bytes[localOffset + 6] |= 1;
            var exception = Assert.Throws<InvalidDataException>(() =>
                PmWorldArchiveReader.ValidateZipPreflight(bytes));
            Assert.That(exception?.Message, Does.Contain("Encrypted"));
        }

        [Test]
        public void RejectsBackslashMemberPathDuringCentralDirectoryPreflight()
        {
            var path = CreateArchive(archive => AddText(archive, "map\\map.svg", "<svg />"));

            var exception = Assert.Throws<InvalidDataException>(() =>
                PmWorldArchiveReader.ValidateZipPreflight(File.ReadAllBytes(path)));

            Assert.That(exception?.Message, Does.Contain("Unsafe"));
        }

        [Test]
        public void RejectsUnsupportedCompressionMethodDuringCentralDirectoryPreflight()
        {
            var bytes = File.ReadAllBytes(FixturePath());
            var centralOffset = FindSignature(bytes, 0x02014b50);
            Assert.That(centralOffset, Is.GreaterThanOrEqualTo(0));
            var localOffset = (int)ReadUInt32(bytes, centralOffset + 42);
            WriteUInt16(bytes, centralOffset + 10, 99);
            WriteUInt16(bytes, localOffset + 8, 99);

            var exception = Assert.Throws<InvalidDataException>(() =>
                PmWorldArchiveReader.ValidateZipPreflight(bytes));

            Assert.That(exception?.Message, Does.Contain("Unsupported ZIP compression method"));
        }

        private string CreateArchive(Action<ZipArchive> build)
        {
            var path = Path.Combine(temporaryDirectory, "fixture.pmworld");
            using (var stream = File.Create(path))
            using (var archive = new ZipArchive(stream, ZipArchiveMode.Create, leaveOpen: false))
            {
                build(archive);
            }
            return path;
        }

        private static void AddRequiredMembers(ZipArchive archive)
        {
            AddText(archive, "manifest.json", "{}");
            AddText(archive, "world.json", ValidWorldJson());
            AddText(archive, "schemas/pmworld.schema.json", "{}");
            AddText(archive, "map/map.svg", "<svg xmlns=\"http://www.w3.org/2000/svg\" />");
            AddText(archive, "documents/world-bible.md", "# Test World\n");
        }

        private static string ValidWorldJson()
        {
            return "{\"format\":\"planet-maker-world\",\"formatVersion\":1,\"project\":{\"id\":\"project-test\",\"projectName\":\"Test World\",\"seed\":\"test-seed\"}}";
        }

        private static string FixturePath()
        {
            var package = PackageInfo.FindForAssembly(typeof(PmWorldArchiveReader).Assembly);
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

        private static void AddText(ZipArchive archive, string path, string contents)
        {
            var entry = archive.CreateEntry(path, CompressionLevel.Optimal);
            using (var stream = entry.Open())
            using (var writer = new StreamWriter(stream, new UTF8Encoding(false)))
            {
                writer.Write(contents);
            }
        }

        private static int FindSignature(byte[] bytes, uint signature)
        {
            for (var index = 0; index <= bytes.Length - 4; index += 1)
            {
                if (ReadUInt32(bytes, index) == signature)
                {
                    return index;
                }
            }
            return -1;
        }

        private static uint ReadUInt32(byte[] bytes, int offset)
        {
            return (uint)(
                bytes[offset] |
                (bytes[offset + 1] << 8) |
                (bytes[offset + 2] << 16) |
                (bytes[offset + 3] << 24));
        }

        private static void WriteUInt16(byte[] bytes, int offset, ushort value)
        {
            bytes[offset] = (byte)(value & 0xff);
            bytes[offset + 1] = (byte)((value >> 8) & 0xff);
        }
    }
}
