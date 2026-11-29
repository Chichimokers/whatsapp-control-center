# Auditoría de rendimiento de Windows — FASE A (diagnóstico) + FASE B (informe)

**Fecha:** 2026-11-26  
**Equipo:** `ernesticopc` · Usuario `erne`  
**Estado:** ✅ FASE A completada. **No se ha modificado ninguna configuración del sistema.**  
**Autoría:** auditoría solo lectura (`powercfg`, CIM/WMI, `Get-*`, `nvidia-smi`, registros y eventos).

> ⚠️ **No se ha ejecutado ningún cambio.** Según tu instrucción, este documento es el diagnóstico y la propuesta. La FASE C (optimización) y la FASE D (verificación) quedan **pendientes de tu autorización explícita**. Ninguna acción propuesta reinicia, apaga, cambia BIOS/voltajes ni desactiva seguridad de forma automática.

---

> **ACTUALIZACIÓN 2026-11-26 14:39 (corrección importante):** el usuario aportó una captura de
> Intel XTU 7.3.0.33 con el perfil **Default** seleccionado y monitores activos:
> **Max Core Frequency = 4,54 GHz**, Processor Cache Frequency = 3,80 GHz,
> Activo 1 núcleo al 3 % de uso, Package Temperature 54 °C, Package TDP 31 W,
> y **Thermal / Power Limit / Current-EDP / VR / PMAX / Vmax Stress Throttling = No** en todos los casos.
> Por tanto **Turbo Boost SÍ está funcionando** y XTU no tiene un perfil restrictivo.
> La medición de 2496 MHz de la FASE A era un artefacto de los contadores/WMI de Windows
> (reportan la frecuencia nominal en CPUs con control CPPC), no una limitación real.
> Ver el nuevo apartado 7 al final de este documento.
## 0. Resumen ejecutivo

| Hallazgo | Clasificación |
|---|---|
| CPU: Turbo Boost confirmado por XTU (4,54 GHz, sin throttling). Medición previa corregida | **CORRECTO** |
| Archivo de paginación en HDD mecánico (D:) en vez de en el NVMe (C:) | **ALTO** |
| XTU (Intel Extreme Tuning Utility) con servicio en arranque aplicando "Turbo Override" | **ALTO** |
| RAM en single-channel (un solo módulo de 16 GB) | **ALTO** (limitación de hardware) |
| Hyper-V + VMware + Docker activos simultáneamente, VBS habilitado | **MEDIO/ALTO** |
| Poco espacio libre en C: (23,5 GB de 476 GB) | **MEDIO** |
| Conjuntos de contadores de rendimiento clásicos ausentes | **MEDIO** |
| NIC Ethernet a 100 Mbps (negociado, sin fuerza por registro) | **MEDIO** |
| Exceso de programas de inicio/servicios de terceros | **MEDIO** |
| Reinicio no limpio (Evento ID 41) el 26/11 | **MEDIO** |
| Plan de energía, GPU, TRIM, efectos visuales, Defender/Firewall | **CORRECTO** |

**Conclusión principal:** Windows **no está limitando la CPU por energía** (plan Alto rendimiento, boost agresivo, sin tope de frecuencia, sin core parking, sin marcas de throttling). La limitación real está **por debajo de Windows**: muy probablemente un perfil de **Intel XTU** o una opción de **BIOS** que fija el multiplicador en 25× (2496 MHz). Eso **requiere tu intervención/autorización** y está fuera de los cambios seguros que puedo aplicar por mi cuenta.

---

## 1. Hardware real detectado (corrige el inventario inicial)

| Componente | Informe del usuario | Detectado |
|---|---|---|
| CPU | i7-11700 | ✅ 11th Gen Intel Core i7-11700, 8 núcleos / 16 hilos, 2,496 GHz base, 16 MB L3, socket U3E1 |
| GPU | GTX 1070 Ti 8 GB | ✅ NVIDIA GeForce GTX 1070 Ti, 8192 MiB, VBIOS 86.04.85.00.9d, PCIe 3.0 x16 |
| RAM | 16 GB | ✅ 16 GB — **un único módulo ADATA de 16 GB a 3200 MHz**, slot `Controller0-ChannelB-DIMM0` (single-channel) |
| SSD | KIOXIA XG6 256 GB | ❌ **No existe.** Real: **Patriot M.2 P300 512 GB NVMe** (unidad C:). El SO está en esta NVMe |
| SO | Windows 10/11 | ✅ **Windows 10 Pro 22H2, build 19045**, 64 bits |
| Placa | — | MSI MS-7D22 |
| Otros discos | — | D: ST500LT012 (HDD SATA 500 GB), E: FUJITSU MHY2200BH (200 GB), H: ST2000DM USB 2 TB |

