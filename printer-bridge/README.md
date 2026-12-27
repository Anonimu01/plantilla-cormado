# Conector local de impresora y gaveta

Este complemento se ejecuta en la computadora que puede alcanzar la impresora por la red local. No modifica el servidor de ventas.

## Requisitos
- Node.js 20 o superior.
- Impresora térmica de red compatible con ESC/POS, accesible por IPv4 privada y puerto TCP (habitualmente 9100).
- Para abrir una gaveta, debe estar conectada a la impresora y aceptar el pulso ESC/POS habitual del pin 2.

## Inicio
Desde la carpeta raíz del proyecto:

    node printer-bridge/server.js

El programa mostrará la dirección local y una clave aleatoria. Copia esa clave en Caja / Facturación → Impresora y gaveta. Mantén la ventana abierta mientras uses la impresión automática.

Para fijar una clave propia, define PRINTER_BRIDGE_TOKEN antes de iniciar el servicio. El puerto predeterminado es 17890; puede cambiarse con PRINTER_BRIDGE_PORT.

## Configuración en Caja
1. URL local: http://127.0.0.1:17890
2. Pega la clave mostrada por el conector.
3. Escribe la IP privada de la impresora y el puerto TCP.
4. Guarda y pulsa Probar conexión.
5. Prueba la impresión y la gaveta antes de activar las opciones automáticas.

La factura se guarda primero en el servidor. Solo después se envían el ticket y, si está activado, el pulso de gaveta. Un fallo de impresión no revierte ni duplica la venta.

## USB, Bluetooth y otras impresoras
Para impresoras USB o Bluetooth instaladas con sus controladores en Windows, macOS o Linux, usa Imprimir ticket y selecciona el equipo en el diálogo del navegador. Esta vía conserva el logo del colmado. La impresión ESC/POS directa y la apertura automática de gaveta de este conector son para impresoras de red compatibles.

No se puede garantizar cada modelo, protocolo, controlador o gaveta sin probar el hardware. La compatibilidad final depende del equipo, firmware, conexión y red.
