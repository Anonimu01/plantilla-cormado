# Sistema de Colmado RD 🇩🇴

Aplicación web para administrar un colmado en República Dominicana, con catálogo público y panel administrativo privado. Moneda: RD$ (DOP).

## Tecnología

- Node.js 20 o superior
- Express
- PostgreSQL
- HTML, CSS y JavaScript sin framework de frontend
- Contraseñas y PIN almacenados con hash bcrypt
- Sesiones firmadas en cookie HttpOnly

## Funciones incluidas

### Catálogo público
- Productos activos organizados en las ocho categorías del colmado dominicano.
- Modalidades por libra, al detalle/porción y por unidad/paquete/caja.
- Disponibilidad, ofertas por fecha, búsqueda y carrito.
- Dirección, sector, teléfono, nota y método de pago.
- Registro del pedido en PostgreSQL antes de abrir el mensaje preparado de WhatsApp.

### Administración privada
- Resumen de ventas, pedidos abiertos y productos bajos de inventario.
- Productos, imágenes, precios de venta, costos por modalidad y ofertas.
- Caja / POS: ventas presenciales, descuentos, medios de pago, cálculo de devuelta y ticket imprimible.
- Pedidos: estados, asignación de repartidor y costo real de delivery.
- Inventario físico, diferencias y registro histórico de conteos.
- Empleados, contraseñas, PIN y permisos por área.
- Configuración del negocio, teléfono y WhatsApp, tarifa de delivery e ITBIS configurable.
- Cuadre diario, métodos de pago, efectivo esperado, diferencias y costos de delivery.

## Ejecución local

1. Instala Node.js 20+ y PostgreSQL.
2. Crea una base de datos vacía, por ejemplo `colmado`.
3. Copia `.env.example` a `.env`.
4. Completa `DATABASE_URL` y configura un `SESSION_SECRET` largo y aleatorio.
5. Instala dependencias y arranca:

```bash
npm install
npm start
```

Abre `http://localhost:3000`. El primer acceso a **Administración** permite crear el administrador principal. Esa opción se cierra automáticamente cuando existe la primera cuenta.

## Variables de entorno

| Variable | Uso |
| --- | --- |
| `DATABASE_URL` | URL de conexión PostgreSQL |
| `PGSSL` | `true` si el proveedor PostgreSQL requiere SSL |
| `SESSION_SECRET` | Secreto privado para firmar sesiones |
| `PORT` | Puerto HTTP; el proveedor puede asignarlo automáticamente |
| `NODE_ENV` | Usa `production` en producción |

No subas el archivo `.env` ni compartas sus secretos. Usa variables de entorno privadas en el alojamiento.

## Publicación

Para publicarlo en Render u otro proveedor:

- Crea una base PostgreSQL persistente.
- Configura `DATABASE_URL`, `SESSION_SECRET` y, cuando corresponda, `PGSSL=true`.
- Build command: `npm install`.
- Start command: `npm start`.
- Configura el servicio para usar el puerto definido por `PORT`.

La tabla de base de datos y los valores iniciales se crean al arrancar el servidor. La aplicación no incluye una base de datos de ejemplo ni productos ficticios: añade el inventario real desde el panel.

## Notas importantes antes de operar

- Configura el número de WhatsApp internacional del colmado en Configuración, solo dígitos con código de país (por ejemplo, 1809…).
- Completa costo de compra para cada modalidad de los productos. La tarjeta de ganancia estimada se habilita cuando los costos de los productos activos están completos.
- Verifica precios, unidades de inventario, tasa de ITBIS y tarifa de delivery antes de empezar a vender.
- Las órdenes se guardan antes de abrir WhatsApp. Abrir WhatsApp no significa que el cliente haya enviado o confirmado el mensaje.
- El estado Entregado descuenta inventario una sola vez. No se permite retroceder un pedido ya entregado.
- La aplicación aún debe conectarse a una base PostgreSQL real y desplegarse en un proveedor para recibir pedidos por Internet. El repositorio por sí solo no constituye un servicio publicado.

## API de salud

`GET /api/health` comprueba que el servidor puede conectarse a PostgreSQL.
