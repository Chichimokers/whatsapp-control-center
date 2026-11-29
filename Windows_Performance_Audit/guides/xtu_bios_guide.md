# Guía segura: XTU y BIOS (la ejecutas tú, sin overclocking)

**Objetivo:** recuperar el Turbo Boost de fábrica del i7-11700. La CPU está fija en 2496 MHz (25×100) bajo carga. Windows ya está bien configurado; el límite está en XTU o en la BIOS.

> No modifiques voltajes, multiplicadores por encima del turbo de fábrica ni ajustes de energía de la CPU. Solo **restaura valores de fábrica / activa Turbo**.

## Paso 1 — Intel Extreme Tuning Utility (XTU)

El servicio `XTU3SERVICE` está activo y en cada arranque inicializa "Real-Time Turbo Override Access" (`PerformanceSettings.bin` modificado el 18/11/2026). Un perfil guardado con Turbo desactivado o ratio 25× explicaría exactamente los 2496 MHz.

1. Cierra XTU si está abierto.
2. Abre **Intel Extreme Tuning Utility** desde el menú Inicio.
3. Si pide permisos/elevación, acéptalos (es una app local, instalada).
4. En la esquina superior derecha, abre el selector de **perfiles**.
5. Busca un perfil personalizado ("Custom", "My Profile", etc.). Selecciónalo y pulsa **Restore defaults / Apply defaults** (también puede llamarse "Reset profile").
6. Comprueba en la pestaña de CPU:
   - **Turbo Boost Technology: Enabled**
   - **Core Ratio / Turbo Ratio Limit:** valores automáticos (no 25)
   - **Processor Power Limit (PL1/PL2):** valores por defecto (no limitados a la baja)
   - **Voltage Mode:** Auto (no manual)
7. Pulsa **Apply** y cierra la aplicación.
8. Reinicia el equipo (tú decides cuándo) y vuelve a medir la frecuencia.

**Si prefieres no usar XTU:** desinstálalo desde *Configuración → Aplicaciones* y reinicia. El controlador/service puede quedar; dime si quieres que prepare un script para deshabilitar `XTU3SERVICE` con respaldo de su `StartType`.

## Paso 2 — BIOS (si XTU no era la causa)

En una placa MSI (MS-7D22):

1. Reinicia y pulsa **Supr** (Delete) repetidamente durante el arranque para entrar en BIOS.
2. Cambia el idioma a inglés si lo necesitas para seguir las etiquetas.
3. Modo **Advanced** (F7).
4. Ve a **OC → Advanced CPU Configuration** (o **CPU Features**):
   - **Intel Turbo Boost Technology: Enabled**
   - **Intel SpeedStep Technology: Enabled**
   - **CPU Ratio / Core Ratio: Auto** (no "Fixed 25", no "By Core Usage" con valores bajos)
   - **Enhanced Turbo: Disabled** (esto es overclocking automático; no lo actives)
5. Comprueba que no haya un **CPU Cooler Tuning** forzando un límite de potencia muy bajo. Déjalo en **Auto** / **Default** (no "Water Cooler" ni perfiles restrictivos).
6. Pulsa **F10** para guardar y salir (Guardar cambios = Yes).

**No toques:** voltajes (CPU Core Voltage), PLL, multiplicadores manuales por encima del turbo de Intel ni ajustes de memoria XMP si no sabes lo que haces.

## Paso 3 — Verificación (después del reinicio)

Ejecuta en PowerShell, con alguna carga de fondo:

```powershell
Get-Counter '\Información del procesador(0,_total)\Frecuencia del procesador' -SampleInterval 1 -MaxSamples 8 |
  ForEach-Object { $_.CounterSamples.CookedValue }
```

**Resultado esperado:** valores muy por encima de 2496 (por ejemplo 3000–4900 MHz según la carga). Si sigue en 2496, vuelve a revisar XTU y BIOS.

También puede verse en MSI Afterburner (ya instalado): el sensor "CPU clock" debe subir con la carga.

## Notas

- Tanto XTU como BIOS **requieren reiniciar**; por eso no lo he hecho yo.
- No he modificado nada de lo anterior: solo he leído archivos y registros.
