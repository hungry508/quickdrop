' QuickDrop launcher
'   wscript QuickDrop.vbs          -> start server (hidden) + open the app window
'   wscript QuickDrop.vbs /server  -> start server only (used at Windows startup)
Option Explicit
Dim sh, fso, dir, mode, i, url
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
url = "http://localhost:8765/"
mode = ""
If WScript.Arguments.Count > 0 Then mode = LCase(WScript.Arguments(0))

If Not ServerUp() Then
  sh.CurrentDirectory = dir
  sh.Run "node """ & dir & "\server.js""", 0, False
  For i = 1 To 40
    WScript.Sleep 150
    If ServerUp() Then Exit For
  Next
End If

If mode <> "/server" Then
  On Error Resume Next
  sh.Run "msedge --app=" & url & " --window-size=480,800", 1, False
  If Err.Number <> 0 Then
    Err.Clear
    sh.Run url, 1, False
  End If
End If

Function ServerUp()
  Dim x
  On Error Resume Next
  Set x = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  x.setTimeouts 500, 500, 500, 500
  x.Open "GET", "http://127.0.0.1:8765/api/ping", False
  x.Send
  ServerUp = (Err.Number = 0 And x.Status = 200)
  Err.Clear
End Function
