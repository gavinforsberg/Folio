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
Filename: "{app}\Folio.exe"; Flags: nowait; Check: IsFolioUpdate

[Code]
function OpenProcess(Access: LongWord; InheritHandle: Boolean; ProcessId: LongWord): THandle;
  external 'OpenProcess@kernel32.dll stdcall';
function WaitForSingleObject(Handle: THandle; Milliseconds: LongWord): LongWord;
  external 'WaitForSingleObject@kernel32.dll stdcall';
function CloseHandle(Handle: THandle): Boolean;
  external 'CloseHandle@kernel32.dll stdcall';

function UpdatePID: Integer;
begin
  Result := StrToIntDef(ExpandConstant('{param:FolioUpdate|0}'), 0);
end;

function IsFolioUpdate: Boolean;
begin
  Result := WizardSilent and (UpdatePID > 0);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ParentProcess: THandle;
begin
  Result := '';
  if not IsFolioUpdate then Exit;
  { SYNCHRONIZE only. Never terminate the app while it is saving the vault. }
  ParentProcess := OpenProcess($00100000, False, UpdatePID);
  if ParentProcess <> 0 then
  begin
    try
      if WaitForSingleObject(ParentProcess, 60000) <> 0 then
        Result := 'Folio is still open. Close it before continuing the update.';
    finally
      CloseHandle(ParentProcess);
    end;
  end;
end;
