#include "PlanetMakerTopDownActors.h"

#include "Camera/CameraComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Components/TextRenderComponent.h"
#include "Components/BoxComponent.h"
#include "Components/SplineComponent.h"
#include "Engine/Engine.h"
#include "GameFramework/FloatingPawnMovement.h"
#include "GameFramework/PlayerController.h"
#include "GameFramework/SpringArmComponent.h"
#include "InputCoreTypes.h"
#include "PlanetMakerWorldData.h"
#include "UObject/ConstructorHelpers.h"

APlanetMakerTopDownPawn::APlanetMakerTopDownPawn()
{
    PrimaryActorTick.bCanEverTick = true;
    AutoPossessPlayer = EAutoReceiveInput::Player0;

    Body = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("Body"));
    SetRootComponent(Body);
    Body->SetCollisionProfileName(TEXT("Pawn"));
    static ConstructorHelpers::FObjectFinder<UStaticMesh> Cube(TEXT("/Engine/BasicShapes/Cube.Cube"));
    if (Cube.Succeeded())
    {
        Body->SetStaticMesh(Cube.Object);
        Body->SetRelativeScale3D(FVector(0.4, 0.4, 0.8));
    }

    Movement = CreateDefaultSubobject<UFloatingPawnMovement>(TEXT("Movement"));
    Movement->MaxSpeed = 800.0f;

    CameraArm = CreateDefaultSubobject<USpringArmComponent>(TEXT("CameraArm"));
    CameraArm->SetupAttachment(Body);
    CameraArm->TargetArmLength = 1400.0f;
    CameraArm->SetRelativeRotation(FRotator(-55.0f, 0.0f, 0.0f));
    CameraArm->bDoCollisionTest = false;

    Camera = CreateDefaultSubobject<UCameraComponent>(TEXT("Camera"));
    Camera->SetupAttachment(CameraArm);
}

void APlanetMakerTopDownPawn::Tick(float DeltaSeconds)
{
    Super::Tick(DeltaSeconds);
    const APlayerController* PlayerController = Cast<APlayerController>(Controller);
    if (!PlayerController)
    {
        return;
    }

    FVector Direction = FVector::ZeroVector;
    Direction.X += PlayerController->IsInputKeyDown(EKeys::W) || PlayerController->IsInputKeyDown(EKeys::Up) ? 1.0f : 0.0f;
    Direction.X -= PlayerController->IsInputKeyDown(EKeys::S) || PlayerController->IsInputKeyDown(EKeys::Down) ? 1.0f : 0.0f;
    Direction.Y += PlayerController->IsInputKeyDown(EKeys::D) || PlayerController->IsInputKeyDown(EKeys::Right) ? 1.0f : 0.0f;
    Direction.Y -= PlayerController->IsInputKeyDown(EKeys::A) || PlayerController->IsInputKeyDown(EKeys::Left) ? 1.0f : 0.0f;
    AddMovementInput(Direction.GetSafeNormal(), 1.0f);

    const bool bInteractionDown = PlayerController->IsInputKeyDown(EKeys::E);
    if (bInteractionDown && !bInteractionWasDown)
    {
        Interact();
    }
    bInteractionWasDown = bInteractionDown;
}

void APlanetMakerTopDownPawn::Interact()
{
    FHitResult Hit;
    const FVector Start = GetActorLocation();
    const FVector End = Start + GetActorForwardVector() * 500.0f;
    FCollisionQueryParams Params(SCENE_QUERY_STAT(PlanetMakerInteract), false, this);
    if (GetWorld() && GetWorld()->LineTraceSingleByChannel(Hit, Start, End, ECC_Visibility, Params))
    {
        if (const APlanetMakerPlaceholderActor* Target = Cast<APlanetMakerPlaceholderActor>(Hit.GetActor()))
        {
            FString ImportedTags = FString::Join(Target->DisplayTags, TEXT(", "));
            const FString Message = FString::Printf(TEXT("%s | %s | %s"), *Target->DisplayName, *Target->DisplayKind, *ImportedTags);
            if (GEngine) GEngine->AddOnScreenDebugMessage(INDEX_NONE, 5.0f, FColor::Cyan, Message);
            UE_LOG(LogTemp, Display, TEXT("Planet Maker interaction: %s"), *Message);
        }
    }
}

