#include "PlanetMakerArchiveReader.h"

#include "Dom/JsonObject.h"
#include "HAL/FileManager.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"

THIRD_PARTY_INCLUDES_START
#include "openssl/sha.h"
#include "zlib.h"
THIRD_PARTY_INCLUDES_END

namespace
{
    constexpr uint32 LocalSignature = 0x04034b50;
    constexpr uint32 CentralSignature = 0x02014b50;
    constexpr uint32 EndSignature = 0x06054b50;

    bool Read16(const TArray<uint8>& Bytes, int64 Offset, uint16& Out)
    {
        if (Offset < 0 || Offset + 2 > Bytes.Num()) return false;
        Out = static_cast<uint16>(Bytes[Offset] | (Bytes[Offset + 1] << 8));
        return true;
    }

    bool Read32(const TArray<uint8>& Bytes, int64 Offset, uint32& Out)
    {
        if (Offset < 0 || Offset + 4 > Bytes.Num()) return false;
        Out = static_cast<uint32>(Bytes[Offset]) |
            (static_cast<uint32>(Bytes[Offset + 1]) << 8) |
            (static_cast<uint32>(Bytes[Offset + 2]) << 16) |
            (static_cast<uint32>(Bytes[Offset + 3]) << 24);
        return true;
    }

    bool IsStrictUtf8(const uint8* Data, int32 Length)
    {
        int32 Index = 0;
        while (Index < Length)
        {
            const uint8 Lead = Data[Index++];
            if (Lead <= 0x7f) continue;
            int32 Continuations = 0;
            uint32 CodePoint = 0;
            if (Lead >= 0xc2 && Lead <= 0xdf) { Continuations = 1; CodePoint = Lead & 0x1f; }
            else if (Lead >= 0xe0 && Lead <= 0xef) { Continuations = 2; CodePoint = Lead & 0x0f; }
            else if (Lead >= 0xf0 && Lead <= 0xf4) { Continuations = 3; CodePoint = Lead & 0x07; }
            else return false;
            if (Index + Continuations > Length) return false;
            for (int32 Count = 0; Count < Continuations; ++Count)
            {
                const uint8 Next = Data[Index++];
                if ((Next & 0xc0) != 0x80) return false;
                CodePoint = (CodePoint << 6) | (Next & 0x3f);
            }
            if ((Continuations == 2 && CodePoint < 0x800) ||
                (Continuations == 3 && CodePoint < 0x10000) ||
                (CodePoint >= 0xd800 && CodePoint <= 0xdfff) || CodePoint > 0x10ffff)
            {
                return false;
            }
        }
        return true;
    }

    bool DecodeUtf8(const uint8* Data, int32 Length, FString& Out)
    {
        if (!IsStrictUtf8(Data, Length)) return false;
        const FUTF8ToTCHAR Converter(reinterpret_cast<const ANSICHAR*>(Data), Length);
        Out = FString(Converter.Length(), Converter.Get());
        return true;
    }

    bool ValidatePath(const FString& Path)
    {
        if (Path.IsEmpty() || Path.StartsWith(TEXT("/")) || Path.StartsWith(TEXT("\\")) ||
            Path.Contains(TEXT("\\")) || (Path.Len() >= 2 && FChar::IsAlpha(Path[0]) && Path[1] == TEXT(':')))
        {
            return false;
        }
        TArray<FString> Segments;
        Path.ParseIntoArray(Segments, TEXT("/"), false);
        if (Segments.Num() == 0 || Segments.Num() > 4) return false;
        for (const FString& Segment : Segments)
        {
            if (Segment.IsEmpty() || Segment == TEXT(".") || Segment == TEXT("..")) return false;
        }
        return true;
    }

    FString HashBytes(const TArray<uint8>& Bytes)
    {
        uint8 Digest[SHA256_DIGEST_LENGTH];
        SHA256(Bytes.GetData(), Bytes.Num(), Digest);
        return BytesToHex(Digest, SHA256_DIGEST_LENGTH).ToLower();
    }

