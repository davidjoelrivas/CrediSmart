import { pageQuery, type PageInfo, type PageQuery } from "@app/contracts";

/** Lee `limit` y `offset` de la dirección (por omisión, 25 filas desde la primera). */
export function pageOf(query: unknown): PageQuery {
  return pageQuery.parse(query ?? {});
}

/**
 * Corta una lista que el servidor ya tiene armada (las que dependen de cálculos o vienen acotadas) y dice cuántas hay.
 * Las listas grandes de verdad (préstamos, clientes, bitácora) se paginan en la base de datos, no aquí.
 */
export function slicePage<T>(items: T[], page: PageQuery): { items: T[]; page: PageInfo } {
  return { items: items.slice(page.offset, page.offset + page.limit), page: { total: items.length, limit: page.limit, offset: page.offset } };
}