APlanetMakerGameMode::APlanetMakerGameMode()
{
    DefaultPawnClass = APlanetMakerTopDownPawn::StaticClass();
    PlayerControllerClass = APlanetMakerPlayerController::StaticClass();
}

APlanetMakerPlaceholderActor::APlanetMakerPlaceholderActor()
{
    Mesh = CreateDefaultSubobject<UStaticMeshComponent>(TEXT("PlaceholderMesh"));
    SetRootComponent(Mesh);
    Mesh->SetCollisionProfileName(TEXT("BlockAll"));
    static ConstructorHelpers::FObjectFinder<UStaticMesh> Cube(TEXT("/Engine/BasicShapes/Cube.Cube"));
    if (Cube.Succeeded())
    {
        Mesh->SetStaticMesh(Cube.Object);
        Mesh->SetRelativeScale3D(FVector(0.35, 0.35, 0.75));
    }

    Label = CreateDefaultSubobject<UTextRenderComponent>(TEXT("Label"));
    Label->SetupAttachment(Mesh);
    Label->SetRelativeLocation(FVector(0.0, 0.0, 120.0));
    Label->SetHorizontalAlignment(EHorizTextAligment::EHTA_Center);
    Label->SetWorldSize(45.0f);
}

void APlanetMakerPlaceholderActor::Configure(
    const FString& InStableId,
    const FString& InName,
    const FString& InKind,
    const FString& InSemanticKey,
    const TArray<FString>& InTags)
{
    DisplayName = InName;
    DisplayKind = InKind;
    DisplayTags = InTags;
    Label->SetText(FText::FromString(InName + TEXT("\n") + InKind));
    UPlanetMakerGeneratedComponent* Marker = FindComponentByClass<UPlanetMakerGeneratedComponent>();
    if (!Marker)
    {
        Marker = NewObject<UPlanetMakerGeneratedComponent>(this, TEXT("PlanetMakerStableId"));
        Marker->RegisterComponent();
        AddInstanceComponent(Marker);
    }
    Marker->StableId = InStableId;
    Marker->Kind = InKind;
    Marker->SemanticKey = InSemanticKey;
}

APlanetMakerRegionVolume::APlanetMakerRegionVolume()
{
    Bounds = CreateDefaultSubobject<UBoxComponent>(TEXT("RegionBounds"));
    SetRootComponent(Bounds);
    Bounds->SetCollisionEnabled(ECollisionEnabled::QueryOnly);
    Bounds->SetCollisionResponseToAllChannels(ECR_Overlap);
    Bounds->SetHiddenInGame(true);
}

void APlanetMakerRegionVolume::Configure(
    const FString& StableId,
    const FString& Name,
    const FString& SemanticKey,
    const FVector& Center,
    const FVector& Extent)
{
    DisplayName = Name;
    SetActorLocation(Center);
    Bounds->SetBoxExtent(Extent);
    UPlanetMakerGeneratedComponent* Marker = NewObject<UPlanetMakerGeneratedComponent>(this, TEXT("PlanetMakerStableId"));
    Marker->StableId = StableId;
    Marker->Kind = TEXT("region");
    Marker->SemanticKey = SemanticKey;
    Marker->RegisterComponent();
    AddInstanceComponent(Marker);
}

APlanetMakerRouteActor::APlanetMakerRouteActor()
{
    Spline = CreateDefaultSubobject<USplineComponent>(TEXT("RouteSpline"));
    SetRootComponent(Spline);
}

void APlanetMakerRouteActor::Configure(
    const FString& StableId,
    const FString& Name,
    const FString& Kind,
    const FString& SemanticKey,
    const TArray<FVector>& Points)
{
    DisplayName = Name;
    Spline->ClearSplinePoints(false);
    for (const FVector& Point : Points) Spline->AddSplinePoint(Point, ESplineCoordinateSpace::World, false);
    Spline->UpdateSpline();
    UPlanetMakerGeneratedComponent* Marker = NewObject<UPlanetMakerGeneratedComponent>(this, TEXT("PlanetMakerStableId"));
    Marker->StableId = StableId;
    Marker->Kind = Kind;
    Marker->SemanticKey = SemanticKey;
    Marker->RegisterComponent();
    AddInstanceComponent(Marker);
}
