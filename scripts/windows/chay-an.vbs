' Chạy vòng máy chủ (vong-may-chu.bat) ẩn, không có cửa sổ dòng lệnh để lỡ tay đóng.
Set fso = CreateObject("Scripting.FileSystemObject")
root = fso.GetParentFolderName(fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName)))
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = root
sh.Run "cmd /c """ & root & "\scripts\windows\vong-may-chu.bat""", 0, False