Planes de energía disponibles: Equilibrado, Alto rendimiento (**activo**), Economizador. **No está habilitado Ultimate Performance.**

---

## 2. Hallazgos clasificados

Para cada uno: (1) configuración actual, (2) recomendada, (3) impacto, (4) riesgos, (5) procedimiento.

### ~~🔴 CRÍTICO — CPU bloqueada en frecuencia base (sin Turbo Boost)~~ **CORREGIDO: falso positivo, ver apartado 7**

1. **Actual:** Frecuencia = **2496 MHz** en reposo y bajo carga (medido con contadores de rendimiento, WMI `Win32_Processor` y tres cargas controladas de 2–4 núcleos, utilización 36–79 %). `Marcas de límite de rendimiento = 0`, `Estado de detención = 0`, `PERFBOOSTMODE = 2 (Agresivo)`, `PROCFREQMAX = 0 (sin límite)`, `PROCTHROTTLEMAX = 100 %`, `PERFEPP = 0`, refrigeración activa, core parking desactivado (mínimo 100 %).
2. **Recomendado:** Que la CPU escale a su turbo de fábrica (hasta ~4,9 GHz en un núcleo, ~4,4 GHz all-core según especificaciones Intel) cuando hay carga.
3. **Impacto:** Muy alto. Rendimiento monohilo y multihilo muy por debajo del hardware contratado.
4. **Riesgos:** Ninguno si solo se **revisa**. Cualquier cambio de perfil XTU/BIOS debe hacerlo el usuario; BIOS/firmware está fuera del alcance permitido.
5. **Procedimiento (requiere autorización / usuario):**
   - **A.** Abrir **Intel Extreme Tuning Utility** y comprobar si hay un perfil aplicado con "Turbo Boost Technology = Disabled" o "Core Ratio = 25" / "Processor Power Limit" bajo. Restablecer perfil a **Default/Stock** desde la propia app de XTU (la app guarda el estado anterior).
   - **B.** Reiniciar y entrar en BIOS (Supr en MSI) → **OC / Advanced CPU Settings** → confirmar **"Intel Turbo Boost Technology = Enabled"**, **"Speed Step = Enabled"** y modo **"Auto"** (no "Disabled"/"Fixed 25x"). No modificar voltajes.
   - **C.** Tras el reinicio, verificar de nuevo con:
     `Get-Counter '\Información del procesador(0,_total)\Frecuencia del procesador' -SampleInterval 1 -MaxSamples 5` bajo carga.
   - Nota: el servicio `XTU3SERVICE` (inicio automático) está activo y en cada arranque inicializa "Real-Time Turbo Override Access"; los logs muestran errores `Invalid MSR read ... TurboPowerOverrideEnable` en Rocket Lake. **Detener/deshabilitar ese servicio es un cambio que requiere tu autorización** y no se ha hecho.

### 🟠 ALTO — Pagefile ubicado en disco mecánico

1. **Actual:** `D:\pagefile.sys`, 15360 MB iniciales, uso actual 48 MB, pico 49 MB. **D: es un HDD SATA ST500LT012 de 500 GB**; el SO y los programas están en C: (NVMe Patriot).
2. **Recomendado:** Archivo de paginación **gestionado por el sistema en C:** (NVMe), o al menos ubicado en la NVMe en lugar del HDD.
3. **Impacto:** Alto si el equipo llega a paginar (picos de RAM, juegos, compilación): el HDD es órdenes de magnitud más lento que el NVMe.
4. **Riesgos:** Cambiar la configuración del pagefile **requiere reiniciar** para aplicarse. Con 16 GB de RAM y pages/sec no disponibles (contadores ausentes) no se ha podido cuantificar la paginación real.
5. **Procedimiento (requiere autorización por reinicio):** Guardar valor original (`PagingFiles`, `ExistingPageFiles`), aplicar `System-managed` en C:, reiniciar y verificar. **No ejecutado.**

