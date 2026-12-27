#pragma once

#include "CoreMinimal.h"

struct FPlanetMakerImportResult
{
    bool bSucceeded = false;
    FString GeneratedAssetPath;
    FString GeneratedLevelPath;
    FString PackageFingerprint;
    TArray<FString> Warnings;
    FText Error;
};

class PLANETMAKEREDITOR_API FPlanetMakerImporter
{
public:
    static FPlanetMakerImportResult ImportPackage(
        const FString& SourcePath,
        const FString& GeneratedRoot = TEXT("/Game/PlanetMaker/Generated"),
        bool bSimulateFailureBeforeCommit = false);

private:
    static FString SanitizeObjectName(const FString& Value);
};