    bool InflateRaw(const uint8* Source, uint32 SourceSize, uint32 ExpectedSize, TArray<uint8>& Out)
    {
        Out.SetNumUninitialized(ExpectedSize);
        z_stream Stream = {};
        Stream.next_in = const_cast<Bytef*>(reinterpret_cast<const Bytef*>(Source));
        Stream.avail_in = SourceSize;
        Stream.next_out = reinterpret_cast<Bytef*>(Out.GetData());
        Stream.avail_out = ExpectedSize;
        if (inflateInit2(&Stream, -MAX_WBITS) != Z_OK) return false;
        const int Result = inflate(&Stream, Z_FINISH);
        inflateEnd(&Stream);
        return Result == Z_STREAM_END && Stream.total_out == ExpectedSize && Stream.total_in == SourceSize;
    }

    bool ArchiveFail(FText& Error, const FString& Message)
    {
        Error = FText::FromString(Message);
        return false;
    }
}

bool FPlanetMakerArchiveReader::Read(
    const FString& SourcePath,
    FPlanetMakerArchiveContents& OutContents,
    FText& OutError)
{
    OutContents = {};
    const int64 Size = IFileManager::Get().FileSize(*SourcePath);
    if (Size < 0) return ArchiveFail(OutError, TEXT("The selected source file does not exist."));
    if (Size > MaxCompressedBytes) return ArchiveFail(OutError, TEXT("The selected archive exceeds the 25 MiB compressed limit."));

    TArray<uint8> Bytes;
    if (!FFileHelper::LoadFileToArray(Bytes, *SourcePath)) return ArchiveFail(OutError, TEXT("Could not read the selected source file."));
    if (FPaths::GetExtension(SourcePath, true).ToLower() == TEXT(".json"))
    {
        if (!DecodeUtf8(Bytes.GetData(), Bytes.Num(), OutContents.WorldJson)) return ArchiveFail(OutError, TEXT("world.json is not strict UTF-8."));
        OutContents.Members.Add(TEXT("world.json"), MoveTemp(Bytes));
        OutContents.Fingerprint = HashBytes(OutContents.Members[TEXT("world.json")]);
        return true;
    }
    return ReadZip(Bytes, OutContents, OutError);
}

