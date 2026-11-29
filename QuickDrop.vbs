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
  If Not NodeInstalled() Then
    ' Chinese text is built with ChrW so this file stays plain ASCII on any Windows locale
    Dim msg, title
    title = ChrW(24555)&ChrW(20659)
    msg = ChrW(25214)&ChrW(19981)&ChrW(21040)&" Node.js"&ChrW(65292)&ChrW(24555)&ChrW(20659)&ChrW(38656)&ChrW(35201)&ChrW(23427)&ChrW(25165)&ChrW(33021)&ChrW(22519)&ChrW(34892)&ChrW(12290) & vbCrLf & vbCrLf & _
      ChrW(25353)&ChrW(12300)&ChrW(30906)&ChrW(23450)&ChrW(12301)&ChrW(25171)&ChrW(38283)&" Node.js "&ChrW(19979)&ChrW(36617)&ChrW(38913)&ChrW(38754)&ChrW(65292)&ChrW(19979)&ChrW(36617)&ChrW(20006)&ChrW(23433)&ChrW(35037)&" LTS "&ChrW(29256)&ChrW(26412)&ChrW(24460)&ChrW(65292)&ChrW(20877)&ChrW(40670)&ChrW(19968)&ChrW(27425)&ChrW(26700)&ChrW(38754)&ChrW(30340)&ChrW(12300)&ChrW(24555)&ChrW(20659)&ChrW(12301)&ChrW(12290)
    If MsgBox(msg, vbOKCancel + vbExclamation, title) = vbOK Then sh.Run "https://nodejs.org/zh-tw/download", 1, False
    WScript.Quit 1
  End If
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

Function NodeInstalled()
  NodeInstalled = (sh.Run("cmd /c where node >nul 2>nul", 0, True) = 0)
End Function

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