### 🟠 ALTO — Intel XTU ejecutándose en segundo plano

1. **Actual:** Intel Extreme Tuning Utility 7.3.0.33, servicio `XTU3SERVICE` en automático (`C:\Windows\SysWOW64\XtuService.exe`), proceso `XtuService` activo, `PerformanceSettings.bin` modificado el 18/11/2026, logs diarios con "Real-Time Turbo Override Access".
2. **Recomendado:** Si no vas a tweakar CPU, cerrar XTU/restablecer perfil y, si procede, deshabilitar el servicio (previo respaldo del tipo de inicio).
3. **Impacto:** Potencial causa directa del hallazgo CRÍTICO. Si no hay perfil, al menos reduce procesos residentes.
4. **Riesgos:** Deshabilitar el servicio puede dejar el controlador XTU instalado; es reversible (`sc config XTU3SERVICE start= auto`). No deshabilitar sin tu ok.
5. **Procedimiento:** revisión en la GUI de XTU → "Restore defaults" → reinicio. **No ejecutado.**

### 🟠 ALTO — Memoria en single-channel

1. **Actual:** 1×16 GB ADATA DDR4-3200 en `Controller0-ChannelB-DIMM0`; `ConfiguredClockSpeed = 3200`. Memoria disponible ~5,16 GB de 16,65 GB al momento de la auditoría; `Memory Compression` usando ~510 MB (normal). Pagefile 15 GB en D:.
2. **Recomendado:** Añadir un segundo módulo **idéntico** (ADATA 16 GB DDR4-3200) en el otro slot para modo dual-channel.
3. **Impacto:** Alto en iGPU y en cargas sensibles a ancho de banda; moderado en juegos con GPU dedicada.
4. **Riesgos:** Requiere **compra de hardware** y apagar el equipo. No es un cambio de software; **no se toca**.
5. **Procedimiento:** verificar en BIOS/CPU-Z el slot libre e instalar módulo equivalente con el equipo apagado. Fuera de esta auditoría.

### 🟠 MEDIO/ALTO — Pila de virtualización simultánea

1. **Actual:** `VirtualizationBasedSecurityStatus = 2` (VBS activo), `vmms` (Hyper-V) en automático y ejecutándose, Hyper-V Default Switch activo, VMware Workstation con `vmware-vmx` consumiendo ~402 MB y 134 s de CPU acumulados, Docker Desktop en inicio, `igccservice`, `LMS`, `jhi_service`, `VMAuthdService`, `VMUSBArbService`.
2. **Recomendado:** Mantener solo lo que uses. Si no usas Hyper-V/VBS, evaluar su desactivación; si usas VMware, no activar Hyper-V al mismo tiempo.
3. **Impacto:** Medio/alto: sobrecarga de CPU, RAM e interrupciones incluso en reposo.
4. **Riesgos:** **VBS e integridad de memoria son funciones de seguridad.** No desactivar sin evaluar el impacto (Defender Credential Guard, HVCI). Requiere reinicio.
5. **Procedimiento:** decidir qué hipervisor usar; deshabilitar servicios de los otros solo con tu autorización y respaldo de `StartType`. **No ejecutado.**

### 🟡 MEDIO — Espacio libre insuficiente en C: (NVMe)

1. **Actual:** C: 476,29 GB, **23,49 GB libres (~4,9 %)**. D: 465,76 GB, 29,07 GB libres. E: 186,31 GB, 66,58 libres. H: 1863 GB, 142,9 libres.
2. **Recomendado:** Mantener al menos 10–15 % libre en la NVMe del sistema.
3. **Impacto:** Medio: menos espacio para TRIM/overprovisioning, cachés y actualizaciones.
4. **Riesgos:** Bajos; liberar datos personales bajo tu control.
5. **Procedimiento:** revisar carpetas temporales/cachés (no borrar archivos del sistema sin tu ok). **No ejecutado.**

### 🟡 MEDIO — Contadores de rendimiento clásicos ausentes

