; StefMusic NSIS 安装钩子
;
; 目的：让“软件安装目录\cover-cache”对普通用户可写。
; 装在 Program Files 时该目录默认只读，普通用户无法写入；安装器本身以管理员权限运行，
; 在这里把这个子目录的权限放开，播放器运行时就能把抓取到的专辑封面缓存在安装目录里。
; 只放开 cover-cache 这一个子目录，安装目录里的程序文件权限不变。

!macro NSIS_HOOK_POSTINSTALL
  CreateDirectory "$INSTDIR\cover-cache"
  nsExec::ExecToLog 'icacls "$INSTDIR\cover-cache" /grant *S-1-5-32-545:(OI)(CI)M /T /C'
!macroend
