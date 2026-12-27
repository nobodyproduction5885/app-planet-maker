#if WITH_DEV_AUTOMATION_TESTS

#include "PlanetMakerArchiveReader.h"
#include "PlanetMakerImporter.h"

#include "Interfaces/IPluginManager.h"
#include "AssetRegistry/AssetRegistryModule.h"
#include "Camera/CameraComponent.h"
#include "Dom/JsonObject.h"
#include "Engine/StaticMeshActor.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/FloatingPawnMovement.h"
#include "GameFramework/PlayerStart.h"
#include "Misc/AutomationTest.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "PlanetMakerTopDownActors.h"
#include "PlanetMakerWorldData.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "Serialization/JsonWriter.h"

namespace
{
    uint32 ReadUInt32(const TArray<uint8>& Bytes, int32 Offset)
    {
        return static_cast<uint32>(Bytes[Offset]) |
            (static_cast<uint32>(Bytes[Offset + 1]) << 8) |
            (static_cast<uint32>(Bytes[Offset + 2]) << 16) |
            (static_cast<uint32>(Bytes[Offset + 3]) << 24);
    }

    void WriteUInt32(TArray<uint8>& Bytes, int32 Offset, uint32 Value)
    {
        Bytes[Offset] = static_cast<uint8>(Value & 0xff);
        Bytes[Offset + 1] = static_cast<uint8>((Value >> 8) & 0xff);
        Bytes[Offset + 2] = static_cast<uint8>((Value >> 16) & 0xff);
        Bytes[Offset + 3] = static_cast<uint8>((Value >> 24) & 0xff);
    }

    void AppendUInt16(TArray<uint8>& Bytes, uint16 Value)
    {
        Bytes.Add(static_cast<uint8>(Value & 0xff));
        Bytes.Add(static_cast<uint8>((Value >> 8) & 0xff));
    }

    void AppendUInt32(TArray<uint8>& Bytes, uint32 Value)
    {
        Bytes.Add(static_cast<uint8>(Value & 0xff));
        Bytes.Add(static_cast<uint8>((Value >> 8) & 0xff));
        Bytes.Add(static_cast<uint8>((Value >> 16) & 0xff));
        Bytes.Add(static_cast<uint8>((Value >> 24) & 0xff));
    }

    TArray<uint8> Utf8Bytes(const FString& Value)
    {
        FTCHARToUTF8 Converter(*Value);
        TArray<uint8> Bytes;
        Bytes.Append(reinterpret_cast<const uint8*>(Converter.Get()), Converter.Length());
        return Bytes;
    }

    FString WriteSingleStoredMemberArchive(const FString& Filename, const FString& ManifestJson)
    {
        const TArray<uint8> Name = Utf8Bytes(TEXT("manifest.json"));
        const TArray<uint8> Data = Utf8Bytes(ManifestJson);
        TArray<uint8> Archive;

        AppendUInt32(Archive, 0x04034b50);
        AppendUInt16(Archive, 20);
        AppendUInt16(Archive, 0);
        AppendUInt16(Archive, 0);
        AppendUInt16(Archive, 0);
        AppendUInt16(Archive, 0);
        AppendUInt32(Archive, 0);
        AppendUInt32(Archive, Data.Num());
        AppendUInt32(Archive, Data.Num());
        AppendUInt16(Archive, Name.Num());
        AppendUInt16(Archive, 0);
        Archive.Append(Name);
        Archive.Append(Data);

        const uint32 CentralOffset = Archive.Num();
        AppendUInt32(Archive, 0x02014b50);
        AppendUInt16(Archive, 20);
        AppendUInt16(Archive, 20);
        AppendUInt16(Archive, 0);
        AppendUInt16(Archive, 0);
        AppendUInt16(Archive, 0);
        AppendUInt16(Archive, 0);
        AppendUInt32(Archive, 0);
        AppendUInt32(Archive, Data.Num());
        AppendUInt32(Archive, Data.Num());
        AppendUInt16(Archive, Name.Num());
        AppendUInt16(Archive, 0);
        AppendUInt16(Archive, 0);
        AppendUInt16(Archive, 0);
        AppendUInt16(Archive, 0);
        AppendUInt32(Archive, 0);
        AppendUInt32(Archive, 0);
        Archive.Append(Name);

        const uint32 CentralSize = Archive.Num() - CentralOffset;
        AppendUInt32(Archive, 0x06054b50);
        AppendUInt16(Archive, 0);
        AppendUInt16(Archive, 0);
        AppendUInt16(Archive, 1);
        AppendUInt16(Archive, 1);
        AppendUInt32(Archive, CentralSize);
        AppendUInt32(Archive, CentralOffset);
        AppendUInt16(Archive, 0);

        const FString Path = FPaths::Combine(FPaths::ProjectIntermediateDir(), Filename);
        FFileHelper::SaveArrayToFile(Archive, *Path);
        return Path;
    }