1. **Actual:** `Get-Counter -ListSet *` no enumera `Processor`, `Memory`, `PhysicalDisk`, `LogicalDisk`, `Process`; sí existen `Información del procesador` y `Información sobre la zona térmica`. `Get-MMAgent` devolvió "Acceso denegado" (falta elevación).
2. **Recomendado:** Registros de contadores íntegros (para el Administrador de tareas y 和futuros diagnósticos).
3. **Impacto:** Medio para diagnóstico; no limita directamente el rendimiento.
4. **Riesgos:** `lodctr /r` reconstruye contadores; requiere permisos elevados y reinicio de servicios de monitorizacion. No ejecutar sin autorización.
5. **Procedimiento:** `lodctr /r` desde CMD elevado. **No ejecutado.**

### 🟡 MEDIO — Red a 100 Mbps

1. **Actual:** `Ethernet 2` (Intel I219-V) activa a **100 Mbps**; no hay `SpeedDuplex` forzado en el registro → negociación automática. Muchos adaptadores VPN/WireGuard/PIA/PdaNet instalados (desconectados).
2. **Recomendado:** 1 Gbps si el cable/switch lo soporta.
3. **Impacto:** Medio para transferencias de red; no afecta CPU/GPU local.
4. **Riesgos:** Ninguno; revisar cable (categoría 5e/6) y puerto del router.
5. **Procedimiento:** comprobar cable/puerto; no cambiar registro. **No ejecutado.**

### 🟡 MEDIO — Programas de inicio y servicios de terceros

1. **Actual:** Enumero en `services_report.txt`. Inicio: Docker, Discord, Iriun, IDM, AudioRelay, RiotClient, ZeroTier, ChatGamer, Edge autolaunch, "IDM trial reset", TeamSpeak, TC UP Capture, simplewall, Roblox, SPDriverInstall, ESET, Everything, Adobe CCXProcess, SunJavaUpdateSched, vmware-tray, MyPublicWiFi, NetSetMan, Wondershare Helper. Servicios automáticos: `DiagTrack` (telemetría), `Bonjour`, `HTTPDebuggerPro`, `NativePushService` (Wondershare), `PnkBstrA`, `PrivateInternetAccessService`, `Spooler`, `SQLWriter`, `TeraCopyService`, `UltraViewService`, `TeamViewer`, `Docker`, `MEmuSVC`, WPS update tasks, `Core Temp Autostart`.
2. **Recomendado:** Deshabilitar solo los que no uses (por ejemplo telemetría, actualizadores, trial reset), dejando antivirus, firewall, audio y drivers.
3. **Impacto:** Medio: menos CPU/RAM/disco en reposo y arranques más rápidos.
4. **Riesgos:** Algunos son de seguridad (ESET, simplewall, SecurityHealth) o necesarios (audio Realtek, Intel PROSet). **No deshabilitar servicios críticos ni de seguridad.**
5. **Procedimiento:** deshabilitación individual con respaldo de `StartType`/entrada de Run. Pendiente de autorización y de tu confirmación de cuáles usas. **No ejecutado.**

### 🟡 MEDIO — Evento 41: apagado no limpio

1. **Actual:** 26/11/2026 13:25:53, `Microsoft-Windows-Kernel-Power` ID 41 ("Se reinició el sistema sin apagarlo limpiamente").
2. **Recomendado:** Correlacionar con XTU/VM/sobrecalentamiento; vigilar si se repite.
3. **Impacto:** Medio (estabilidad).
4. **Riesgos:** No hay cambio que aplicar aún.
5. **Procedimiento:** revisar `Get-WinEvent` alrededor de esa hora antes de cualquier cambio. **No ejecutado.**

### 🟢 CORRECTO — Lo que ya está bien y NO debe tocarse

