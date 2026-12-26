# Sistema de Colmado RD 🇩🇴

Aplicación web para administrar un colmado en República Dominicana, con catálogo público y panel administrativo privado. Moneda: RD$ (DOP).

## Tecnología

- Node.js 20 o superior
- Express
- PostgreSQL: PGlite local y persistente para desarrollo; PostgreSQL remoto opcional para producción
- HTML, CSS y JavaScript sin framework de frontend
- Contraseñas y PIN almacenados con hash bcrypt
- Sesiones firmadas en cookie HttpOnly

## Funciones incluidas

### Catálogo público
- Catálogo base precargado con 715 productos únicos en 13 categorías dominicanas; el colmadero solo debe introducir el precio y la existencia real para publicarlos.
- Fotografías asociadas al SKU y presentación exactos. Las fotos de Open Food Facts, Open Beauty Facts y Open Products Facts muestran su fuente y atribución CC BY-SA 4.0; si no hay coincidencia suficiente, el producto conserva su foto anterior o muestra un marcador neutro, nunca la foto de otro producto.
- Modalidad definida por producto: libra, unidad, pieza, manojo, mazorca, lata, frasco, botella, sobre, funda, bolsa, paquete, caja, cartón, six pack, galón o combo.
- Disponibilidad en tiempo real, ofertas por fecha, búsqueda y carrito.
- Los productos sin precio y existencia permanecen ocultos a los clientes. Los artículos agotados se muestran como agotados, sin permitir agregarlos al carrito.
- Los pedidos de la página reservan inventario al registrarse; cancelar un pedido devuelve las existencias. Las ventas de caja también descuentan inventario.
- Avisos de productos por agotarse y accesos rápidos para actualizar precios y cantidades desde Administración. El catálogo de clientes refresca existencias cada 15 segundos y el panel refresca las alertas del resumen cada 30 segundos.
- Para cerveza, el cliente declara ser mayor de 18 años y el personal debe verificar la identificación antes de entregar.
- Dirección, sector, teléfono, nota y método de pago.
- Registro del pedido antes de abrir el mensaje preparado de WhatsApp.

### Administración privada
- Resumen de ventas, pedidos abiertos y productos bajos de inventario.
- Productos, imágenes, precios de venta, costos por modalidad y ofertas.
- Caja / POS: ventas presenciales, descuentos, medios de pago, cálculo de devuelta y ticket imprimible.
- Pedidos: estados, asignación de repartidor y costo real de delivery.
- Inventario físico, diferencias y registro histórico de conteos.
- Empleados, contraseñas, PIN y permisos por área.
- Configuración del negocio, teléfono y WhatsApp, tarifa de delivery e ITBIS configurable.
- Cuadre diario, métodos de pago, efectivo esperado, diferencias y costos de delivery.

## Accesos separados

- **Catálogo para clientes:** abre la dirección principal del sitio (`/`). Solo contiene productos, carrito y envío de pedidos.
- **Acceso del personal:** abre `/admin`. Allí aparece únicamente el formulario de inicio de sesión o la creación inicial del administrador.
- **Panel privado:** se entrega en `/admin/panel` solo cuando el servidor valida una sesión activa. Los archivos del panel están fuera de la carpeta pública y las API administrativas siguen protegidas por autenticación y permisos.

Los clientes no reciben el HTML ni el JavaScript del panel desde el catálogo público. No hay un botón de Administración en la tienda.

## Sincronizar fotos exactas de productos

Ejecuta `npm run sync:product-images` para buscar imágenes frontales por nombre, marca, peso/volumen y tipo de envase. El proceso usa Open Food Facts para alimentos y bebidas, Open Beauty Facts para cosméticos y cuidado personal y Open Products Facts para limpieza y otros artículos.

Solo reemplaza la foto cuando la coincidencia es suficientemente precisa. Los resultados dudosos o sin foto frontal quedan en el informe `reports/openfacts-image-audit.json` y no se asignan a otro producto. Las imágenes se mantienen alojadas en sus bases de origen y se guarda el enlace del producto, el código de barras y la referencia CC BY-SA 4.0.

