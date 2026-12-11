# Evidencias

Capturas del sistema funcionando, tomadas el 27 de noviembre de 2026 con la **organización de demostración**: todos los nombres, DNI y montos son ficticios. Se obtuvieron con un navegador automatizado (Playwright con Edge) recorriendo la aplicación real contra una base PostgreSQL con los datos de demostración.

| # | Captura | Qué demuestra |
|---|---|---|
| 1 | [Tablero](01-tablero.png) | Capital total, intereses ganados, cobrado del mes, vencido por cobrar, cartera en riesgo (7 y 30 días), más atrasados y próximos vencimientos |
| 2 | [Simulador](02-simulador.png) | Plan de cuotas, total a pagar y tasa efectiva anual, calculados por la API sin guardar nada |
| 3 | [Detalle de un préstamo en mora](03-detalle-prestamo-con-mora.png) | Política de mora (L 25 por día tras 2 días de gracia), cuotas vencidas resaltadas y recibos numerados |
| 4 | [Pago registrado](04-pago-registrado.png) | Cobro aplicado a mora, interés y capital, con recibo emitido y enlace al PDF |
| 5 | [Verificación del QR del recibo](05-verificacion-qr-recibo.png) | Página pública que confirma si un recibo es auténtico, mostrando solo lo necesario (nombre abreviado, sin DNI) |
| 6 | [Tablero en el teléfono](06-tablero-movil.png) | Diseño adaptado a pantalla pequeña, con el menú inferior |
| 7 | [Formulario público de solicitud](07-formulario-publico.png) | Lo que ve quien pide un préstamo: solo las preguntas, nunca las reglas ni el puntaje |
| 8 | [Bandeja de precalificación](08-bandeja-precalificacion.png) | Solicitudes con su resultado orientativo (aplica, revisar, no aplica) |
| 9 | [Solicitud explicada](09-solicitud-explicada.png) | El sistema dice **por qué** salió así: la regla que descartó o los puntos que sumó |
| 10 | [Decisión humana](10-decision-humana.png) | La decisión final es de una persona; si contradice al sistema, la nota es obligatoria |
| 11 | [Cobro guardado sin conexión](11-cobro-guardado-sin-conexion.png) | Sin internet, el cobro no se pierde: queda en el equipo y la pantalla lo dice |
| 12 | [Aviso de cobros pendientes](12-aviso-cobros-pendientes.png) | Aviso fijo con "Sin conexión" y los cobros por enviar |
| 13 | [Aplicación abierta sin internet](13-app-abierta-sin-internet.png) | Tras recargar sin conexión, la aplicación abre desde la memoria del service worker y conserva la cola |
| 14 | [Importar cartera: revisión correcta](14-importar-cartera-revision.png) | Pasar el cuaderno al sistema: se revisa cada préstamo (al día, atrasado, pagado) antes de guardar |
| 15 | [Importar cartera: errores](15-importar-cartera-errores.png) | Si una fila falla, **no se importa nada** y se dice la línea y el motivo (aquí, un pago con fecha futura y un DNI inválido) |
| 16 | [Contabilidad](16-contabilidad-resumen.png) | Estado de resultados y balance general; "lo que tienes" siempre es igual a "lo que es tuyo" |
| 17 | [Liquidación anticipada](17-liquidacion-anticipada.png) | "¿Cuánto para cancelar hoy?": desglose y el interés futuro que se perdona |
| 18 | [Pagos reportados por clientes](18-pagos-reportados.png) | Bandeja donde el prestamista revisa los pagos que los clientes avisan desde su portal |
| 19 | [Registrar contacto de cobranza](19-contacto-cobranza.png) | Cada llamada, mensaje o visita queda anotada, con la promesa de pago (fecha y monto) si la hay |
| 20 | [Cobranza con promesas](20-cobranza-promesas.png) | La lista de atrasados muestra el último contacto y si la promesa está pendiente, cumplida o incumplida |
| 21 | [Exportar datos](21-exportar-datos.png) | El prestamista descarga clientes, préstamos y pagos en CSV; el documento sale enmascarado |
| 22 | [Aviso de privacidad](22-aviso-privacidad.png) | Página pública en lenguaje sencillo (borrador pendiente de revisión legal) |
| 23 | [Historial de contactos](23-historial-contactos.png) | En cada préstamo, el historial de contactos que no se puede editar ni borrar |
| 24 | [Cuentas de cobro](24-cuentas-de-cobro.png) | El dueño registra en Equipo las cuentas donde recibe pagos |
| 25 | [Desembolso sin caja](25-desembolso-sin-caja.png) | El sistema rechaza entregar un préstamo si caja y bancos no alcanzan y dice cuánto hay |
| 26 | [Fiador del préstamo](26-fiador-del-prestamo.png) | Datos del fiador con el DNI enmascarado; sale en el contrato y el pagaré |
| 27 | [Checklist de entrevista](27-checklist-entrevista.png) | Siete puntos por confirmar antes de decidir una solicitud; se guarda al marcar |
| 28 | [Portal: dónde pagar](28-portal-donde-pagar.png) | El cliente ve las cuentas del prestamista, descarga su contrato y sus recibos |
| 29 | [Documentos del cliente](29-documentos-del-cliente.png) | Fotos o PDF del DNI y otros documentos; las fotos grandes se reducen solas |
| 30 | [Contrato firmado](30-contrato-firmado.png) | El escaneo del contrato firmado queda en el préstamo |
| 31 | [Portal: comprobante](31-portal-comprobante.png) | El cliente adjunta la foto de su comprobante al avisar un pago |
| 32 | [Pagos reportados con comprobante](32-pagos-reportados-comprobante.png) | El personal ve el comprobante antes de aprobar |
| 33 | [Configuración](33-configuracion.png) | Datos del negocio, tope legal de la tasa y valores iniciales de un préstamo |
| 34 | [Pedidos de clientes](34-pedidos-de-clientes.png) | Préstamos que piden los clientes desde su portal; el dueño decide |
| 35 | [Copia completa](35-copia-completa-json.png) | Descarga de todos los datos en un archivo JSON con huella de integridad |
| 36 | [Tablero: concentración y liquidez](36-tablero-concentracion-liquidez.png) | Mayor deudor frente al capital y días de desembolsos que cubre la caja |
| 37 | [Equipo: restablecer contraseña](37-equipo-restablecer-contrasena.png) | El dueño crea una contraseña provisional para quien la olvidó |
| 38 | [Castigar un préstamo](38-castigar-prestamo.png) | Dar por perdido un préstamo, con motivo y confirmación |
| 39 | [Guía de riesgo](39-guia-de-riesgo.png) | Nivel de riesgo con sus motivos y reglas, solo con el historial de pagos |
| 40 | [Conciliación bancaria](40-conciliacion-bancaria.png) | El estado de cuenta del banco (CSV) contra los pagos del sistema |
| 41 | [Ubicación del cobro](41-ubicacion-del-cobro.png) | El dueño ve dónde se cobró un pago (solo si quien cobró lo compartió) |
| 42 | [Ruta del día](42-ruta-del-dia.png) | A quién ver hoy, en orden, con cómo contactarlo |
| 43 | [Alertas del tablero](43-alertas-del-tablero.png) | Avisos cuando se pasan los límites de concentración y liquidez |
| 44 | [Capital disponible](44-capital-disponible.png) | Al crear un préstamo se ve cuánto se puede prestar y no se deja pasar de ahí |
| 45 | [Teléfono y modo oscuro](45-telefono-modo-oscuro.png) | El menú en cajón con todo adentro y el modo oscuro |
| 46 | [Tablero ligero](46-tablero-ligero.png) | Solo lo esencial; el detalle explicado está en Contabilidad |
| 47 | [Tablero en modo oscuro](47-tablero-modo-oscuro.png) | Paleta nueva: botones y menú legibles en oscuro |
| 48 | [Portada de dos puertas](48-portada-dos-puertas.png) | «Soy prestamista» y «Necesito un crédito»: la plataforma de dos lados |
| 49 | [Comparar ofertas](49-comparar-ofertas.png) | María recibe tres ofertas ordenadas por costo real al año (TEA), calculado igual para todas |
| 50 | [Mercado del prestamista](50-mercado-del-prestamista.png) | El prestamista ve solicitudes de su zona sin datos personales, y ofrece, corrige o retira |
| 51 | [Métricas de la plataforma](51-plataforma-metricas.png) | % con oferta, % que terminó en elección, TEA ofrecida frente a elegida y oferta y demanda por zona |
| 52 | [Tablero con la barra superior](52-tablero-barra-superior.png) | Avisos, modo claro/oscuro y menú de la cuenta arriba a la derecha |
| 53 | [Ofertas en el teléfono](53-ofertas-en-el-telefono.png) | Una tarjeta por oferta, legible en pantalla pequeña |
| 54 | [Planes](54-planes.png) | Planes con límites que el sistema aplica; precios por confirmar |
| 55 | [Seguimiento del pedido](55-seguimiento-del-pedido.png) | Juan eligió la oferta más barata por costo real y ve que el prestamista aprobó su pedido |