| Área | Evidencia |
|---|---|
| Plan de energía | **Alto rendimiento activo**; min CPU 100 % AC, max 100 % AC/DC, refrigeración **Activa**, ASPM PCIe **Desactivado**, suspensión **nunca**, apagado de disco 20 min (irrelevante en SSD) |
| Core parking | `CPMINCORES = 100 %`, `CPMAXCORES = 100 %` → núcleos no estacionados |
| Boost / frecuencia | `PERFBOOSTMODE = 2 (Agresivo)`, `PROCFREQMAX = 0`, `THROTTLING = Automático`, EPP = 0 |
| GPU | Driver **582.53** (WMI 32.0.15.8253, abril 2026), 8 GB, **PCIe 3.0 x16**, límite de potencia **180 W** (stock; máx. admitido 240 W), relojes máx. **1911/4004 MHz**, P8 en reposo, 31 °C, sin `SW Power Cap`/`HW Slowdown` activos, ventilador ~99 % por perfil de Afterburner (PowerLimit=100, offset=0) |
| Almacenamiento | TRIM activo (`DisableDeleteNotify = 0`), NVMe "Healthy", tareas `ScheduledDefrag`/`StorageSense` programadas |
| Memoria | 16 GB reconocidos correctamente, 3200 MHz, compresión activa, pagefile de 15 GB (pero mal ubicado, ver ALTO) |
| Seguridad | Firewall (`mpssvc`), Centro de seguridad (`wscsvc`) y ESET activos; **sin políticas que bloqueen Windows Update** |
| Efectos visuales | `VisualFXSetting = 3` (ajustar para mejor rendimiento) |
| HAGS | No configurado (por defecto). Con GTX 1070 Ti/Pascal no es necesario forzarlo |
| Game Mode | Sin valores personalizados (comportamiento por defecto de Windows 10) |

### 🔵 BAJO / INFORMATIVO

- Suspensión híbrida habilitada y temporizadores de reactivación (RTC) en AC; irrelevantes para rendimiento en escritorio.
- `HypervisorPresent = True` se debe a VBS/Hyper-V, no a una máquina virtual: la placa detectada es física (MSI MS-7D22).
- No hay evidencia de thermal throttling de GPU (31 °C, flags inactivos). No hay sensor de temperatura de CPU accesible con herramientas nativas en este equipo (WMI ACPI y contador térmico sin datos); para verificar temperaturas de CPU se usa Core Temp/MSI Afterburner, ya instalados.
- No se se encontraron políticas de Windows que limiten frecuencias ni performance.

---

## 3. Lo que NO haré sin tu autorización

1. Reiniciar o apagar el equipo (prohibido por tus reglas).
2. Tocar BIOS, firmware o voltajes (incluido activar Turbo en BIOS: lo harás tú si procede).
3. Modificar el perfil de XTU desde servicios/registro sin tu ok.
4. Mover el pagefile (requiere reinicio).
5. Deshabilitar VBS/Hyper-V/Defender/Firewall/Windows Update.
6. Cambiar controladores o aplicar `lodctr /r` sin tu ok.
7. Deshabilitar servicios de terceros sin confirmar cuáles usas.

---

## 4. Entregables generados

```
Windows_Performance_Audit/
├─ hardware_report.txt
├─ power_configuration.txt
├─ cpu_report.txt
├─ gpu_report.txt
├─ memory_report.txt
├─ storage_report.txt
├─ services_report.txt
├─ optimization_report.md            (este documento)
├─ original_configuration/
│  ├─ power_hidden.txt               (powercfg /qh SUB_PROCESSOR)
│  ├─ counter_sets.txt
│  ├─ advanced_settings.txt
│  ├─ xtu_reg.txt
│  └─ diagnostic_log.txt             (mediciones de frecuencia y evidencia)
└─ restore_scripts/
   └─ README.md                      (aún sin cambios que restaurar)
```

---

## 5. Decisiones que necesito de ti para pasar a FASE C

Por favor indícame cuáles de estas acciones autorizas (puedes elegir varias o ninguna):

1. **Revisar/restablecer el perfil de Intel XTU desde su interfaz** (tú lo haces; yo puedo guiarte). Es el paso más importante.
2. **Entrar en BIOS y verificar que Turbo Boost esté en Enabled** (tú lo haces; yo no toco BIOS).
3. **Mover el archivo de paginación a C: (NVMe)** — requiere **reinicio** → necesito autorización explícita.
4. **Deshabilitar servicios/programas de inicio concretos** (dime cuáles; se hará con respaldo individual).
5. **Reconstruir contadores de rendimiento** (`lodctr /r`) — requiere elevación.
6. **No aplicar cambios aún** y que prepare solo los scripts de restauración/verificación.

Mientras tanto, **el sistema permanece exactamente como estaba al inicio de la auditoría**.

---

## 6. FASE C y D — estado final de esta sesión

