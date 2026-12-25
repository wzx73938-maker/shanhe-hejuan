Option Explicit
' Creates a desktop shortcut that starts this project with the custom icon.
' Every path is resolved from this script's own folder, so the whole project
' folder can be moved, renamed, zipped or copied to another computer.
' This file is intentionally pure ASCII for reliable execution on any Windows.

Dim fso, sh, here, target, iconPath, desktop, shortcut, linkName
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh  = CreateObject("WScript.Shell")

here     = fso.GetParentFolderName(WScript.ScriptFullName)
target   = here & "\start.bat"
iconPath = here & "\assets\travel-map.ico"

If Not fso.FileExists(target) Then
  MsgBox "start.bat was not found next to this script.", 16, "Travel Map"
  WScript.Quit 1
End If
If Not fso.FileExists(iconPath) Then
  MsgBox "assets\travel-map.ico was not found.", 16, "Travel Map"
  WScript.Quit 1
End If

' Chinese shortcut name built from code points (Lu You Di Tu),
' which keeps this script ASCII-only and encoding-independent.
linkName = ChrW(26053) & ChrW(28216) & ChrW(22320) & ChrW(22270)
desktop  = sh.SpecialFolders("Desktop")

Set shortcut = sh.CreateShortcut(desktop & "\" & linkName & ".lnk")
shortcut.TargetPath       = target
shortcut.WorkingDirectory = here
shortcut.IconLocation     = iconPath & ",0"
shortcut.Description      = "Travel Map - offline launcher"
shortcut.Save

MsgBox "Desktop shortcut created: " & linkName & vbCrLf & _
       "Double-click it to open the app. Keep the launcher window open.", _
       64, "Travel Map"