| 56 | [Marca del negocio](56-marca-del-negocio.png) | El dueño sube su logo y elige su color; salen en la página de sus clientes, los recibos y el contrato |
| 57 | [Clave de API creada](57-clave-de-api-creada.png) | La clave de solo lectura se muestra completa **una sola vez**; no se puede cerrar sin confirmar que se guardó |
| 58 | [Claves de API](58-claves-de-api.png) | Lista de claves: solo el comienzo de cada una, su último uso y su estado; se revocan al instante |
| 59 | [Constancia de pagos pública](59-constancia-publica.png) | Cualquiera comprueba el código sin iniciar sesión; solo sale el nombre de pila con inicial y los hechos |
| 60 | [Resultados por cobrador](60-resultados-por-cobrador.png) | Clientes, préstamos, saldo, atraso y cobrado de la cartera de cada cobrador |
| 61 | [Lector de comprobantes](61-lector-de-comprobantes.png) | Foto de una transferencia: el sistema sugiere monto, fecha y referencia y la persona confirma con «Usar estos datos» |
| 62 | [Catálogo de una casa comercial](62-catalogo-casa-comercial.png) | Comercial La Económica con sus artículos y precios; el menú usa sus palabras («Ventas a plazos») |
| 63 | [Venta a plazos](63-venta-a-plazos.png) | Un televisor vendido con prima, entregado y con sus primeras cuotas pagadas: artículo, precio, prima, lo financiado y el plan de cuotas |
| 64 | [Arma tu sistema](64-arma-tu-sistema.png) | Núcleo y módulos con su precio mensual: el negocio paga solo lo que usa (precios sugeridos en la base local; los reales los fija la plataforma) |
| 65 | [Ranking de confianza](65-ranking-de-confianza.png) | Página pública: negocios verificados ordenados por su Índice de Confianza, con los pesos a la vista |
| 66 | [¿Cuánto te costaría?](66-cuanto-te-costaria.png) | Calculadora de la portada: total, cuota y TEA según 3 ofertas reales del mercado, y los tres tipos de negocio |
| 67 | [Planilla de deducciones](67-planilla-de-deducciones.png) | Cooperativa Empleados Copán: lo que se descuenta a cada colaborador el 15 de diciembre, por código de empleado, con su desglose. Es una fecha futura: se puede revisar y enviar el CSV a Recursos Humanos, y se aplica el día de pago |
| 68 | [Planilla aplicada](68-planilla-aplicada.png) | La planilla del 30 de noviembre ya aplicada: un pago con su recibo por colaborador (REC-000001 a REC-000006), todo en una sola operación |

Las capturas 62 a 68 se tomaron el 11 de diciembre de 2026 en la base local de pruebas, cargada con `db:reset:demo --sample` y `db:mercado`, con sus tres partes (todos los negocios y personas son inventados).

Las capturas 56 a 61 se tomaron el 7 de diciembre de 2026 en la base local de pruebas (todo ficticio). La 61 es el lector de comprobantes leyendo, en el navegador, una imagen de un comprobante inventado.

Las capturas 48 a 55 se tomaron el 5 de diciembre de 2026 en una base local limpia con datos de ejemplo (prestamistas «Financiera Occidente» y «Préstamos La Esperanza», y las personas «Juan Pérez» y «María López» son inventados), cargada con los comandos `db:reiniciar` y `db:mercado` y con las mismas rutas de la API que usa el sistema.

Estas capturas se actualizan en cada hito importante (ver la bitácora en [`docs/bitacora-ia.md`](../bitacora-ia.md)).
