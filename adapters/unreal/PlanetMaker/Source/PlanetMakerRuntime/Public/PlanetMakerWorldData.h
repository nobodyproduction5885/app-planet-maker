#pragma once

#include "Components/ActorComponent.h"
#include "CoreMinimal.h"
#include "Engine/DataAsset.h"
#include "UObject/SoftObjectPtr.h"
#include "PlanetMakerWorldData.generated.h"

class UMaterialInterface;
class UStaticMesh;
class UTexture2D;

USTRUCT(BlueprintType)
struct PLANETMAKERRUNTIME_API FPlanetMakerPoint
{
    GENERATED_BODY()

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker")
    double X = 0.0;

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker")
    double Y = 0.0;
};

USTRUCT(BlueprintType)
struct PLANETMAKERRUNTIME_API FPlanetMakerRegion
{
    GENERATED_BODY()

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") FString StableId;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") FString Name;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") FString SemanticKey;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") TArray<FString> Tags;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") TArray<FPlanetMakerPoint> Polygon;
};

USTRUCT(BlueprintType)
struct PLANETMAKERRUNTIME_API FPlanetMakerSettlement
{
    GENERATED_BODY()

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") FString StableId;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") FString Name;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") FString RegionId;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") FString Scale;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") FString SemanticKey;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") TArray<FString> Tags;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") FPlanetMakerPoint Position;
};

USTRUCT(BlueprintType)
struct PLANETMAKERRUNTIME_API FPlanetMakerRoute
{
    GENERATED_BODY()

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") FString StableId;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") FString Name;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") FString Kind;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") FString SemanticKey;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") double TraversalCost = 1.0;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") TArray<FPlanetMakerPoint> Path;
};

USTRUCT(BlueprintType)
struct PLANETMAKERRUNTIME_API FPlanetMakerPointOfInterest
{
    GENERATED_BODY()

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") FString StableId;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") FString Name;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") FString Kind;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") FString SemanticKey;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") int32 DangerLevel = 0;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") TArray<FString> Tags;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") FPlanetMakerPoint Position;
};

USTRUCT(BlueprintType)
struct PLANETMAKERRUNTIME_API FPlanetMakerGridCell
{
    GENERATED_BODY()

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") int32 X = 0;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") int32 Y = 0;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") FString Terrain;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") FString SemanticKey;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") bool bWalkable = false;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") double MovementCost = 0.0;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") FString RegionId;
};

USTRUCT(BlueprintType)
struct PLANETMAKERRUNTIME_API FPlanetMakerAssetBinding
{
    GENERATED_BODY()

    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") FString SemanticKey;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") FString DisplayName;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") TSoftObjectPtr<UStaticMesh> StaticMesh;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") TSoftObjectPtr<UMaterialInterface> Material;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") TSoftClassPtr<AActor> ActorClass;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") TSoftObjectPtr<UTexture2D> Texture;
};

UCLASS(BlueprintType)
class PLANETMAKERRUNTIME_API UPlanetMakerAssetBindingProfile : public UPrimaryDataAsset
{
    GENERATED_BODY()

public:
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker")
    TArray<FPlanetMakerAssetBinding> Bindings;
};

USTRUCT(BlueprintType)
struct PLANETMAKERRUNTIME_API FPlanetMakerImportMetadata
{
    GENERATED_BODY()

    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Planet Maker") FString SourcePackagePath;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Planet Maker") FString PackageFingerprint;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Planet Maker") FString ImportedAt;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Planet Maker") FString GeneratedRoot;
};

UCLASS(BlueprintType)
class PLANETMAKERRUNTIME_API UPlanetMakerWorldData : public UPrimaryDataAsset
{
    GENERATED_BODY()

public:
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Planet Maker|Source") FPlanetMakerImportMetadata ImportMetadata;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Planet Maker|Source") int32 FormatVersion = 0;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Planet Maker|World") FString ProjectId;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Planet Maker|World") FString ProjectName;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Planet Maker|World") FString Seed;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Planet Maker|World") int32 GridWidth = 0;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Planet Maker|World") int32 GridHeight = 0;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Planet Maker|World", meta = (MultiLine = true)) FString RawWorldJson;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Planet Maker|Spatial") TArray<FPlanetMakerRegion> Regions;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Planet Maker|Spatial") TArray<FPlanetMakerSettlement> Settlements;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Planet Maker|Spatial") TArray<FPlanetMakerRoute> Routes;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Planet Maker|Spatial") TArray<FPlanetMakerPointOfInterest> PointsOfInterest;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Planet Maker|Spatial") TArray<FPlanetMakerGridCell> GridCells;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Planet Maker|Bindings") TArray<FPlanetMakerAssetBinding> PortableBindingDeclarations;

    virtual FPrimaryAssetId GetPrimaryAssetId() const override
    {
        return FPrimaryAssetId(TEXT("PlanetMakerWorld"), GetFName());
    }
};

UCLASS(BlueprintType)
class PLANETMAKERRUNTIME_API UPlanetMakerRegionData : public UPrimaryDataAsset
{
    GENERATED_BODY()
public:
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Planet Maker") FPlanetMakerRegion Data;
};

UCLASS(BlueprintType)
class PLANETMAKERRUNTIME_API UPlanetMakerSettlementData : public UPrimaryDataAsset
{
    GENERATED_BODY()
public:
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Planet Maker") FPlanetMakerSettlement Data;
};

UCLASS(BlueprintType)
class PLANETMAKERRUNTIME_API UPlanetMakerRouteData : public UPrimaryDataAsset
{
    GENERATED_BODY()
public:
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Planet Maker") FPlanetMakerRoute Data;
};

UCLASS(BlueprintType)
class PLANETMAKERRUNTIME_API UPlanetMakerPointOfInterestData : public UPrimaryDataAsset
{
    GENERATED_BODY()
public:
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Planet Maker") FPlanetMakerPointOfInterest Data;
};

UCLASS(ClassGroup = (PlanetMaker), meta = (BlueprintSpawnableComponent))
class PLANETMAKERRUNTIME_API UPlanetMakerGeneratedComponent : public UActorComponent
{
    GENERATED_BODY()

public:
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") FString StableId;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") FString SemanticKey;
    UPROPERTY(EditAnywhere, BlueprintReadOnly, Category = "Planet Maker") FString Kind;
};
