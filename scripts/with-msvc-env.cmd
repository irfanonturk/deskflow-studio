@echo off
setlocal

set "VS_VCVARS=C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\VC\Auxiliary\Build\vcvars64.bat"
set "WINSDK_VERSION=10.0.26100.0"
set "WINSDK_ROOT=C:\Program Files (x86)\Windows Kits\10"
set "PATH=%USERPROFILE%\.cargo\bin;C:\Program Files\nodejs;%PATH%"

if not exist "%VS_VCVARS%" (
  echo Missing Visual Studio vcvars64.bat at "%VS_VCVARS%"
  exit /b 1
)

call "%VS_VCVARS%"

set "LIB=%LIB%;%WINSDK_ROOT%\Lib\%WINSDK_VERSION%\um\x64;%WINSDK_ROOT%\Lib\%WINSDK_VERSION%\ucrt\x64"
set "INCLUDE=%INCLUDE%;%WINSDK_ROOT%\Include\%WINSDK_VERSION%\um;%WINSDK_ROOT%\Include\%WINSDK_VERSION%\shared;%WINSDK_ROOT%\Include\%WINSDK_VERSION%\ucrt"

if "%~1"=="" (
  cmd /k
) else (
  %*
)
