# Scripts de la auditoría — FASE C

**Fecha:** 2026-11-26  
**Estado real: NO se ha aplicado ningún cambio al sistema.**

La sesión de esta auditoría **no tiene permisos elevados** (`Elevado (Administrador): False`),
por lo que no era posible ejecutar cambios de configuración del sistema. Se han preparado
los scripts siguientes, con respaldo y restauración, para que **tú los ejecutes como
Administrador** si lo deseas. Ninguno reinicia ni apaga el equipo por sí mismo.

## Scripts disponibles

| Script | Qué hace | Requiere | Restauración |
|---|---|---|---|
| `apply_pagefile_to_nvme.ps1` | Mueve el pagefile de D: (HDD) a C: (NVMe), con tamaño gestionado por el sistema. Guarda `original_configuration/pagefile_backup.json` y escribe `pagefile_change_log.txt`. **El cambio solo es efectivo tras reiniciar.** | Ejecutar como Administrador | `restore_pagefile.ps1` |
| `restore_pagefile.ps1` | Revertiría el pagefile a los valores exactos guardados en el respaldo. | Ejecutar como Administrador | — |
| `rebuild_performance_counters.ps1` | Copia `perf*.DAT` a `original_configuration/counter_backup/` y ejecuta `lodctr /r`. | Ejecutar como Administrador | `restore_performance_counters.ps1` |
| `restore_performance_counters.ps1` | Restaura los archivos `perf*.DAT` respaldados. Puede requerir reinicio. | Ejecutar como Administrador | — |

## Cómo ejecutarlos

1. Abrir **PowerShell como Administrador** (botón derecho → *Ejecutar como administrador*).
2. Navegar a esta carpeta.
3. Ejecutar, por ejemplo:
   ```powershell
   .\apply_pagefile_to_nvme.ps1
   ```
4. Si se solicita incluir scripts locales: confirmar solo para los archivos de esta carpeta.

## Decisiones del usuario

- ✅ Autorizado: mover pagefile a NVMe, reconstruir contadores, guía XTU/BIOS.
- ❌ **No autorizado: deshabilitar ningún servicio ni programa de inicio.** No se ha creado ningún script para ello.
- ❌ No autorizado: reiniciar o apagar el equipo (seguimos las reglas de seguridad).
- ❌ No autorizado: BIOS, voltajes, controladores, seguridad.

Si tras ejecutar algún script quieres que verifique el resultado (FASE D), dímelo y
ejecutaré solo comandos de lectura.

Guía XTU/BIOS: `..\guides\xtu_bios_guide.md`.