bool FPlanetMakerArchiveReader::ReadZip(
    const TArray<uint8>& Archive,
    FPlanetMakerArchiveContents& OutContents,
    FText& OutError)
{
    int64 EndOffset = INDEX_NONE;
    const int64 SearchStart = FMath::Max<int64>(0, Archive.Num() - 65557);
    for (int64 Offset = Archive.Num() - 22; Offset >= SearchStart; --Offset)
    {
        uint32 Signature = 0;
        if (Read32(Archive, Offset, Signature) && Signature == EndSignature) { EndOffset = Offset; break; }
    }
    if (EndOffset == INDEX_NONE) return ArchiveFail(OutError, TEXT("The file is not a valid ZIP archive."));

    uint16 Disk = 0, CentralDisk = 0, DiskEntries = 0, EntryCount = 0, CommentLength = 0;
    uint32 CentralSize = 0, CentralOffset = 0;
    if (!Read16(Archive, EndOffset + 4, Disk) || !Read16(Archive, EndOffset + 6, CentralDisk) ||
        !Read16(Archive, EndOffset + 8, DiskEntries) || !Read16(Archive, EndOffset + 10, EntryCount) ||
        !Read32(Archive, EndOffset + 12, CentralSize) || !Read32(Archive, EndOffset + 16, CentralOffset) ||
        !Read16(Archive, EndOffset + 20, CommentLength) || EndOffset + 22 + CommentLength != Archive.Num())
    {
        return ArchiveFail(OutError, TEXT("The ZIP end record is malformed."));
    }
    if (Disk != 0 || CentralDisk != 0 || DiskEntries != EntryCount) return ArchiveFail(OutError, TEXT("Multi-disk ZIP archives are not supported."));
    if (EntryCount == 0xffff || CentralSize == 0xffffffff || CentralOffset == 0xffffffff) return ArchiveFail(OutError, TEXT("ZIP64 archives are not supported."));
    if (EntryCount == 0 || EntryCount > MaxEntries) return ArchiveFail(OutError, TEXT("The archive member count is outside the allowed range."));
    if (static_cast<int64>(CentralOffset) + CentralSize > EndOffset) return ArchiveFail(OutError, TEXT("The ZIP central directory is malformed."));

    int64 Cursor = CentralOffset;
    int64 TotalUncompressed = 0;
    TSet<FString> Seen;
    for (uint16 Index = 0; Index < EntryCount; ++Index)
    {
        uint32 Signature = 0, CompressedSize = 0, UncompressedSize = 0, ExternalAttributes = 0, LocalOffset = 0;
        uint16 VersionMade = 0, Flags = 0, Method = 0, NameLength = 0, ExtraLength = 0, EntryCommentLength = 0;
        if (!Read32(Archive, Cursor, Signature) || Signature != CentralSignature ||
            !Read16(Archive, Cursor + 4, VersionMade) || !Read16(Archive, Cursor + 8, Flags) ||
            !Read16(Archive, Cursor + 10, Method) || !Read32(Archive, Cursor + 20, CompressedSize) ||
            !Read32(Archive, Cursor + 24, UncompressedSize) || !Read16(Archive, Cursor + 28, NameLength) ||
            !Read16(Archive, Cursor + 30, ExtraLength) || !Read16(Archive, Cursor + 32, EntryCommentLength) ||
            !Read32(Archive, Cursor + 38, ExternalAttributes) || !Read32(Archive, Cursor + 42, LocalOffset) ||
            Cursor + 46 + NameLength + ExtraLength + EntryCommentLength > Archive.Num())
        {
            return ArchiveFail(OutError, TEXT("A ZIP central-directory entry is malformed."));
        }
        if ((Flags & 1) != 0) return ArchiveFail(OutError, TEXT("Encrypted ZIP entries are not supported."));
        if (Method != 0 && Method != 8) return ArchiveFail(OutError, TEXT("A ZIP entry uses an unsupported compression method."));
        if ((VersionMade >> 8) == 3 && ((ExternalAttributes >> 16) & 0170000) == 0120000) return ArchiveFail(OutError, TEXT("Symlink-like ZIP entries are not supported."));
        if (UncompressedSize > MaxMemberBytes) return ArchiveFail(OutError, TEXT("A ZIP member exceeds the 10 MiB limit."));
        TotalUncompressed += UncompressedSize;
        if (TotalUncompressed > MaxTotalUncompressedBytes) return ArchiveFail(OutError, TEXT("The archive exceeds the 100 MiB uncompressed limit."));
        if ((CompressedSize == 0 && UncompressedSize > 0) ||
            (CompressedSize > 0 && static_cast<double>(UncompressedSize) / CompressedSize > MaxCompressionRatio))
        {
            return ArchiveFail(OutError, TEXT("A ZIP member has a suspicious compression ratio."));
        }

        FString Name;
        if (!DecodeUtf8(Archive.GetData() + Cursor + 46, NameLength, Name) || !ValidatePath(Name)) return ArchiveFail(OutError, TEXT("A ZIP member has an unsafe or non-UTF-8 path."));
        if (Seen.Contains(Name)) return ArchiveFail(OutError, TEXT("The ZIP archive contains a duplicate member path."));
        Seen.Add(Name);

        uint32 LocalSignatureValue = 0;
        uint16 LocalFlags = 0, LocalMethod = 0, LocalNameLength = 0, LocalExtraLength = 0;
        if (!Read32(Archive, LocalOffset, LocalSignatureValue) || LocalSignatureValue != LocalSignature ||
            !Read16(Archive, LocalOffset + 6, LocalFlags) || !Read16(Archive, LocalOffset + 8, LocalMethod) ||
            !Read16(Archive, LocalOffset + 26, LocalNameLength) || !Read16(Archive, LocalOffset + 28, LocalExtraLength))
        {
            return ArchiveFail(OutError, TEXT("A ZIP local header is malformed."));
        }
        const int64 DataOffset = static_cast<int64>(LocalOffset) + 30 + LocalNameLength + LocalExtraLength;
        if (LocalFlags != Flags || LocalMethod != Method || DataOffset + CompressedSize > Archive.Num()) return ArchiveFail(OutError, TEXT("A ZIP local header does not match its central entry."));
        FString LocalName;
        if (!DecodeUtf8(Archive.GetData() + LocalOffset + 30, LocalNameLength, LocalName) || LocalName != Name) return ArchiveFail(OutError, TEXT("A ZIP local member name does not match its central entry."));

        TArray<uint8> Member;
        if (Method == 0)
        {
            if (CompressedSize != UncompressedSize) return ArchiveFail(OutError, TEXT("A stored ZIP member has inconsistent sizes."));
            Member.Append(Archive.GetData() + DataOffset, UncompressedSize);
        }
        else if (!InflateRaw(Archive.GetData() + DataOffset, CompressedSize, UncompressedSize, Member))
        {
            return ArchiveFail(OutError, TEXT("A compressed ZIP member could not be decoded."));
        }
        OutContents.Members.Add(Name, MoveTemp(Member));
        Cursor += 46 + NameLength + ExtraLength + EntryCommentLength;
    }
    if (Cursor != static_cast<int64>(CentralOffset) + CentralSize) return ArchiveFail(OutError, TEXT("The ZIP central-directory length is inconsistent."));
    return ValidateManifest(OutContents, OutError);
}

