#pragma once

#include "CoreMinimal.h"
#include "GameFramework/GameModeBase.h"
#include "GameFramework/Pawn.h"
#include "GameFramework/PlayerController.h"
#include "PlanetMakerTopDownActors.generated.h"

class UBoxComponent;
class UCameraComponent;
class UFloatingPawnMovement;
class USplineComponent;
class USpringArmComponent;
class UStaticMeshComponent;
class UTextRenderComponent;

UCLASS()
class PLANETMAKERRUNTIME_API APlanetMakerTopDownPawn : public APawn
{
    GENERATED_BODY()

public:
    APlanetMakerTopDownPawn();
    virtual void Tick(float DeltaSeconds) override;

    UFUNCTION(BlueprintCallable, Category = "Planet Maker")
    void Interact();

private:
    UPROPERTY(VisibleAnywhere) TObjectPtr<UStaticMeshComponent> Body;
    UPROPERTY(VisibleAnywhere) TObjectPtr<UFloatingPawnMovement> Movement;
    UPROPERTY(VisibleAnywhere) TObjectPtr<USpringArmComponent> CameraArm;
    UPROPERTY(VisibleAnywhere) TObjectPtr<UCameraComponent> Camera;
    bool bInteractionWasDown = false;
};

UCLASS()
class PLANETMAKERRUNTIME_API APlanetMakerPlayerController : public APlayerController
{
    GENERATED_BODY()
};

UCLASS()
class PLANETMAKERRUNTIME_API APlanetMakerGameMode : public AGameModeBase
{
    GENERATED_BODY()
public:
    APlanetMakerGameMode();
};

UCLASS()
class PLANETMAKERRUNTIME_API APlanetMakerPlaceholderActor : public AActor
{
    GENERATED_BODY()

public:
    APlanetMakerPlaceholderActor();
    void Configure(const FString& InStableId, const FString& InName, const FString& InKind, const FString& InSemanticKey, const TArray<FString>& InTags);

    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Planet Maker") FString DisplayName;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Planet Maker") TArray<FString> DisplayTags;
    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Planet Maker") FString DisplayKind;

private:
    UPROPERTY(VisibleAnywhere) TObjectPtr<UStaticMeshComponent> Mesh;
    UPROPERTY(VisibleAnywhere) TObjectPtr<UTextRenderComponent> Label;
};

UCLASS()
class PLANETMAKERRUNTIME_API APlanetMakerRegionVolume : public AActor
{
    GENERATED_BODY()
public:
    APlanetMakerRegionVolume();
    void Configure(const FString& StableId, const FString& Name, const FString& SemanticKey, const FVector& Center, const FVector& Extent);

    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Planet Maker") FString DisplayName;
private:
    UPROPERTY(VisibleAnywhere) TObjectPtr<UBoxComponent> Bounds;
};

UCLASS()
class PLANETMAKERRUNTIME_API APlanetMakerRouteActor : public AActor
{
    GENERATED_BODY()
public:
    APlanetMakerRouteActor();
    void Configure(const FString& StableId, const FString& Name, const FString& Kind, const FString& SemanticKey, const TArray<FVector>& Points);

    UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Planet Maker") FString DisplayName;
private:
    UPROPERTY(VisibleAnywhere) TObjectPtr<USplineComponent> Spline;
};
