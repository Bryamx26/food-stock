# Food&Stock — Gestión de cocina y food cost

Aplicación web para gestionar la parte económica y operativa de una cocina profesional.

**Estado actual: Fase 1 — Escandallos y calculadora de food cost.** Es una aplicación funcional con base de datos real (SQLite), API y tests. No contiene datos de ejemplo ni integraciones simuladas: se empieza con la base de datos vacía.

## Qué hace la Fase 1

- **Ingredientes**: formato de compra (g, kg, ml, l, ud), precio del formato sin IVA, mermas por defecto (limpieza, pelado, cocción, preparación). Calcula precio €/kg·l·ud, % de aprovechamiento y coste real por unidad neta.
- **Escandallos** de platos y de elaboraciones intermedias (salsas, fondos, masas, purés…):
  - Cantidades en peso **bruto** o **neto**; la aplicación calcula el otro.
  - Mermas del ingrediente o mermas propias de esa receta.
  - **Subrecetas**: una elaboración se usa como ingrediente de otra receta, a su coste por kg/l/ud producido. Se detectan referencias circulares.
  - Coste por línea, coste total, coste por ración, PVP sin IVA, **food cost %**, **margen bruto** (€ y %) y **PVP recomendado** para el food cost objetivo.
  - Cálculo en vivo mientras se edita.
- **Actualización automática**: al cambiar el precio de un ingrediente se recalculan todos los escandallos que lo usan (también a través de subrecetas). Se guarda el **historial de precios** de cada ingrediente y el **historial de costes** de cada receta.
- **Integridad**: si un cambio deja algún escandallo incalculable (por ejemplo, cambiar un ingrediente de kg a ud cuando una receta lo usa en g), se rechaza y no se guarda nada. No se pueden borrar ingredientes ni subrecetas en uso.
- **Ajustes**: moneda (EUR por defecto), formato regional, IVA por defecto (12 %, hostelería en Bélgica) y food cost objetivo.
- Interfaz en español, preparada para neerlandés, inglés y francés (`web/src/i18n`). Diseño responsive.

## Fórmulas

Todas las cantidades se convierten internamente a unidad base (g, ml o ud) para no mezclar escalas.

| Concepto | Fórmula |
|---|---|
| Precio por unidad base | precio del formato / cantidad del formato |
| Aprovechamiento | (1 − limpieza) × (1 − pelado) × (1 − cocción) × (1 − preparación) — las mermas son **sucesivas**, no se suman |
| Peso neto | peso bruto × aprovechamiento |
| Peso bruto | peso neto / aprovechamiento |
| Coste de la línea | peso bruto × precio por unidad base (se paga lo que se compra) |
| Coste real neto | precio por unidad base / aprovechamiento |
| Coste por ración | coste total / raciones |
| Coste de subreceta | coste total de la elaboración / cantidad producida |
| PVP sin IVA | PVP / (1 + IVA) |
| Food cost % | coste por ración / PVP sin IVA × 100 |
| Margen bruto | PVP sin IVA − coste por ración |
| PVP recomendado | coste por ración / food cost objetivo × (1 + IVA) |

Ejemplo: 10 % de limpieza y 20 % de cocción dan un aprovechamiento de 0,9 × 0,8 = **72 %** (no 70 %).

El motor de cálculo está en `src/domain/costing.ts` y cubierto por tests (`npm test`).

## Puesta en marcha

Requisitos: Node.js 20 o superior.

```bash
npm install
npm run dev        # API en :3001 y web en http://localhost:5173
npm test           # tests del motor de cálculo y de la API
npm run build      # compila la web en dist/
npm start          # sirve API + web compilada en http://localhost:3001
```

La base de datos se crea en `data/food-stock.db` (configurable con `DB_FILE`). Para hacer copia de seguridad basta con copiar ese archivo con la aplicación parada.

## Arquitectura

```
src/
  domain/          Lógica de negocio pura (sin base de datos ni HTTP), con tests
    units.ts       Unidades y conversiones
    costing.ts     Motor de escandallos: mermas, subrecetas, food cost, márgenes
  server/          API REST (Express) + SQLite (better-sqlite3)
    db.ts          Esquema y migraciones versionadas
    schemas.ts     Validación de entrada (zod)
    service.ts     Casos de uso: transacciones, historial, recálculo
    app.ts         Rutas HTTP
web/src/           Interfaz React + Vite
  pages/           Escandallos, editor de receta, ingredientes, ajustes
  i18n/            Textos de la interfaz por idioma
```