bool FPlanetMakerArchiveReader::ValidateManifest(FPlanetMakerArchiveContents& Contents, FText& OutError)
{
    const TArray<uint8>* ManifestBytes = Contents.Members.Find(TEXT("manifest.json"));
    if (!ManifestBytes) return ArchiveFail(OutError, TEXT("The archive is missing manifest.json."));
    FString ManifestJson;
    if (!DecodeUtf8(ManifestBytes->GetData(), ManifestBytes->Num(), ManifestJson)) return ArchiveFail(OutError, TEXT("manifest.json is not strict UTF-8."));
    TSharedPtr<FJsonObject> Manifest;
    if (!FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(ManifestJson), Manifest) || !Manifest.IsValid()) return ArchiveFail(OutError, TEXT("manifest.json is not valid JSON."));
    FString ArchiveFormat;
    int32 ArchiveFormatVersion = 0;
    int32 WorldFormatVersion = 0;
    if (!Manifest->TryGetStringField(TEXT("format"), ArchiveFormat) ||
        ArchiveFormat != TEXT("planet-maker-world-archive") ||
        !Manifest->TryGetNumberField(TEXT("formatVersion"), ArchiveFormatVersion) ||
        ArchiveFormatVersion != 1 ||
        !Manifest->TryGetNumberField(TEXT("worldFormatVersion"), WorldFormatVersion) ||
        WorldFormatVersion != 1)
    {
        return ArchiveFail(OutError, TEXT("The archive or world format identity/version is unsupported."));
    }

    const TArray<TSharedPtr<FJsonValue>>* RequiredEntries = nullptr;
    if (!Manifest->TryGetArrayField(TEXT("requiredEntries"), RequiredEntries) || !RequiredEntries)
    {
        return ArchiveFail(OutError, TEXT("manifest.json is missing requiredEntries."));
    }
    TSet<FString> RequiredPaths;
    for (const TSharedPtr<FJsonValue>& Value : *RequiredEntries)
    {
        FString Path;
        if (!Value.IsValid() || !Value->TryGetString(Path) || !ValidatePath(Path) || RequiredPaths.Contains(Path))
        {
            return ArchiveFail(OutError, TEXT("manifest.json contains an invalid or duplicate requiredEntries path."));
        }
        RequiredPaths.Add(Path);
    }

    const TArray<TSharedPtr<FJsonValue>>* Entries = nullptr;
    if (!Manifest->TryGetArrayField(TEXT("entries"), Entries) || !Entries) return ArchiveFail(OutError, TEXT("manifest.json is missing entries."));
    TSet<FString> Declared;
    TSet<FString> RequiredEntryFlags;
    for (const TSharedPtr<FJsonValue>& Value : *Entries)
    {
        const TSharedPtr<FJsonObject> Entry = Value.IsValid() ? Value->AsObject() : nullptr;
        if (!Entry.IsValid()) return ArchiveFail(OutError, TEXT("manifest.json contains an invalid entry declaration."));
        FString Path;
        FString ExpectedHash;
        FString MediaType;
        double ExpectedSize = -1;
        bool bRequired = false;
        if (!Entry->TryGetStringField(TEXT("path"), Path) ||
            !ValidatePath(Path) || Path == TEXT("manifest.json") || Declared.Contains(Path) ||
            !Entry->TryGetStringField(TEXT("mediaType"), MediaType) || MediaType.IsEmpty() ||
            !Entry->TryGetStringField(TEXT("sha256"), ExpectedHash) || ExpectedHash.Len() != 64 ||
            !Entry->TryGetNumberField(TEXT("byteLength"), ExpectedSize) ||
            !FMath::IsFinite(ExpectedSize) || ExpectedSize < 0 || ExpectedSize > MaxMemberBytes ||
            ExpectedSize != static_cast<double>(static_cast<int64>(ExpectedSize)) ||
            !Entry->TryGetBoolField(TEXT("required"), bRequired))
        {
            return ArchiveFail(OutError, TEXT("manifest.json contains an invalid or duplicate entry declaration."));
        }
        const TArray<uint8>* Member = Contents.Members.Find(Path);
        if (!Member || Member->Num() != static_cast<int64>(ExpectedSize) || HashBytes(*Member) != ExpectedHash.ToLower()) return ArchiveFail(OutError, TEXT("A manifest member is missing or does not match its size/hash."));
        Declared.Add(Path);
        if (bRequired) RequiredEntryFlags.Add(Path);
    }
    for (const TPair<FString, TArray<uint8>>& Pair : Contents.Members)
    {
        if (Pair.Key != TEXT("manifest.json") && !Declared.Contains(Pair.Key)) return ArchiveFail(OutError, TEXT("The ZIP contains a member not declared by the manifest."));
    }
    for (const FString& Path : RequiredPaths)
    {
        if (!Contents.Members.Contains(Path) ||
            (Path != TEXT("manifest.json") &&
             (!Declared.Contains(Path) || !RequiredEntryFlags.Contains(Path))))
        {
            return ArchiveFail(OutError, FString::Printf(
                TEXT("manifest.json marks missing or non-required member %s as required."),
                *Path));
        }
    }

    const TCHAR* Required[] = {
        TEXT("manifest.json"),
        TEXT("world.json"),
        TEXT("schemas/pmworld.schema.json"),
        TEXT("map/map.svg"),
        TEXT("documents/world-bible.md")
    };
    for (const TCHAR* Path : Required)
    {
        if (!RequiredPaths.Contains(Path) ||
            (FCString::Strcmp(Path, TEXT("manifest.json")) != 0 &&
             (!Declared.Contains(Path) || !RequiredEntryFlags.Contains(Path))))
        {
            return ArchiveFail(OutError, FString::Printf(
                TEXT("The archive manifest does not mark required member %s as required."),
                Path));
        }
    }
    const TArray<uint8>& WorldBytes = Contents.Members[TEXT("world.json")];
    if (!DecodeUtf8(WorldBytes.GetData(), WorldBytes.Num(), Contents.WorldJson)) return ArchiveFail(OutError, TEXT("world.json is not strict UTF-8."));
    Contents.Fingerprint = HashBytes(Contents.Members[TEXT("manifest.json")]);
    return true;
}
