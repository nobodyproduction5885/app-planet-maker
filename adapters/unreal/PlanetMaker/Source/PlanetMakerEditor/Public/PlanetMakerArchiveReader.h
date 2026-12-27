#pragma once

#include "CoreMinimal.h"

struct FPlanetMakerArchiveContents
{
    TMap<FString, TArray<uint8>> Members;
    FString WorldJson;
    FString Fingerprint;
};

class PLANETMAKEREDITOR_API FPlanetMakerArchiveReader
{
public:
    static constexpr int64 MaxCompressedBytes = 25 * 1024 * 1024;
    static constexpr int64 MaxTotalUncompressedBytes = 100 * 1024 * 1024;
    static constexpr int64 MaxMemberBytes = 10 * 1024 * 1024;
    static constexpr int32 MaxEntries = 128;
    static constexpr double MaxCompressionRatio = 1000.0;

    static bool Read(const FString& SourcePath, FPlanetMakerArchiveContents& OutContents, FText& OutError);

private:
    static bool ReadZip(const TArray<uint8>& Archive, FPlanetMakerArchiveContents& OutContents, FText& OutError);
    static bool ValidateManifest(FPlanetMakerArchiveContents& Contents, FText& OutError);
};