    int32 FindCentralEntry(const TArray<uint8>& Bytes, const ANSICHAR* Name, int32 NameLength)
    {
        for (int32 Offset = 0; Offset + 46 + NameLength <= Bytes.Num(); ++Offset)
        {
            if (ReadUInt32(Bytes, Offset) == 0x02014b50 &&
                FMemory::Memcmp(Bytes.GetData() + Offset + 46, Name, NameLength) == 0)
            {
                return Offset;
            }
        }
        return INDEX_NONE;
    }

    FString FixturePath()
    {
        const FString ProjectFixture = FPaths::ConvertRelativePathToFull(
            FPaths::Combine(FPaths::ProjectDir(), TEXT("Fixtures"), TEXT("pmworld"), TEXT("top-down-demo.pmworld")));
        if (FPaths::FileExists(ProjectFixture)) return ProjectFixture;
        const TSharedPtr<IPlugin> Plugin = IPluginManager::Get().FindPlugin(TEXT("PlanetMaker"));
        return FPaths::ConvertRelativePathToFull(
            FPaths::Combine(
                Plugin->GetBaseDir(),
                TEXT(".."), TEXT(".."), TEXT(".."),
                TEXT("fixtures"), TEXT("pmworld"), TEXT("top-down-demo.pmworld")));
    }
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(
    FPlanetMakerReadsCanonicalArchive,
    "PlanetMaker.Import.Archive.ReadsCanonicalFixture",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)

bool FPlanetMakerReadsCanonicalArchive::RunTest(const FString& Parameters)
{
    FPlanetMakerArchiveContents Contents;
    FText Error;
    const bool bRead = FPlanetMakerArchiveReader::Read(FixturePath(), Contents, Error);
    TestTrue(TEXT("Reads the exact shared .pmworld fixture"), bRead);
    if (!bRead)
    {
        AddError(Error.ToString());
        return false;
    }
    TestTrue(TEXT("Contains validated world JSON"), Contents.WorldJson.Contains(TEXT("pmworld-top-down-demo")));
    TestEqual(TEXT("Contains ten canonical members"), Contents.Members.Num(), 10);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(
    FPlanetMakerRejectsUnsupportedManifestWorldFormat,
    "PlanetMaker.Import.Archive.RejectsUnsupportedManifestWorldFormat",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)

bool FPlanetMakerRejectsUnsupportedManifestWorldFormat::RunTest(const FString& Parameters)
{
    const FString Path = WriteSingleStoredMemberArchive(
        TEXT("PlanetMakerUnsupportedWorldFormat.pmworld"),
        TEXT("{\"format\":\"planet-maker-world-archive\",\"formatVersion\":1,\"worldFormatVersion\":2,\"requiredEntries\":[],\"entries\":[]}"));
    FPlanetMakerArchiveContents Contents;
    FText Error;
    TestFalse(TEXT("Rejects unsupported manifest worldFormatVersion"),
        FPlanetMakerArchiveReader::Read(Path, Contents, Error));
    TestTrue(TEXT("Reports unsupported format/version"),
        Error.ToString().Contains(TEXT("format identity/version"), ESearchCase::IgnoreCase));
    IFileManager::Get().Delete(*Path, false, true);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(
    FPlanetMakerRejectsIncompleteManifestRequiredEntries,
    "PlanetMaker.Import.Archive.RejectsIncompleteManifestRequiredEntries",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)

bool FPlanetMakerRejectsIncompleteManifestRequiredEntries::RunTest(const FString& Parameters)
{
    const FString Path = WriteSingleStoredMemberArchive(
        TEXT("PlanetMakerIncompleteRequiredEntries.pmworld"),
        TEXT("{\"format\":\"planet-maker-world-archive\",\"formatVersion\":1,\"worldFormatVersion\":1,\"requiredEntries\":[],\"entries\":[]}"));
    FPlanetMakerArchiveContents Contents;
    FText Error;
    TestFalse(TEXT("Rejects requiredEntries that omit canonical required members"),
        FPlanetMakerArchiveReader::Read(Path, Contents, Error));
    TestTrue(TEXT("Reports missing required declaration"),
        Error.ToString().Contains(TEXT("does not mark required member"), ESearchCase::IgnoreCase));
    IFileManager::Get().Delete(*Path, false, true);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(
    FPlanetMakerRejectsEncryptedArchive,
    "PlanetMaker.Import.Security.RejectsEncryptedMember",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)

bool FPlanetMakerRejectsEncryptedArchive::RunTest(const FString& Parameters)
{
    TArray<uint8> Bytes;
    TestTrue(TEXT("Reads fixture bytes"), FFileHelper::LoadFileToArray(Bytes, *FixturePath()));
    int32 CentralOffset = INDEX_NONE;
    for (int32 Offset = 0; Offset + 46 <= Bytes.Num(); ++Offset)
    {
        if (ReadUInt32(Bytes, Offset) == 0x02014b50) { CentralOffset = Offset; break; }
    }
    TestTrue(TEXT("Finds central entry"), CentralOffset != INDEX_NONE);
    if (CentralOffset == INDEX_NONE) return false;
    const int32 LocalOffset = static_cast<int32>(ReadUInt32(Bytes, CentralOffset + 42));
    Bytes[CentralOffset + 8] |= 1;
    Bytes[LocalOffset + 6] |= 1;
    const FString Path = FPaths::Combine(FPaths::ProjectIntermediateDir(), TEXT("PlanetMakerEncrypted.pmworld"));
    TestTrue(TEXT("Writes temporary encrypted fixture"), FFileHelper::SaveArrayToFile(Bytes, *Path));
    FPlanetMakerArchiveContents Contents;
    FText Error;
    TestFalse(TEXT("Rejects encrypted member before extraction"), FPlanetMakerArchiveReader::Read(Path, Contents, Error));
    TestTrue(TEXT("Reports encryption"), Error.ToString().Contains(TEXT("Encrypted")));
    IFileManager::Get().Delete(*Path, false, true);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(
    FPlanetMakerRejectsTraversalArchive,
    "PlanetMaker.Import.Security.RejectsTraversalPath",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)

bool FPlanetMakerRejectsTraversalArchive::RunTest(const FString& Parameters)
{
    TArray<uint8> Bytes;
    TestTrue(TEXT("Reads fixture bytes"), FFileHelper::LoadFileToArray(Bytes, *FixturePath()));
    const ANSICHAR Original[] = "map/map.svg";
    const ANSICHAR Unsafe[] = "../evil.svg";
    int32 Replacements = 0;
    for (int32 Offset = 0; Offset + 11 <= Bytes.Num(); ++Offset)
    {
        if (FMemory::Memcmp(Bytes.GetData() + Offset, Original, 11) == 0)
        {
            FMemory::Memcpy(Bytes.GetData() + Offset, Unsafe, 11);
            ++Replacements;
        }
    }
    TestTrue(TEXT("Rewrites local and central names"), Replacements >= 2);
    const FString Path = FPaths::Combine(FPaths::ProjectIntermediateDir(), TEXT("PlanetMakerTraversal.pmworld"));
    TestTrue(TEXT("Writes temporary traversal fixture"), FFileHelper::SaveArrayToFile(Bytes, *Path));
    FPlanetMakerArchiveContents Contents;
    FText Error;
    TestFalse(TEXT("Rejects traversal before extraction"), FPlanetMakerArchiveReader::Read(Path, Contents, Error));
    TestTrue(TEXT("Reports unsafe path"), Error.ToString().Contains(TEXT("unsafe"), ESearchCase::IgnoreCase));
    IFileManager::Get().Delete(*Path, false, true);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(
    FPlanetMakerRejectsDuplicateArchiveMember,
    "PlanetMaker.Import.Security.RejectsDuplicateMember",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)

bool FPlanetMakerRejectsDuplicateArchiveMember::RunTest(const FString& Parameters)
{
    TArray<uint8> Bytes;
    TestTrue(TEXT("Reads fixture bytes"), FFileHelper::LoadFileToArray(Bytes, *FixturePath()));
    const ANSICHAR Original[] = "map/grid.json";
    const ANSICHAR Duplicate[] = "manifest.json";
    int32 Replacements = 0;
    for (int32 Offset = 0; Offset + 13 <= Bytes.Num(); ++Offset)
    {
        if (FMemory::Memcmp(Bytes.GetData() + Offset, Original, 13) == 0)
        {
            FMemory::Memcpy(Bytes.GetData() + Offset, Duplicate, 13);
            ++Replacements;
        }
    }
    TestTrue(TEXT("Rewrites both local and central names"), Replacements >= 2);
    const FString Path = FPaths::Combine(FPaths::ProjectIntermediateDir(), TEXT("PlanetMakerDuplicate.pmworld"));
    TestTrue(TEXT("Writes duplicate-member fixture"), FFileHelper::SaveArrayToFile(Bytes, *Path));
    FPlanetMakerArchiveContents Contents;
    FText Error;
    TestFalse(TEXT("Rejects duplicate member"), FPlanetMakerArchiveReader::Read(Path, Contents, Error));
    TestTrue(TEXT("Reports duplicate member"), Error.ToString().Contains(TEXT("duplicate"), ESearchCase::IgnoreCase));
    IFileManager::Get().Delete(*Path, false, true);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(
    FPlanetMakerRejectsLengthMismatch,
    "PlanetMaker.Import.Security.RejectsLengthMismatch",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)

bool FPlanetMakerRejectsLengthMismatch::RunTest(const FString& Parameters)
{
    TArray<uint8> Bytes;
    TestTrue(TEXT("Reads fixture bytes"), FFileHelper::LoadFileToArray(Bytes, *FixturePath()));
    const int32 CentralOffset = FindCentralEntry(Bytes, "world.json", 10);
    TestTrue(TEXT("Finds world.json central entry"), CentralOffset != INDEX_NONE);
    if (CentralOffset == INDEX_NONE) return false;
    WriteUInt32(Bytes, CentralOffset + 24, ReadUInt32(Bytes, CentralOffset + 24) + 1);
    const FString Path = FPaths::Combine(FPaths::ProjectIntermediateDir(), TEXT("PlanetMakerLengthMismatch.pmworld"));
    TestTrue(TEXT("Writes length-mismatch fixture"), FFileHelper::SaveArrayToFile(Bytes, *Path));
    FPlanetMakerArchiveContents Contents;
    FText Error;
    TestFalse(TEXT("Rejects inconsistent member length"), FPlanetMakerArchiveReader::Read(Path, Contents, Error));
    IFileManager::Get().Delete(*Path, false, true);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(
    FPlanetMakerRejectsSchemaAndCrossReference,
    "PlanetMaker.Import.Validation.RejectsSchemaAndCrossReference",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)

bool FPlanetMakerRejectsSchemaAndCrossReference::RunTest(const FString& Parameters)
{
    FPlanetMakerArchiveContents Contents;
    FText ReadError;
    TestTrue(TEXT("Reads canonical archive for JSON mutation"), FPlanetMakerArchiveReader::Read(FixturePath(), Contents, ReadError));
    TSharedPtr<FJsonObject> Root;
    TestTrue(TEXT("Parses canonical world JSON"), FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Contents.WorldJson), Root));
    if (!Root.IsValid()) return false;
    const TSharedPtr<FJsonObject>* Spatial = nullptr;
    const TArray<TSharedPtr<FJsonValue>>* Settlements = nullptr;
    TestTrue(TEXT("Finds spatial object"), Root->TryGetObjectField(TEXT("spatial"), Spatial));
    TestTrue(TEXT("Finds settlements"), Spatial && (*Spatial)->TryGetArrayField(TEXT("settlements"), Settlements));
    if (!Spatial || !Settlements || Settlements->Num() == 0) return false;
    (*Settlements)[0]->AsObject()->SetStringField(TEXT("regionId"), TEXT("missing-region"));
    FString InvalidJson;
    TSharedRef<TJsonWriter<>> Writer = TJsonWriterFactory<>::Create(&InvalidJson);
    TestTrue(TEXT("Serializes invalid cross-reference fixture"), FJsonSerializer::Serialize(Root.ToSharedRef(), Writer));
    const FString Path = FPaths::Combine(FPaths::ProjectIntermediateDir(), TEXT("PlanetMakerInvalidCrossReference.json"));
    TestTrue(TEXT("Writes invalid cross-reference fixture"), FFileHelper::SaveStringToFile(InvalidJson, *Path, FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM));
    const FPlanetMakerImportResult Result = FPlanetMakerImporter::ImportPackage(Path, TEXT("/Game/PlanetMaker/RejectedAutomation"));
    TestFalse(TEXT("Rejects unknown region reference"), Result.bSucceeded);
    TestTrue(TEXT("Reports unknown region"), Result.Error.ToString().Contains(TEXT("unknown region"), ESearchCase::IgnoreCase));
    IFileManager::Get().Delete(*Path, false, true);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(
    FPlanetMakerPreservesCanonicalWorldStudioRawJson,
    "PlanetMaker.Import.Validation.PreservesCanonicalWorldStudioRawJson",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)

bool FPlanetMakerPreservesCanonicalWorldStudioRawJson::RunTest(const FString& Parameters)
{
    FPlanetMakerArchiveContents Contents;
    FText ReadError;
    TestTrue(TEXT("Reads the canonical schema-v4 archive"),
        FPlanetMakerArchiveReader::Read(FixturePath(), Contents, ReadError));
    if (Contents.WorldJson.IsEmpty())
    {
        AddError(ReadError.ToString());
        return false;
    }

    TSharedPtr<FJsonObject> Root;
    TestTrue(TEXT("Parses canonical schema-v4 world JSON"),
        FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Contents.WorldJson), Root));
    const TSharedPtr<FJsonObject>* Project = nullptr;
    TestTrue(TEXT("Finds canonical project metadata"),
        Root.IsValid() && Root->TryGetObjectField(TEXT("project"), Project));
    if (!Root.IsValid() || !Project || !Project->IsValid()) return false;
    int32 WorldSchemaVersion = 0;
    int32 StorageSchemaVersion = 0;
    TestTrue(TEXT("Reads canonical World Studio world schema version"),
        (*Project)->TryGetNumberField(TEXT("worldSchemaVersion"), WorldSchemaVersion));
    TestTrue(TEXT("Reads canonical World Studio storage schema version"),
        (*Project)->TryGetNumberField(TEXT("storageSchemaVersion"), StorageSchemaVersion));
    TestEqual(TEXT("Canonical fixture uses world schema v4"), WorldSchemaVersion, 4);
    TestEqual(TEXT("Canonical fixture uses storage schema v4"), StorageSchemaVersion, 4);

    const FString GeneratedRoot = TEXT("/Game/PlanetMaker/SchemaFourAutomation");
    const FString WorldPath = GeneratedRoot /
        TEXT("pmworld-top-down-demo/Data/DA_PlanetMakerWorld.DA_PlanetMakerWorld");
    const FPlanetMakerImportResult First = FPlanetMakerImporter::ImportPackage(FixturePath(), GeneratedRoot);
    TestTrue(TEXT("Imports the canonical schema-v4 fixture"), First.bSucceeded);
    if (!First.bSucceeded)
    {
        AddError(First.Error.ToString());
        return false;
    }

    UPlanetMakerWorldData* WorldAsset = LoadObject<UPlanetMakerWorldData>(
        nullptr, *WorldPath);
    TestNotNull(TEXT("Loads canonical schema-v4 generated world Data Asset"), WorldAsset);
    if (!WorldAsset) return false;
    TestEqual(TEXT("Preserves the exact canonical raw world.json"),
        WorldAsset->RawWorldJson, Contents.WorldJson);
    TestTrue(TEXT("Retains canonical World Studio snapshots"),
        WorldAsset->RawWorldJson.Contains(TEXT("\"snapshots\"")));
    TestTrue(TEXT("Retains canonical World Studio branches"),
        WorldAsset->RawWorldJson.Contains(TEXT("\"branches\"")));
    TestTrue(TEXT("Retains canonical World Studio questions"),
        WorldAsset->RawWorldJson.Contains(TEXT("\"openQuestions\"")));

    const FPlanetMakerImportResult CanonicalReimport = FPlanetMakerImporter::ImportPackage(
        FixturePath(), GeneratedRoot);
    TestTrue(TEXT("Reimports the canonical schema-v4 fixture"), CanonicalReimport.bSucceeded);
    if (!CanonicalReimport.bSucceeded)
    {
        AddError(CanonicalReimport.Error.ToString());
        return false;
    }
    WorldAsset = LoadObject<UPlanetMakerWorldData>(nullptr, *WorldPath);
    TestNotNull(TEXT("Reloads the canonical World Studio Data Asset after reimport"), WorldAsset);
    if (!WorldAsset) return false;
    TestEqual(TEXT("Reimport preserves the exact canonical raw world.json"),
        WorldAsset->RawWorldJson, Contents.WorldJson);

    const TSharedPtr<FJsonObject>* Studio = nullptr;
    TestTrue(TEXT("Finds canonical World Studio metadata"),
        (*Project)->TryGetObjectField(TEXT("worldStudio"), Studio));
    if (!Studio || !Studio->IsValid()) return false;
    const TArray<TSharedPtr<FJsonValue>>* Snapshots = nullptr;
    const TArray<TSharedPtr<FJsonValue>>* Branches = nullptr;
    const TArray<TSharedPtr<FJsonValue>>* Questions = nullptr;
    TestTrue(TEXT("Canonical World Studio includes snapshot metadata"),
        (*Studio)->TryGetArrayField(TEXT("snapshots"), Snapshots) && Snapshots->Num() > 0);
    TestTrue(TEXT("Canonical World Studio includes branch metadata"),
        (*Studio)->TryGetArrayField(TEXT("branches"), Branches) && Branches->Num() > 0);
    TestTrue(TEXT("Canonical World Studio includes question metadata"),
        (*Studio)->TryGetArrayField(TEXT("openQuestions"), Questions) && Questions->Num() > 0);
    TSharedPtr<FJsonObject> FutureMetadata = MakeShared<FJsonObject>();
    FutureMetadata->SetStringField(TEXT("revision"), TEXT("future-studio-v5"));
    FutureMetadata->SetStringField(TEXT("opaquePayload"), TEXT("Adapters must retain this field verbatim."));
    (*Studio)->SetObjectField(TEXT("futureStudioMetadata"), FutureMetadata);

    FString FutureWorldJson;
    TSharedRef<TJsonWriter<>> Writer = TJsonWriterFactory<>::Create(&FutureWorldJson);
    TestTrue(TEXT("Serializes canonical world with an unknown future Studio field"),
        FJsonSerializer::Serialize(Root.ToSharedRef(), Writer));
    const FString FuturePath = FPaths::Combine(
        FPaths::ProjectIntermediateDir(),
        TEXT("PlanetMakerCanonicalFutureStudio.json"));
    TestTrue(TEXT("Writes a temporary canonical world with future Studio metadata"),
        FFileHelper::SaveStringToFile(
            FutureWorldJson,
            *FuturePath,
            FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM));

    const FPlanetMakerImportResult FutureImport = FPlanetMakerImporter::ImportPackage(
        FuturePath, GeneratedRoot);
    TestTrue(TEXT("Imports an unknown future Studio field without parsing it"), FutureImport.bSucceeded);
    if (!FutureImport.bSucceeded)
    {
        AddError(FutureImport.Error.ToString());
        IFileManager::Get().Delete(*FuturePath, false, true);
        return false;
    }
    WorldAsset = LoadObject<UPlanetMakerWorldData>(nullptr, *WorldPath);
    TestNotNull(TEXT("Loads the future Studio world Data Asset"), WorldAsset);
    if (!WorldAsset)
    {
        IFileManager::Get().Delete(*FuturePath, false, true);
        return false;
    }
    TestEqual(TEXT("Preserves the exact raw JSON with the unknown future Studio field"),
        WorldAsset->RawWorldJson, FutureWorldJson);
    TestTrue(TEXT("Retains the unknown future Studio field"),
        WorldAsset->RawWorldJson.Contains(TEXT("\"futureStudioMetadata\"")));
    TestTrue(TEXT("Retains the opaque future Studio value"),
        WorldAsset->RawWorldJson.Contains(TEXT("future-studio-v5")));

    const FPlanetMakerImportResult FutureReimport = FPlanetMakerImporter::ImportPackage(
        FuturePath, GeneratedRoot);
    TestTrue(TEXT("Reimports the unknown future Studio field"), FutureReimport.bSucceeded);
    if (!FutureReimport.bSucceeded)
    {
        AddError(FutureReimport.Error.ToString());
        IFileManager::Get().Delete(*FuturePath, false, true);
        return false;
    }
    WorldAsset = LoadObject<UPlanetMakerWorldData>(nullptr, *WorldPath);
    TestNotNull(TEXT("Reloads the future Studio Data Asset after reimport"), WorldAsset);
    if (WorldAsset)
    {
        TestEqual(TEXT("Future Studio reimport preserves the exact raw JSON"),
            WorldAsset->RawWorldJson, FutureWorldJson);
    }
    IFileManager::Get().Delete(*FuturePath, false, true);
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(
    FPlanetMakerGeneratesCanonicalWorldTransactionally,
    "PlanetMaker.Import.Generation.CanonicalWorldAndTransactionalReimport",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::EngineFilter)

bool FPlanetMakerGeneratesCanonicalWorldTransactionally::RunTest(const FString& Parameters)
{
    const FString GeneratedRoot = TEXT("/Game/PlanetMaker/GeneratedAutomation");
    const FString FinalRoot = GeneratedRoot / TEXT("pmworld-top-down-demo");
    const FString WorldPath = FinalRoot / TEXT("Data/DA_PlanetMakerWorld.DA_PlanetMakerWorld");
    const FString LevelPath = FinalRoot / TEXT("Levels/L_PlanetMakerGenerated.L_PlanetMakerGenerated");

    const FPlanetMakerImportResult First = FPlanetMakerImporter::ImportPackage(FixturePath(), GeneratedRoot);
    TestTrue(TEXT("Canonical fixture import succeeds"), First.bSucceeded);
    if (!First.bSucceeded)
    {
        AddError(First.Error.ToString());
        return false;
    }
    TestEqual(TEXT("Generated world path is stable"), First.GeneratedAssetPath, WorldPath);
    TestEqual(TEXT("Generated level path is stable"), First.GeneratedLevelPath, LevelPath);

    FAssetRegistryModule& Registry = FModuleManager::LoadModuleChecked<FAssetRegistryModule>(TEXT("AssetRegistry"));
    TArray<FAssetData> Assets;
    Registry.Get().GetAssetsByPath(*FinalRoot, Assets, true);
    TestEqual(TEXT("World, entity Data Assets, and level are generated"), Assets.Num(), 26);

    UPlanetMakerWorldData* WorldAsset = LoadObject<UPlanetMakerWorldData>(nullptr, *WorldPath);
    TestNotNull(TEXT("Loads generated world Data Asset"), WorldAsset);
    if (!WorldAsset) return false;
    TestEqual(TEXT("Project ID matches fixture"), WorldAsset->ProjectId, FString(TEXT("pmworld-top-down-demo")));
    TestEqual(TEXT("Seed matches fixture"), WorldAsset->Seed, FString(TEXT("planet-maker-top-down-demo-v1")));
    TestEqual(TEXT("Region count matches fixture"), WorldAsset->Regions.Num(), 3);
    TestEqual(TEXT("Settlement count matches fixture"), WorldAsset->Settlements.Num(), 3);
    TestEqual(TEXT("Route count matches fixture"), WorldAsset->Routes.Num(), 2);
    TestEqual(TEXT("POI count including spawn matches fixture"), WorldAsset->PointsOfInterest.Num(), 16);
    TestEqual(TEXT("Grid cell count matches fixture"), WorldAsset->GridCells.Num(), 4096);
    TestEqual(TEXT("First region stable ID matches fixture"), WorldAsset->Regions[0].StableId, FString(TEXT("continent-l1-1")));
    TestEqual(TEXT("First route stable ID matches fixture"), WorldAsset->Routes[0].StableId, FString(TEXT("route-fixture-1")));
    const FString OriginalFingerprint = WorldAsset->ImportMetadata.PackageFingerprint;

    UWorld* GeneratedWorld = LoadObject<UWorld>(nullptr, *LevelPath);
    TestNotNull(TEXT("Loads generated level"), GeneratedWorld);
    if (!GeneratedWorld) return false;
    int32 RegionActors = 0;
    int32 RouteActors = 0;
    int32 SettlementActors = 0;
    int32 PoiActors = 0;
    int32 PlayerStarts = 0;
    int32 BlockingGroundActors = 0;
    for (TActorIterator<AActor> It(GeneratedWorld); It; ++It)
    {
        AActor* Actor = *It;
        if (Actor->IsA<APlanetMakerRegionVolume>()) ++RegionActors;
        if (Actor->IsA<APlanetMakerRouteActor>()) ++RouteActors;
        if (Actor->IsA<APlayerStart>()) ++PlayerStarts;
        if (const AStaticMeshActor* Ground = Cast<AStaticMeshActor>(Actor))
        {
            if (Ground->GetStaticMeshComponent()->GetCollisionProfileName() == TEXT("BlockAll")) ++BlockingGroundActors;
        }
        if (const APlanetMakerPlaceholderActor* Placeholder = Cast<APlanetMakerPlaceholderActor>(Actor))
        {
            const UPlanetMakerGeneratedComponent* Marker = Placeholder->FindComponentByClass<UPlanetMakerGeneratedComponent>();
            if (Marker && Marker->SemanticKey.StartsWith(TEXT("settlement."))) ++SettlementActors;
            if (Marker && Marker->SemanticKey.StartsWith(TEXT("poi."))) ++PoiActors;
        }
    }
    TestEqual(TEXT("Generated region volume count"), RegionActors, 3);
    TestEqual(TEXT("Generated spline route count"), RouteActors, 2);
    TestEqual(TEXT("Generated settlement actor count"), SettlementActors, 3);
    TestEqual(TEXT("Generated non-spawn POI actor count"), PoiActors, 15);
    TestEqual(TEXT("Generated PlayerStart count"), PlayerStarts, 1);
    TestEqual(TEXT("Generated blocking ground count"), BlockingGroundActors, 1);
    TestTrue(TEXT("Generated level uses Planet Maker game mode"), GeneratedWorld->GetWorldSettings()->DefaultGameMode.Get() == APlanetMakerGameMode::StaticClass());
    const APlanetMakerGameMode* GameModeDefaults = GetDefault<APlanetMakerGameMode>();
    TestTrue(TEXT("Game mode selects top-down pawn"), GameModeDefaults->DefaultPawnClass.Get() == APlanetMakerTopDownPawn::StaticClass());
    TestTrue(TEXT("Game mode selects Planet Maker controller"), GameModeDefaults->PlayerControllerClass.Get() == APlanetMakerPlayerController::StaticClass());
    const APlanetMakerTopDownPawn* PawnDefaults = GetDefault<APlanetMakerTopDownPawn>();
    TestNotNull(TEXT("Top-down pawn has movement component"), PawnDefaults->FindComponentByClass<UFloatingPawnMovement>());
    TestNotNull(TEXT("Top-down pawn has follow camera"), PawnDefaults->FindComponentByClass<UCameraComponent>());

    UPlanetMakerAssetBindingProfile* BindingProfile = LoadObject<UPlanetMakerAssetBindingProfile>(
        nullptr, TEXT("/Game/PlanetMaker/Bindings/pmworld-top-down-demo.DA_PlanetMakerBindings"));
    TestNotNull(TEXT("Creates project-owned binding profile once"), BindingProfile);
    const int32 BindingCount = BindingProfile ? BindingProfile->Bindings.Num() : INDEX_NONE;

    const FPlanetMakerImportResult Second = FPlanetMakerImporter::ImportPackage(FixturePath(), GeneratedRoot);
    TestTrue(TEXT("Stable-ID reimport succeeds"), Second.bSucceeded);
    Assets.Reset();
    Registry.Get().GetAssetsByPath(*FinalRoot, Assets, true);
    TestEqual(TEXT("Stable-ID reimport does not duplicate assets"), Assets.Num(), 26);
    UPlanetMakerAssetBindingProfile* ReimportedBindingProfile = LoadObject<UPlanetMakerAssetBindingProfile>(
        nullptr, TEXT("/Game/PlanetMaker/Bindings/pmworld-top-down-demo.DA_PlanetMakerBindings"));
    TestEqual(TEXT("Reimport leaves binding profile unchanged"), ReimportedBindingProfile ? ReimportedBindingProfile->Bindings.Num() : INDEX_NONE, BindingCount);

    const FPlanetMakerImportResult Failed = FPlanetMakerImporter::ImportPackage(FixturePath(), GeneratedRoot, true);
    TestFalse(TEXT("Injected pre-commit failure is reported"), Failed.bSucceeded);
    UPlanetMakerWorldData* WorldAfterFailure = LoadObject<UPlanetMakerWorldData>(nullptr, *WorldPath);
    TestNotNull(TEXT("Previous generated world remains after failure"), WorldAfterFailure);
    if (WorldAfterFailure)
    {
        TestEqual(TEXT("Previous generated fingerprint is intact after failure"), WorldAfterFailure->ImportMetadata.PackageFingerprint, OriginalFingerprint);
    }
    Assets.Reset();
    Registry.Get().GetAssetsByPath(*FinalRoot, Assets, true);
    TestEqual(TEXT("Previous generated asset set remains after failure"), Assets.Num(), 26);
    return true;
}

#endif
