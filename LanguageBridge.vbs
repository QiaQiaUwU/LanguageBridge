' LanguageBridge launcher (source version).
' Double-click this file, or the LanguageBridge icon on the desktop.
'
' This file is pure ASCII on purpose. Windows reads .vbs files with the system
' code page; with "Beta: Use Unicode UTF-8" turned on (or on a non-Chinese system)
' any Chinese text in here turns into garbage. Chinese messages are built with ChrW.
'
' Every run rewrites the desktop / Start-menu icon to point at the current folder,
' and removes old icons that point into this folder but whose target no longer exists
' (e.g. start_silent.vbs from older versions).
'
' Requires Node.js 18+ (https://nodejs.org).

Option Explicit
Dim fso, shell, scriptDir, iconPath, needsWindow

Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
shell.CurrentDirectory = scriptDir
iconPath = scriptDir & "\public\icon.ico"

Sub MakeShortcut(path)
  On Error Resume Next
  Dim link
  Set link = shell.CreateShortcut(path)
  link.TargetPath = shell.ExpandEnvironmentStrings("%SystemRoot%") & "\System32\wscript.exe"
  link.Arguments = Chr(34) & WScript.ScriptFullName & Chr(34)
  link.WorkingDirectory = scriptDir
  link.WindowStyle = 7
  link.Description = "LanguageBridge"
  If fso.FileExists(iconPath) Then link.IconLocation = iconPath & ",0"
  link.Save
  On Error GoTo 0
End Sub

Sub CleanStale(folder)
  On Error Resume Next
  Dim f, lk, tgt, args
  For Each f In fso.GetFolder(folder).Files
    If LCase(fso.GetExtensionName(f.Name)) = "lnk" Then
      Set lk = shell.CreateShortcut(f.Path)
      tgt = lk.TargetPath
      args = Replace(lk.Arguments, Chr(34), "")
      If InStr(1, args, scriptDir, 1) = 1 And Not fso.FileExists(args) Then f.Delete True
      If InStr(1, tgt, scriptDir, 1) = 1 And Not fso.FileExists(tgt) And Not fso.FolderExists(tgt) Then f.Delete True
    End If
  Next
  On Error GoTo 0
End Sub

CleanStale shell.SpecialFolders("Desktop")
CleanStale shell.SpecialFolders("Programs")
MakeShortcut shell.SpecialFolders("Desktop") & "\LanguageBridge.lnk"
MakeShortcut shell.SpecialFolders("Programs") & "\LanguageBridge.lnk"

' "/shortcut": only (re)create icons, do not start the app
If WScript.Arguments.Count > 0 Then
  If LCase(WScript.Arguments(0)) = "/shortcut" Then
    MsgBox ChrW(26700) & ChrW(38754) & ChrW(22270) & ChrW(26631) & ChrW(24050) & ChrW(26356) & ChrW(26032), vbInformation, "LanguageBridge"
    WScript.Quit 0
  End If
End If

If shell.Run("cmd /c where node >nul 2>nul", 0, True) <> 0 Then
  MsgBox ChrW(27809) & ChrW(26377) & ChrW(25214) & ChrW(21040) & " Node.js" & ChrW(65292) & ChrW(28304) & ChrW(30721) & ChrW(29256) & ChrW(38656) & ChrW(35201) & ChrW(23427) & ChrW(25165) & ChrW(33021) & ChrW(36816) & ChrW(34892) & ChrW(12290) & vbCrLf & vbCrLf & _
         ChrW(35831) & ChrW(21040) & " https://nodejs.org " & ChrW(23433) & ChrW(35013) & " LTS " & ChrW(29256) & ChrW(26412) & ChrW(21518) & ChrW(20877) & ChrW(21452) & ChrW(20987) & ChrW(21551) & ChrW(21160) & ChrW(12290), vbExclamation, "LanguageBridge"
  WScript.Quit 1
End If

' Show the console window only when server.mjs will install deps / rebuild (first run or after an update)
needsWindow = False
If Not fso.FolderExists(scriptDir & "\node_modules") Then needsWindow = True
If Not fso.FileExists(scriptDir & "\dist\index.html") Then needsWindow = True
If Not fso.FileExists(scriptDir & "\.lb-deps-hash") Then needsWindow = True
If Not fso.FileExists(scriptDir & "\.lb-build-hash") Then needsWindow = True

If needsWindow Then
  shell.Run "cmd /c " & Chr(34) & scriptDir & "\scripts\run.bat" & Chr(34), 1, False
Else
  shell.Run "cmd /c " & Chr(34) & scriptDir & "\scripts\run.bat" & Chr(34), 0, False
End If
