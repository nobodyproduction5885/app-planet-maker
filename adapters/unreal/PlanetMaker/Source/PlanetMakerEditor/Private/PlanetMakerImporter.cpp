#include "PlanetMakerImporter.h"

#include "AssetRegistry/AssetRegistryModule.h"
#include "AssetToolsModule.h"
#include "Dom/JsonObject.h"
#include "Engine/StaticMeshActor.h"
#include "Engine/World.h"
#include "Factories/WorldFactory.h"
#include "GameFramework/PlayerStart.h"
#include "Internationalization/Regex.h"
#include "IAssetTools.h"
#include "Misc/PackageName.h"
#include "Misc/Paths.h"
#include "ObjectTools.h"
#include "PlanetMakerArchiveReader.h"
#include "PlanetMakerTopDownActors.h"
#include "PlanetMakerWorldData.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "UObject/Package.h"
#include "UObject/SavePackage.h"
#include "UObject/SoftObjectPath.h"

namespace
{
    struct FParsedWorld
    {
        int32 FormatVersion = 0;
        FString ProjectId;
        FString ProjectName;
        FString Seed;
        int32 GridWidth = 0;
        int32 GridHeight = 0;
        TArray<FPlanetMakerRegion> Regions;
        TArray<FPlanetMakerSettlement> Settlements;
        TArray<FPlanetMakerRoute> Routes;
        TArray<FPlanetMakerPointOfInterest> PointsOfInterest;
        TArray<FPlanetMakerGridCell> GridCells;
        TArray<FPlanetMakerAssetBinding> Bindings;
    };

    bool Fail(FText& Error, const FString& Message)
    {
        Error = FText::FromString(Message);
        return false;
    }

    bool ReadString(const TSharedPtr<FJsonObject>& Object, const TCHAR* Field, FString& Out, FText& Error)
    {
        if (!Object.IsValid() || !Object->TryGetStringField(Field, Out) || Out.IsEmpty())
        {
            return Fail(Error, FString::Printf(TEXT("world.json is missing non-empty string %s."), Field));
        }
        return true;
    }

    bool ReadPoint(const TSharedPtr<FJsonObject>& Object, FPlanetMakerPoint& Out, FText& Error)
    {
        if (!Object.IsValid() || !Object->TryGetNumberField(TEXT("x"), Out.X) ||
            !Object->TryGetNumberField(TEXT("y"), Out.Y) || !FMath::IsFinite(Out.X) ||
            !FMath::IsFinite(Out.Y) || Out.X < 0.0 || Out.X > 100.0 || Out.Y < 0.0 || Out.Y > 100.0)
        {
            return Fail(Error, TEXT("A spatial coordinate is outside the normalized 0..100 bounds."));
        }
        return true;
    }

    bool ReadTags(const TSharedPtr<FJsonObject>& Object, TArray<FString>& Out, FText& Error)
    {
        const TArray<TSharedPtr<FJsonValue>>* Values = nullptr;
        if (!Object->TryGetArrayField(TEXT("tags"), Values) || !Values) return true;
        for (const TSharedPtr<FJsonValue>& Value : *Values)
        {
            FString Tag;
            if (!Value.IsValid() || !Value->TryGetString(Tag)) return Fail(Error, TEXT("A spatial tag is not a string."));
            Out.Add(Tag);
        }
        return true;
    }

    bool ValidSemanticKey(const FString& Value)
    {
        const FRegexPattern Pattern(TEXT("^[a-z0-9]+(?:[.-][a-z0-9]+)*$"));
        FRegexMatcher Matcher(Pattern, Value);
        return Value.Len() <= 100 && Matcher.FindNext() && Matcher.GetMatchBeginning() == 0 && Matcher.GetMatchEnding() == Value.Len();
    }

    bool ReadEntityBase(
        const TSharedPtr<FJsonObject>& Object,
        FString& StableId,
        FString& Name,
        FString& SemanticKey,
        TSet<FString>& Ids,
        FText& Error)
    {
        if (!ReadString(Object, TEXT("id"), StableId, Error) || !ReadString(Object, TEXT("name"), Name, Error) ||
            !ReadString(Object, TEXT("semanticKey"), SemanticKey, Error)) return false;
        if (StableId.Len() > 100 || Ids.Contains(StableId)) return Fail(Error, TEXT("Spatial entity IDs must be unique and at most 100 characters."));
        if (!ValidSemanticKey(SemanticKey)) return Fail(Error, TEXT("A spatial semantic key is invalid."));
        Ids.Add(StableId);
        return true;
    }