Principios que permiten crecer sin rehacer:

1. **El dominio es puro.** Los cálculos no dependen de la base de datos ni de la interfaz. El mismo motor que calcula un escandallo calculará el consumo teórico de una venta, las necesidades de un plan de producción o un pedido.
2. **Todo cambio es una transacción.** Cada operación valida que todos los escandallos afectados siguen siendo calculables antes de confirmar.
3. **Historial, no sobrescritura.** Los precios y costes se versionan; los movimientos de inventario serán un registro de solo inserción.
4. **Migraciones versionadas** (`PRAGMA user_version`): cada módulo nuevo añade una migración.
5. **Integraciones como adaptadores.** Cada proveedor (HANOS, Growzer…) o POS será un adaptador que importa a tablas comunes; el resto de la aplicación no conoce el origen.

### Modelo de datos actual (Fase 1)

```
ingredients ──< ingredient_price_history
     │
     └──< recipe_lines >── recipes ──< recipe_cost_snapshots
               │              ▲
               └─ sub_recipe ─┘        settings
```

- `ingredients`: formato de compra, precio, mermas por defecto.
- `ingredient_price_history`: cada cambio de precio o formato, con fecha.
- `recipes`: tipo (plato / elaboración), cantidad producida, raciones, PVP, IVA.
- `recipe_lines`: ingrediente **o** subreceta, cantidad, unidad, bruto/neto, mermas propias opcionales.
- `recipe_cost_snapshots`: foto del coste cada vez que cambia, con el motivo.

### Modelo previsto para las siguientes fases

| Módulo | Tablas nuevas | Relación con lo existente |
|---|---|---|
| Usuarios y permisos | `users`, `roles`, `audit_log` | Autoría de cada cambio; roles (admin, chef, compras, consulta) |
| Proveedores | `suppliers`, `supplier_products` (referencia, formato, precio), `supplier_price_history` | `supplier_products.ingredient_id` → el precio del ingrediente sale del producto preferido |
| Inventario | `stock_locations`, `stock_movements` (entrada, salida, consumo, merma, caducidad, ajuste), `stock_counts`, `stock_lots` (caducidad) | Stock = suma de movimientos; mínimos por ingrediente |
| Mermas | `waste_events` (tipo, cantidad, coste) | Genera `stock_movements`; informe de pérdidas en € |
| Compras y pedidos | `purchase_orders`, `purchase_order_lines`, `goods_receipts`, `invoices` | Recepción → entrada de stock + actualización de precio |
| Ventas | `sales_imports`, `sales` (plato, cantidad, precio, descuento, fecha/hora) | Cada venta descuenta el consumo teórico con el motor de escandallos |
| Producción | `production_plans`, `production_batches` | Consume ingredientes y genera stock de elaboraciones |
| Previsión | `forecasts`, `forecast_lines`, `events` | Ventas previstas × escandallos − stock − pedidos pendientes, redondeado a formatos de compra |
| Informes | — | Exportación PDF / Excel / CSV de las vistas |

### Integraciones con proveedores (HANOS, Growzer)

Se implementarán solo mediante **API oficial, acceso autorizado o importación de archivos** que el proveedor facilite (catálogos, listas de precios, facturas o albaranes en CSV/Excel/PDF). Antes de construir cada conector hay que confirmar con el proveedor qué canal ofrece a su cuenta de cliente. Hasta entonces no hay ninguna conexión, ni simulada ni con datos ficticios.

## Hoja de ruta

1. ✅ Escandallos y food cost
2. Usuarios, roles y registro de cambios
3. Proveedores y catálogo (importación de archivos primero, API cuando esté disponible)
4. Inventario, mermas y caducidades
5. Ventas (importación CSV/Excel y entrada manual; POS cuando haya integración)
6. Compras y pedidos automáticos por proveedor
7. Producción
8. Dashboard de rentabilidad y previsión
9. Informes y exportaciones; idiomas nl/en/fr
