export interface PaginationParams {
  page: number;
  pageSize: number;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export function parsePaginationQuery(
  query: Record<string, unknown>,
  defaultPageSize = 15,
): PaginationParams | undefined {
  if (query.page === undefined && query.pageSize === undefined) {
    return undefined;
  }
  const rawPage = Number(query.page ?? 1);
  const rawSize = Number(query.pageSize ?? query.limit ?? defaultPageSize);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const pageSize =
    Number.isFinite(rawSize) && rawSize >= 1
      ? Math.min(100, Math.floor(rawSize))
      : defaultPageSize;
  return { page, pageSize };
}

export function paginateArray<T>(
  rows: readonly T[],
  params: PaginationParams,
): PaginatedResult<T> {
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / params.pageSize));
  const page = Math.min(params.page, totalPages);
  const start = (page - 1) * params.pageSize;
  return {
    items: rows.slice(start, start + params.pageSize),
    total,
    page,
    pageSize: params.pageSize,
    totalPages,
  };
}

export async function runPaginatedQuery<T>(
  countFn: () => Promise<number>,
  findManyFn: (skip: number, take: number) => Promise<T[]>,
  params: PaginationParams,
): Promise<PaginatedResult<T>> {
  const total = await countFn();
  const totalPages = Math.max(1, Math.ceil(total / params.pageSize));
  const page = Math.min(params.page, totalPages);
  const skip = (page - 1) * params.pageSize;
  const items = await findManyFn(skip, params.pageSize);
  return {
    items,
    total,
    page,
    pageSize: params.pageSize,
    totalPages,
  };
}