    bool ParseWorld(const FString& Json, FParsedWorld& Out, FText& Error)
    {
        TSharedPtr<FJsonObject> Root;
        if (!FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Json), Root) || !Root.IsValid()) return Fail(Error, TEXT("world.json is not valid JSON."));
        FString Format;
        if (!Root->TryGetStringField(TEXT("format"), Format) || Format != TEXT("planet-maker-world") ||
            !Root->TryGetNumberField(TEXT("formatVersion"), Out.FormatVersion) || Out.FormatVersion != 1)
        {
            return Fail(Error, TEXT("world.json has an unsupported format identity or version."));
        }
        const TSharedPtr<FJsonObject>* Project = nullptr;
        if (!Root->TryGetObjectField(TEXT("project"), Project) || !Project || !Project->IsValid() ||
            !ReadString(*Project, TEXT("id"), Out.ProjectId, Error) ||
            !ReadString(*Project, TEXT("projectName"), Out.ProjectName, Error) ||
            !ReadString(*Project, TEXT("seed"), Out.Seed, Error)) return false;
        int32 WorldVersion = 0, StorageVersion = 0;
        if (!(*Project)->TryGetNumberField(TEXT("worldSchemaVersion"), WorldVersion) ||
            !(*Project)->TryGetNumberField(TEXT("storageSchemaVersion"), StorageVersion) ||
            !((WorldVersion == 3 && StorageVersion == 3) ||
              (WorldVersion == 4 && StorageVersion == 4)))
        {
            return Fail(
                Error,
                TEXT("The Unreal adapter requires matching world and storage schema version 3 or 4."));
        }

        // The adapter consumes only the portable engine-facing fields below. Unknown portable
        // metadata, including project.worldStudio, remains intact in RawWorldJson and does not
        // acquire Unreal-native behavior during import.

        const TSharedPtr<FJsonObject>* Spatial = nullptr;
        if (!Root->TryGetObjectField(TEXT("spatial"), Spatial) || !Spatial || !Spatial->IsValid()) return Fail(Error, TEXT("world.json is missing spatial data."));
        TSet<FString> Ids;
        TSet<FString> RegionIds;
        const TArray<TSharedPtr<FJsonValue>>* Values = nullptr;

        if (!(*Spatial)->TryGetArrayField(TEXT("regions"), Values) || !Values || Values->Num() > 10000) return Fail(Error, TEXT("spatial.regions is missing or too large."));
        for (const TSharedPtr<FJsonValue>& Value : *Values)
        {
            const TSharedPtr<FJsonObject> Object = Value.IsValid() ? Value->AsObject() : nullptr;
            FPlanetMakerRegion Item;
            if (!ReadEntityBase(Object, Item.StableId, Item.Name, Item.SemanticKey, Ids, Error) || !ReadTags(Object, Item.Tags, Error)) return false;
            const TArray<TSharedPtr<FJsonValue>>* Points = nullptr;
            if (!Object->TryGetArrayField(TEXT("polygon"), Points) || !Points || Points->Num() < 3 || Points->Num() > 256) return Fail(Error, TEXT("A region polygon must contain 3..256 points."));
            for (const TSharedPtr<FJsonValue>& PointValue : *Points)
            {
                FPlanetMakerPoint Point;
                if (!ReadPoint(PointValue.IsValid() ? PointValue->AsObject() : nullptr, Point, Error)) return false;
                Item.Polygon.Add(Point);
            }
            RegionIds.Add(Item.StableId);
            Out.Regions.Add(MoveTemp(Item));
        }

        if (!(*Spatial)->TryGetArrayField(TEXT("settlements"), Values) || !Values || Values->Num() > 10000) return Fail(Error, TEXT("spatial.settlements is missing or too large."));
        for (const TSharedPtr<FJsonValue>& Value : *Values)
        {
            const TSharedPtr<FJsonObject> Object = Value.IsValid() ? Value->AsObject() : nullptr;
            FPlanetMakerSettlement Item;
            if (!ReadEntityBase(Object, Item.StableId, Item.Name, Item.SemanticKey, Ids, Error) ||
                !ReadString(Object, TEXT("regionId"), Item.RegionId, Error) || !ReadString(Object, TEXT("scale"), Item.Scale, Error) ||
                !ReadTags(Object, Item.Tags, Error)) return false;
            const TSharedPtr<FJsonObject>* Position = nullptr;
            if (!Object->TryGetObjectField(TEXT("position"), Position) || !Position || !ReadPoint(*Position, Item.Position, Error)) return false;
            if (!RegionIds.Contains(Item.RegionId)) return Fail(Error, TEXT("A settlement references an unknown region."));
            Out.Settlements.Add(MoveTemp(Item));
        }

        if (!(*Spatial)->TryGetArrayField(TEXT("routes"), Values) || !Values || Values->Num() > 10000) return Fail(Error, TEXT("spatial.routes is missing or too large."));
        for (const TSharedPtr<FJsonValue>& Value : *Values)
        {
            const TSharedPtr<FJsonObject> Object = Value.IsValid() ? Value->AsObject() : nullptr;
            FPlanetMakerRoute Item;
            if (!ReadEntityBase(Object, Item.StableId, Item.Name, Item.SemanticKey, Ids, Error) ||
                !ReadString(Object, TEXT("kind"), Item.Kind, Error) ||
                !Object->TryGetNumberField(TEXT("traversalCost"), Item.TraversalCost) || !FMath::IsFinite(Item.TraversalCost) || Item.TraversalCost <= 0.0) return Fail(Error, TEXT("A route has invalid traversal data."));
            const TArray<TSharedPtr<FJsonValue>>* Points = nullptr;
            if (!Object->TryGetArrayField(TEXT("path"), Points) || !Points || Points->Num() < 2 || Points->Num() > 10000) return Fail(Error, TEXT("A route path must contain 2..10000 points."));
            for (const TSharedPtr<FJsonValue>& PointValue : *Points)
            {
                FPlanetMakerPoint Point;
                if (!ReadPoint(PointValue.IsValid() ? PointValue->AsObject() : nullptr, Point, Error)) return false;
                Item.Path.Add(Point);
            }
            Out.Routes.Add(MoveTemp(Item));
        }

        if (!(*Spatial)->TryGetArrayField(TEXT("pointsOfInterest"), Values) || !Values || Values->Num() > 10000) return Fail(Error, TEXT("spatial.pointsOfInterest is missing or too large."));
        for (const TSharedPtr<FJsonValue>& Value : *Values)
        {
            const TSharedPtr<FJsonObject> Object = Value.IsValid() ? Value->AsObject() : nullptr;
            FPlanetMakerPointOfInterest Item;
            if (!ReadEntityBase(Object, Item.StableId, Item.Name, Item.SemanticKey, Ids, Error) ||
                !ReadString(Object, TEXT("kind"), Item.Kind, Error) || !Object->TryGetNumberField(TEXT("dangerLevel"), Item.DangerLevel) ||
                Item.DangerLevel < 0 || Item.DangerLevel > 10 || !ReadTags(Object, Item.Tags, Error)) return Fail(Error, TEXT("A point of interest has invalid fields."));
            const TSharedPtr<FJsonObject>* Position = nullptr;
            if (!Object->TryGetObjectField(TEXT("position"), Position) || !Position || !ReadPoint(*Position, Item.Position, Error)) return false;
            Out.PointsOfInterest.Add(MoveTemp(Item));
        }

        const TSharedPtr<FJsonObject>* Grid = nullptr;
        if (!(*Spatial)->TryGetObjectField(TEXT("grid"), Grid) || !Grid ||
            !(*Grid)->TryGetNumberField(TEXT("width"), Out.GridWidth) || !(*Grid)->TryGetNumberField(TEXT("height"), Out.GridHeight) ||
            Out.GridWidth < 8 || Out.GridWidth > 128 || Out.GridHeight < 8 || Out.GridHeight > 128 ||
            !(*Grid)->TryGetArrayField(TEXT("cells"), Values) || !Values || Values->Num() > 16384)
        {
            return Fail(Error, TEXT("The spatial grid is missing or outside the 8..128 limits."));
        }
        TSet<int64> CellCoordinates;
        for (const TSharedPtr<FJsonValue>& Value : *Values)
        {
            const TSharedPtr<FJsonObject> Object = Value.IsValid() ? Value->AsObject() : nullptr;
            FPlanetMakerGridCell Item;
            if (!Object.IsValid() || !Object->TryGetNumberField(TEXT("x"), Item.X) || !Object->TryGetNumberField(TEXT("y"), Item.Y) ||
                Item.X < 0 || Item.X >= Out.GridWidth || Item.Y < 0 || Item.Y >= Out.GridHeight ||
                !ReadString(Object, TEXT("terrain"), Item.Terrain, Error) || !ReadString(Object, TEXT("semanticKey"), Item.SemanticKey, Error) ||
                !ValidSemanticKey(Item.SemanticKey) || !Object->TryGetBoolField(TEXT("walkable"), Item.bWalkable) ||
                !Object->TryGetNumberField(TEXT("movementCost"), Item.MovementCost) || !FMath::IsFinite(Item.MovementCost) || Item.MovementCost < 0.0)
            {
                return Fail(Error, TEXT("A grid cell is invalid or out of bounds."));
            }
            Object->TryGetStringField(TEXT("regionId"), Item.RegionId);
            if (!Item.RegionId.IsEmpty() && !RegionIds.Contains(Item.RegionId)) return Fail(Error, TEXT("A grid cell references an unknown region."));
            const int64 CoordinateKey = static_cast<int64>(Item.Y) * Out.GridWidth + Item.X;
            if (CellCoordinates.Contains(CoordinateKey)) return Fail(Error, TEXT("The spatial grid contains duplicate cell coordinates."));
            CellCoordinates.Add(CoordinateKey);
            Out.GridCells.Add(MoveTemp(Item));
        }

        if (Root->TryGetArrayField(TEXT("assetBindings"), Values) && Values)
        {
            TSet<FString> BindingKeys;
            for (const TSharedPtr<FJsonValue>& Value : *Values)
            {
                const TSharedPtr<FJsonObject> Object = Value.IsValid() ? Value->AsObject() : nullptr;
                FPlanetMakerAssetBinding Binding;
                if (!ReadString(Object, TEXT("semanticKey"), Binding.SemanticKey, Error) || !ValidSemanticKey(Binding.SemanticKey) || BindingKeys.Contains(Binding.SemanticKey)) return Fail(Error, TEXT("An asset binding declaration is invalid or duplicated."));
                Object->TryGetStringField(TEXT("displayName"), Binding.DisplayName);
                BindingKeys.Add(Binding.SemanticKey);
                Out.Bindings.Add(MoveTemp(Binding));
            }
        }
        return true;
    }

    bool SaveAssetPackage(UPackage* Package, UObject* Asset)
    {
        const FString Filename = FPackageName::LongPackageNameToFilename(Package->GetName(), FPackageName::GetAssetPackageExtension());
        FSavePackageArgs SaveArgs;
        SaveArgs.TopLevelFlags = RF_Public | RF_Standalone;
        SaveArgs.SaveFlags = SAVE_NoError;
        return UPackage::SavePackage(Package, Asset, *Filename, SaveArgs);
    }

    bool EnsureBindingProfile(
        const FString& StableFolder,
        const TArray<FPlanetMakerAssetBinding>& Declarations,
        TArray<FString>& Warnings)
    {
        const FString PackagePath = TEXT("/Game/PlanetMaker/Bindings/") + StableFolder;
        const FString ObjectName = TEXT("DA_PlanetMakerBindings");
        UPlanetMakerAssetBindingProfile* Profile = nullptr;
        if (FPackageName::DoesPackageExist(PackagePath))
        {
            Profile = LoadObject<UPlanetMakerAssetBindingProfile>(nullptr, *(PackagePath + TEXT(".") + ObjectName));
        }
        if (Profile)
        {
            for (const FPlanetMakerAssetBinding& Declaration : Declarations)
            {
                const FPlanetMakerAssetBinding* Binding = Profile->Bindings.FindByPredicate(
                    [&Declaration](const FPlanetMakerAssetBinding& Existing) { return Existing.SemanticKey == Declaration.SemanticKey; });
                if (!Binding || (Binding->StaticMesh.IsNull() && Binding->ActorClass.IsNull() && Binding->Texture.IsNull()))
                {
                    Warnings.Add(FString::Printf(TEXT("No project-local asset is bound for %s; the generated level uses a visible placeholder."), *Declaration.SemanticKey));
                }
            }
            return true;
        }

        UPackage* Package = CreatePackage(*PackagePath);
        if (!Profile)
        {
            Profile = NewObject<UPlanetMakerAssetBindingProfile>(Package, *ObjectName, RF_Public | RF_Standalone | RF_Transactional);
            FAssetRegistryModule::AssetCreated(Profile);
        }
        Profile->Bindings = Declarations;
        for (const FPlanetMakerAssetBinding& Declaration : Declarations)
        {
            Warnings.Add(FString::Printf(TEXT("No project-local asset is bound for %s; the generated level uses a visible placeholder."), *Declaration.SemanticKey));
        }
        Profile->MarkPackageDirty();
        return SaveAssetPackage(Package, Profile);
    }

    FVector ToWorldPoint(const FPlanetMakerPoint& Point, double Z = 0.0)
    {
        return FVector((Point.X - 50.0) * 100.0, (Point.Y - 50.0) * 100.0, Z);
    }

    FString SafeAssetSuffix(const FString& StableId)
    {
        FString Result = StableId;
        for (TCHAR& Character : Result)
        {
            if (!FChar::IsAlnum(Character)) Character = TEXT('_');
        }
        return Result.Left(80);
    }

    template <typename TAsset, typename TData>
    bool CreateEntityAsset(
        const FString& PackagePath,
        const FString& ObjectName,
        const TData& Data,
        TArray<UObject*>& GeneratedAssets)
    {
        UPackage* Package = CreatePackage(*PackagePath);
        if (!Package) return false;
        TAsset* Asset = NewObject<TAsset>(Package, *ObjectName, RF_Public | RF_Standalone | RF_Transactional);
        if (!Asset) return false;
        Asset->Data = Data;
        Asset->MarkPackageDirty();
        FAssetRegistryModule::AssetCreated(Asset);
        if (!SaveAssetPackage(Package, Asset)) return false;
        GeneratedAssets.Add(Asset);
        return true;
    }

    bool BuildStagedGeneratedWorld(
        const FString& StageRoot,
        const FString& FinalRoot,
        const FString& SourcePath,
        const FString& Fingerprint,
        const FString& RawWorldJson,
        const FParsedWorld& Parsed,
        TArray<UObject*>& GeneratedAssets,
        FString& OutLevelObjectPath,
        FText& Error)
    {
        const FString WorldPackagePath = StageRoot / TEXT("Data/DA_PlanetMakerWorld");
        const FString WorldObjectName = TEXT("DA_PlanetMakerWorld");
        UPackage* WorldPackage = CreatePackage(*WorldPackagePath);
        UPlanetMakerWorldData* WorldAsset = NewObject<UPlanetMakerWorldData>(
            WorldPackage, *WorldObjectName, RF_Public | RF_Standalone | RF_Transactional);
        if (!WorldPackage || !WorldAsset) return Fail(Error, TEXT("Could not create the staged world Data Asset."));
        WorldAsset->ImportMetadata.SourcePackagePath = SourcePath;
        WorldAsset->ImportMetadata.PackageFingerprint = Fingerprint;
        WorldAsset->ImportMetadata.ImportedAt = FDateTime::UtcNow().ToIso8601();
        WorldAsset->ImportMetadata.GeneratedRoot = FinalRoot;
        WorldAsset->FormatVersion = Parsed.FormatVersion;
        WorldAsset->ProjectId = Parsed.ProjectId;
        WorldAsset->ProjectName = Parsed.ProjectName;
        WorldAsset->Seed = Parsed.Seed;
        WorldAsset->GridWidth = Parsed.GridWidth;
        WorldAsset->GridHeight = Parsed.GridHeight;
        WorldAsset->RawWorldJson = RawWorldJson;
        WorldAsset->Regions = Parsed.Regions;
        WorldAsset->Settlements = Parsed.Settlements;
        WorldAsset->Routes = Parsed.Routes;
        WorldAsset->PointsOfInterest = Parsed.PointsOfInterest;
        WorldAsset->GridCells = Parsed.GridCells;
        WorldAsset->PortableBindingDeclarations = Parsed.Bindings;
        WorldAsset->MarkPackageDirty();
        FAssetRegistryModule::AssetCreated(WorldAsset);
        if (!SaveAssetPackage(WorldPackage, WorldAsset)) return Fail(Error, TEXT("Could not save the staged world Data Asset."));
        GeneratedAssets.Add(WorldAsset);

        for (const FPlanetMakerRegion& Item : Parsed.Regions)
        {
            const FString Name = TEXT("DA_Region_") + SafeAssetSuffix(Item.StableId);
            if (!CreateEntityAsset<UPlanetMakerRegionData>(StageRoot / TEXT("Data/Regions") / Name, Name, Item, GeneratedAssets))
                return Fail(Error, TEXT("Could not save a staged region Data Asset."));
        }
        for (const FPlanetMakerSettlement& Item : Parsed.Settlements)
        {
            const FString Name = TEXT("DA_Settlement_") + SafeAssetSuffix(Item.StableId);
            if (!CreateEntityAsset<UPlanetMakerSettlementData>(StageRoot / TEXT("Data/Settlements") / Name, Name, Item, GeneratedAssets))
                return Fail(Error, TEXT("Could not save a staged settlement Data Asset."));
        }
        for (const FPlanetMakerRoute& Item : Parsed.Routes)
        {
            const FString Name = TEXT("DA_Route_") + SafeAssetSuffix(Item.StableId);
            if (!CreateEntityAsset<UPlanetMakerRouteData>(StageRoot / TEXT("Data/Routes") / Name, Name, Item, GeneratedAssets))
                return Fail(Error, TEXT("Could not save a staged route Data Asset."));
        }
        for (const FPlanetMakerPointOfInterest& Item : Parsed.PointsOfInterest)
        {
            const FString Name = TEXT("DA_POI_") + SafeAssetSuffix(Item.StableId);
            if (!CreateEntityAsset<UPlanetMakerPointOfInterestData>(StageRoot / TEXT("Data/PointsOfInterest") / Name, Name, Item, GeneratedAssets))
                return Fail(Error, TEXT("Could not save a staged point-of-interest Data Asset."));
        }

        const FString LevelPackagePath = StageRoot / TEXT("Levels/L_PlanetMakerGenerated");
        const FString LevelObjectName = TEXT("L_PlanetMakerGenerated");
        UPackage* LevelPackage = CreatePackage(*LevelPackagePath);
        UWorldFactory* WorldFactory = NewObject<UWorldFactory>();
        UWorld* World = Cast<UWorld>(WorldFactory->FactoryCreateNew(
            UWorld::StaticClass(), LevelPackage, *LevelObjectName, RF_Public | RF_Standalone, nullptr, GWarn));
        if (!World) return Fail(Error, TEXT("Could not create the staged generated level."));
        World->GetWorldSettings()->DefaultGameMode = APlanetMakerGameMode::StaticClass();

        AStaticMeshActor* Ground = World->SpawnActor<AStaticMeshActor>(FVector::ZeroVector, FRotator::ZeroRotator);
        if (!Ground) return Fail(Error, TEXT("Could not create the generated ground placeholder."));
        UStaticMesh* Plane = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Plane.Plane"));
        Ground->GetStaticMeshComponent()->SetStaticMesh(Plane);
        Ground->GetStaticMeshComponent()->SetCollisionProfileName(TEXT("BlockAll"));
        Ground->SetActorScale3D(FVector(100.0, 100.0, 1.0));
        Ground->SetActorLabel(TEXT("Planet Maker Generated Ground"));

        for (const FPlanetMakerRegion& Item : Parsed.Regions)
        {
            FVector Minimum(DBL_MAX, DBL_MAX, 0.0);
            FVector Maximum(-DBL_MAX, -DBL_MAX, 300.0);
            for (const FPlanetMakerPoint& Point : Item.Polygon)
            {
                const FVector Location = ToWorldPoint(Point);
                Minimum.X = FMath::Min(Minimum.X, Location.X);
                Minimum.Y = FMath::Min(Minimum.Y, Location.Y);
                Maximum.X = FMath::Max(Maximum.X, Location.X);
                Maximum.Y = FMath::Max(Maximum.Y, Location.Y);
            }
            APlanetMakerRegionVolume* Actor = World->SpawnActor<APlanetMakerRegionVolume>();
            Actor->Configure(Item.StableId, Item.Name, Item.SemanticKey, (Minimum + Maximum) * 0.5, (Maximum - Minimum) * 0.5);
            Actor->SetActorLabel(TEXT("Region ") + Item.StableId);
        }

        for (const FPlanetMakerRoute& Item : Parsed.Routes)
        {
            TArray<FVector> Points;
            for (const FPlanetMakerPoint& Point : Item.Path) Points.Add(ToWorldPoint(Point, 25.0));
            APlanetMakerRouteActor* Actor = World->SpawnActor<APlanetMakerRouteActor>();
            Actor->Configure(Item.StableId, Item.Name, Item.Kind, Item.SemanticKey, Points);
            Actor->SetActorLabel(TEXT("Route ") + Item.StableId);
        }

        for (const FPlanetMakerSettlement& Item : Parsed.Settlements)
        {
            APlanetMakerPlaceholderActor* Actor = World->SpawnActor<APlanetMakerPlaceholderActor>(ToWorldPoint(Item.Position, 90.0), FRotator::ZeroRotator);
            Actor->Configure(Item.StableId, Item.Name, Item.Scale, Item.SemanticKey, Item.Tags);
            Actor->SetActorLabel(TEXT("Settlement ") + Item.StableId);
        }

        bool bSpawnCreated = false;
        for (const FPlanetMakerPointOfInterest& Item : Parsed.PointsOfInterest)
        {
            if (Item.SemanticKey == TEXT("spawn.player"))
            {
                APlayerStart* Start = World->SpawnActor<APlayerStart>(ToWorldPoint(Item.Position, 110.0), FRotator::ZeroRotator);
                if (!Start) return Fail(Error, TEXT("Could not create the generated PlayerStart."));
                Start->SetActorLabel(TEXT("PlayerStart ") + Item.StableId);
                UPlanetMakerGeneratedComponent* Marker = NewObject<UPlanetMakerGeneratedComponent>(Start, TEXT("PlanetMakerStableId"));
                Marker->StableId = Item.StableId;
                Marker->Kind = Item.Kind;
                Marker->SemanticKey = Item.SemanticKey;
                Marker->RegisterComponent();
                Start->AddInstanceComponent(Marker);
                bSpawnCreated = true;
                continue;
            }
            APlanetMakerPlaceholderActor* Actor = World->SpawnActor<APlanetMakerPlaceholderActor>(ToWorldPoint(Item.Position, 90.0), FRotator::ZeroRotator);
            Actor->Configure(Item.StableId, Item.Name, Item.Kind, Item.SemanticKey, Item.Tags);
            Actor->SetActorLabel(TEXT("POI ") + Item.StableId);
        }
        if (!bSpawnCreated) return Fail(Error, TEXT("The portable world does not define a player spawn."));

        World->MarkPackageDirty();
        FAssetRegistryModule::AssetCreated(World);
        if (!SaveAssetPackage(LevelPackage, World)) return Fail(Error, TEXT("Could not save the staged generated level."));
        GeneratedAssets.Add(World);
        OutLevelObjectPath = LevelPackagePath + TEXT(".") + LevelObjectName;
        return true;
    }

    TArray<FAssetData> AssetsUnder(const FString& Root)
    {
        TArray<FAssetData> Assets;
        FAssetRegistryModule& Registry = FModuleManager::LoadModuleChecked<FAssetRegistryModule>(TEXT("AssetRegistry"));
        Registry.Get().GetAssetsByPath(*Root, Assets, true);
        return Assets;
    }

    TArray<FAssetRenameData> RenamePlan(const TArray<FAssetData>& Assets, const FString& FromRoot, const FString& ToRoot)
    {
        TArray<FAssetRenameData> Plan;
        for (const FAssetData& AssetData : Assets)
        {
            UObject* Asset = AssetData.GetAsset();
            if (!Asset) continue;
            FString RelativePath = AssetData.PackagePath.ToString();
            RelativePath.RemoveFromStart(FromRoot);
            Plan.Emplace(Asset, ToRoot + RelativePath, AssetData.AssetName.ToString());
        }
        return Plan;
    }

    void DeleteAssetsWithoutPrompt(const TArray<FAssetData>& Assets)
    {
        TArray<UObject*> Objects;
        for (const FAssetData& Asset : Assets)
        {
            if (UObject* Object = Asset.GetAsset()) Objects.Add(Object);
        }
        if (Objects.Num() > 0) ObjectTools::ForceDeleteObjects(Objects, false);
    }

    bool CommitStagedAssets(
        const FString& StageRoot,
        const FString& FinalRoot,
        const FString& RollbackRoot,
        bool bSimulateFailure,
        FText& Error)
    {
        TArray<FAssetData> StagedAssets = AssetsUnder(StageRoot);
        if (StagedAssets.Num() == 0) return Fail(Error, TEXT("The staged generated world contains no assets."));
        if (bSimulateFailure)
        {
            DeleteAssetsWithoutPrompt(StagedAssets);
            return Fail(Error, TEXT("Simulated failure before generated-world commit."));
        }

        TArray<FAssetData> PreviousAssets = AssetsUnder(FinalRoot);
        IAssetTools& AssetTools = FAssetToolsModule::GetModule().Get();
        if (PreviousAssets.Num() > 0 && !AssetTools.RenameAssets(RenamePlan(PreviousAssets, FinalRoot, RollbackRoot)))
        {
            DeleteAssetsWithoutPrompt(StagedAssets);
            return Fail(Error, TEXT("Could not move the previous generated world into the rollback boundary."));
        }
        if (!AssetTools.RenameAssets(RenamePlan(StagedAssets, StageRoot, FinalRoot)))
        {
            const TArray<FAssetData> RollbackAssets = AssetsUnder(RollbackRoot);
            AssetTools.RenameAssets(RenamePlan(RollbackAssets, RollbackRoot, FinalRoot));
            DeleteAssetsWithoutPrompt(AssetsUnder(StageRoot));
            return Fail(Error, TEXT("Could not commit the staged generated world; the previous generated state was restored."));
        }
        DeleteAssetsWithoutPrompt(AssetsUnder(RollbackRoot));
        return true;
    }
}

