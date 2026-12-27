#include "PlanetMakerImporter.h"

#include "DesktopPlatformModule.h"
#include "Framework/Application/SlateApplication.h"
#include "IDesktopPlatform.h"
#include "Interfaces/IPluginManager.h"
#include "Misc/MessageDialog.h"
#include "Modules/ModuleManager.h"
#include "ToolMenus.h"

#define LOCTEXT_NAMESPACE "FPlanetMakerEditorModule"

class FPlanetMakerEditorModule final : public IModuleInterface
{
public:
    virtual void StartupModule() override
    {
        UToolMenus::RegisterStartupCallback(
            FSimpleMulticastDelegate::FDelegate::CreateRaw(this, &FPlanetMakerEditorModule::RegisterMenus));
    }

    virtual void ShutdownModule() override
    {
        UToolMenus::UnRegisterStartupCallback(this);
        UToolMenus::UnregisterOwner(this);
    }

private:
    void RegisterMenus()
    {
        FToolMenuOwnerScoped OwnerScoped(this);
        UToolMenu* Menu = UToolMenus::Get()->ExtendMenu(TEXT("LevelEditor.MainMenu.Tools"));
        FToolMenuSection& Section = Menu->FindOrAddSection(TEXT("PlanetMaker"));
        Section.AddMenuEntry(
            TEXT("PlanetMakerImportWorld"),
            LOCTEXT("ImportWorldLabel", "Import Planet Maker World"),
            LOCTEXT("ImportWorldTooltip", "Import or reimport a portable Planet Maker world package."),
            FSlateIcon(),
            FUIAction(FExecuteAction::CreateRaw(this, &FPlanetMakerEditorModule::ExecuteImport)));
    }

    void ExecuteImport()
    {
        IDesktopPlatform* DesktopPlatform = FDesktopPlatformModule::Get();
        if (!DesktopPlatform)
        {
            FMessageDialog::Open(EAppMsgType::Ok, LOCTEXT("NoDesktopPlatform", "The desktop file dialog service is unavailable."));
            return;
        }

        TArray<FString> SelectedFiles;
        const void* ParentWindow = FSlateApplication::Get().FindBestParentWindowHandleForDialogs(nullptr);
        const bool bSelected = DesktopPlatform->OpenFileDialog(
            ParentWindow,
            TEXT("Select Planet Maker world"),
            TEXT(""),
            TEXT(""),
            TEXT("Planet Maker World (*.pmworld)|*.pmworld|Extracted world JSON (*.json)|*.json"),
            EFileDialogFlags::None,
            SelectedFiles);

        if (!bSelected || SelectedFiles.Num() != 1)
        {
            return;
        }

        const FPlanetMakerImportResult Result = FPlanetMakerImporter::ImportPackage(SelectedFiles[0]);
        if (!Result.bSucceeded)
        {
            FMessageDialog::Open(EAppMsgType::Ok, Result.Error, LOCTEXT("ImportFailedTitle", "Planet Maker import failed"));
            return;
        }

        FMessageDialog::Open(
            EAppMsgType::Ok,
            FText::Format(
                LOCTEXT("ImportSucceeded", "Imported Planet Maker world as {0}."),
                FText::FromString(Result.GeneratedAssetPath)));
    }
};

IMPLEMENT_MODULE(FPlanetMakerEditorModule, PlanetMakerEditor)

#undef LOCTEXT_NAMESPACE