**Decisiones del usuario:**
- ✅ Autorizados: mover pagefile a NVMe, reconstruir contadores y guía XTU/BIOS.
- ❌ No autorizado: deshabilitar ningún servicio/programa de inicio (se respeta: **no se ha tocado ninguno**).
- ❌ No autorizado: reiniciar o apagar el equipo.

**Limitación técnica encontrada:** la sesión de la auditoría se ejecuta como `ERNESTICOPC\erne`
con **`IsInRole(Administrator) = False`**. Por tanto **no se ha aplicado ningún cambio de
configuración del sistema**: ni el pagefile, ni `lodctr /r`, ni servicios, ni registro.

**Entregables preparados para que el usuario los ejecute como Administrador:**
- `restore_scripts/apply_pagefile_to_nvme.ps1` + `restore_pagefile.ps1`
  (respaldo: `original_configuration/pagefile_backup.json`; registro: `pagefile_change_log.txt`).
  ⚠️ El cambio del pagefile **requiere reinicio** para surtir efecto; no se ha reiniciado nada.
- `restore_scripts/rebuild_performance_counters.ps1` + `restore_performance_counters.ps1`
  (respaldo: `original_configuration/counter_backup/`).
- `guides/xtu_bios_guide.md` — pasos para que el usuario restablezca XTU y verifique Turbo en BIOS.

**FASE D (verificación):** pendiente. No hay cambios que verificar en el sistema porque no se
aplicaron. Cuando el usuario ejecute los scripts y autorice un reinicio, se ejecutarán
comandos de solo lectura para comparar antes/después y confirmar que no hay errores.

**Estado del sistema al cerrar esta sesión:** idéntico al del inicio de la auditoría
(plan de energía Alto rendimiento, pagefile en D:, contadores sin reconstruir, servicios
y programas de inicio sin cambios, XTU y BIOS sin tocar).

---

## 7. Corrección del hallazgo CRÍTICO — Turbo Boost confirmado (14:39)

**Evidencia aportada por el usuario (captura de Intel XTU 7.3.0.33):**

| Sensor XTU | Valor |
|---|---|
| Perfil guardado seleccionado | **Default** (no hay perfil personalizado) |
| Max Core Frequency | **4,54 GHz** |
| Processor Cache Frequency | 3,80 GHz |
| CPU Utilization | 3 % |
| Active Core Count | 1 |
| Package Temperature | 54 °C |
| Package TDP | 31 W |
| Thermal Throttling | **No** |
| Power Limit Throttling | **No** |
| Current/EDP Limit Throttling | **No** |
| Motherboard VR Thermal Throttling | **No** |
| PMAX Throttling | **No** |
| Vmax Stress Throttling | **No** |

**Interpretación:**

1. El i7-11700 **sí alcanza su turbo** (4,54 GHz en un núcleo con carga ligera). Está dentro de la especificación (turbo máx. 4,9 GHz de un núcleo, con escalado según carga/temperatura).
2. **No hay ningún tipo de throttling** activo. La CPU no está limitada por temperatura, potencia, corriente ni VR.
3. El perfil de XTU es **Default**, por lo que **XTU no es la causa** de ninguna limitación. No hay que restablecer nada en XTU.
4. La medición de 2496 MHz de la FASE A (contador `Frecuencia del procesador`, `Win32_Processor.CurrentClockSpeed` y evento ID 55 con "Frecuencia nominal 2496") era **un artefacto de medición**: esos interfaces reportan la frecuencia nominal/base en esta CPU con control CPPC/ACPI, no la frecuencia real instantánea. El error fue interpretar ese valor como un bloqueo.
5. La guía `guides/xtu_bios_guide.md` sigue siendo válida como referencia, pero **ya no es necesario aplicarla**: no hay evidencia de limitación por XTU ni por BIOS.

**Estado corregido del hallazgo:** de 🔴 CRÍTICO a ✅ **CORRECTO**. El objetivo del usuario ("evidencia de que el procesador puede alcanzar su rendimiento turbo") **ya está cumplido** con esta captura.

**Única verificación pendiente opcional:** observar el valor "Max Core Frequency" de XTU durante una carga controlada de varios núcleos para confirmar el escalado all-core (señalado por el usuario o con una prueba breve acordada). No se ha ejecutado nada adicional.