FPlanetMakerImportResult FPlanetMakerImporter::ImportPackage(
    const FString& SourcePath,
    const FString& GeneratedRoot,
    bool bSimulateFailureBeforeCommit)
{
    FPlanetMakerImportResult Result;
    FPlanetMakerArchiveContents Archive;
    if (!FPlanetMakerArchiveReader::Read(SourcePath, Archive, Result.Error)) return Result;

    FParsedWorld Parsed;
    if (!ParseWorld(Archive.WorldJson, Parsed, Result.Error)) return Result;

    const FString StableFolder = SanitizeObjectName(Parsed.ProjectId.IsEmpty() ? Parsed.ProjectName : Parsed.ProjectId);
    const FString FinalRoot = GeneratedRoot / StableFolder;
    const FString TransactionId = FGuid::NewGuid().ToString(EGuidFormats::Digits);
    const FString StageRoot = GeneratedRoot / (TEXT("__Staging_") + TransactionId) / StableFolder;
    const FString RollbackRoot = GeneratedRoot / (TEXT("__Rollback_") + TransactionId) / StableFolder;
    TArray<UObject*> GeneratedAssets;
    FString StagedLevelPath;
    if (!BuildStagedGeneratedWorld(
            StageRoot,
            FinalRoot,
            SourcePath,
            Archive.Fingerprint,
            Archive.WorldJson,
            Parsed,
            GeneratedAssets,
            StagedLevelPath,
            Result.Error))
    {
        DeleteAssetsWithoutPrompt(AssetsUnder(StageRoot));
        return Result;
    }
    if (!CommitStagedAssets(StageRoot, FinalRoot, RollbackRoot, bSimulateFailureBeforeCommit, Result.Error)) return Result;

    if (!EnsureBindingProfile(StableFolder, Parsed.Bindings, Result.Warnings))
    {
        Result.Warnings.Add(TEXT("The generated world was committed, but Unreal could not create the optional project-owned binding profile."));
    }

    Result.bSucceeded = true;
    Result.GeneratedAssetPath = FinalRoot / TEXT("Data/DA_PlanetMakerWorld.DA_PlanetMakerWorld");
    Result.GeneratedLevelPath = FinalRoot / TEXT("Levels/L_PlanetMakerGenerated.L_PlanetMakerGenerated");
    Result.PackageFingerprint = Archive.Fingerprint;
    return Result;
}

FString FPlanetMakerImporter::SanitizeObjectName(const FString& Value)
{
    FString Result = Value;
    Result.TrimStartAndEndInline();
    for (TCHAR& Character : Result)
    {
        if (!(FChar::IsAlnum(Character) || Character == TEXT('_') || Character == TEXT('-'))) Character = TEXT('_');
    }
    return Result.IsEmpty() ? TEXT("ImportedWorld") : Result.Left(100);
}
