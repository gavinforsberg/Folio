; Build via python tools/windows.py. Install for the current account only.
[Setup]
AppId=app.folio.knowledge
AppName=Folio
AppVersion={#AppVersion}
AppPublisher=Folio contributors
AppSupportURL=https://github.com/gavinforsberg/Folio/issues
DefaultDirName={localappdata}\Programs\Folio
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
DisableProgramGroupPage=yes
WizardStyle=modern
OutputBaseFilename=Folio-Windows-x64-Setup
SetupIconFile={#Payload}\resources\app\assets\icon.ico
UninstallDisplayIcon={app}\resources\app\assets\icon.ico
VersionInfoVersion={#AppVersion}.0
Compression=lzma2/fast
SolidCompression=yes
CloseApplicationsFilter=Folio.exe

[Files]
Source: "{#Payload}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{userprograms}\Folio"; Filename: "{app}\Folio.exe"; IconFilename: "{app}\resources\app\assets\icon.ico"; AppUserModelID: "app.folio.knowledge"

[Run]
Filename: "{app}\Folio.exe"; Description: "Launch Folio"; Flags: nowait postinstall skipifsilent
