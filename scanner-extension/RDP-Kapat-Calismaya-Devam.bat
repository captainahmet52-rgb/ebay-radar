@echo off
REM RDP penceresini X ile kapatmak yerine BUNU calistir (sag tik > Yonetici olarak calistir).
REM Oturumu kapatmadan sunucunun kendi ekranina devreder; boylece masaustu ve Chrome
REM "ekran aciktaymis" gibi calismaya devam eder. Baglanti otomatik kesilir.
for /f "skip=1 tokens=3" %%s in ('query user %USERNAME%') do (
  %windir%\System32\tscon.exe %%s /dest:console
)