La búsqueda respeta el límite público de consultas de cada base. No uses el proceso como búsqueda en vivo para cada cliente; ejecútalo únicamente cuando actualices el catálogo. Los combos necesitan una composición propia y no se toman como si fueran un producto individual.

## Ejecución en GitHub Codespaces

No necesitas instalar PostgreSQL ni crear una base de datos externa para comenzar.

```bash
npm install
npm start
```

Abre el puerto **3000** desde la pestaña **Ports** de Codespaces. La primera ejecución crea automáticamente la base de datos local.

Los datos se guardan en `data/colmado` y permanecen entre reinicios mientras conserves esa carpeta. Está excluida de Git para evitar subir datos del negocio al repositorio. Haz copias de seguridad de esa carpeta con regularidad.

El primer acceso a **Administración** permite crear el administrador principal. Esa opción se cierra automáticamente cuando existe la primera cuenta.

## Variables de entorno

| Variable | Uso |
| --- | --- |
| `USE_REMOTE_DATABASE` | `true` para PostgreSQL remoto; por defecto se usa la base local integrada |
| `DATABASE_URL` | URL de PostgreSQL remoto; solo se necesita cuando `USE_REMOTE_DATABASE=true` |
| `PGSSL` | `true` si el proveedor PostgreSQL remoto requiere SSL |
| `SESSION_SECRET` | Secreto privado para firmar sesiones; obligatorio en producción |
| `PORT` | Puerto HTTP; el proveedor puede asignarlo automáticamente |
| `NODE_ENV` | Usa `production` en producción |

En desarrollo, la base local se selecciona por defecto aunque exista una variable `DATABASE_URL` antigua. Para usar PostgreSQL remoto, activa explícitamente `USE_REMOTE_DATABASE=true`.

## Publicación

Para publicarlo en Render u otro proveedor:

- Configura una base PostgreSQL persistente.
- Define `USE_REMOTE_DATABASE=true`, `DATABASE_URL`, `SESSION_SECRET` y, cuando corresponda, `PGSSL=true`.
- Build command: `npm install`.
- Start command: `npm start`.
- Configura el servicio para usar el puerto definido por `PORT`.

La aplicación crea las tablas y valores iniciales al arrancar. Las plantillas incluyen precios y existencias iniciales temporales de demostración: revisa y sustituye esos valores por los precios y cantidades físicos reales antes de vender.

## Notas importantes antes de operar

- Configura el número de WhatsApp internacional del colmado en Configuración, solo dígitos con código de país (por ejemplo, 1809…).
- Completa costo de compra para cada modalidad de los productos. La tarjeta de ganancia estimada se habilita cuando los costos de los productos activos están completos.
- La existencia de cada SKU se registra en la unidad indicada en su presentación: productos a granel y artículos pesados en libras; productos empacados por paquete, funda, bolsa, lata, botella, caja, six pack, cartón o presentación exacta.
- Las cantidades de productos vendidos por unidad son enteras; los productos por libra admiten fracciones. No se convierte automáticamente una caja o saco a unidades de otro SKU: cada presentación mantiene su propio conteo.
- Tras actualizar una modalidad de venta, realiza un conteo físico de los productos afectados. El sistema conserva el número anterior de existencias y no lo transforma de piezas a libras.
- Se corrigieron los SKU repetidos de las presentaciones de arroz Bisonó y cajas de cerveza; cada presentación tiene un código único.
- Verifica precios, unidades de inventario, tasa de ITBIS y tarifa de delivery antes de empezar a vender.
- Las órdenes se guardan antes de abrir WhatsApp. Abrir WhatsApp no significa que el cliente haya enviado o confirmado el mensaje.
- El estado Entregado descuenta inventario una sola vez. No se permite retroceder un pedido ya entregado.
- La base local está pensada para desarrollo o uso en una instancia individual. Para producción con varios procesos/instancias, utiliza PostgreSQL remoto persistente.

## API de salud

`GET /api/health` comprueba que el servidor puede conectarse a la base activa.
