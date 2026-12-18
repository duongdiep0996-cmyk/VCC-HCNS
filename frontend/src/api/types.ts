/** Kiểu dữ liệu trả về từ API máy chủ (server/routes/*). */

export interface Me {
  id: number;
  username: string;
  full_name: string;
  role: string;
  roleName?: string;
  mustChangePassword: boolean;
  permissions: string[];
}

export interface Company { id: number; code: string; name?: string; active?: number }

/** GET /api/meta: dữ liệu nền dùng chung (server/routes/catalogs.js). */
export interface Meta {
  companies: Company[];
  permissions: Record<string, string>;
  today: string;
}

/** Danh sách phân trang (server/routes/util.js: pageMeta + rows). */
export interface Paged<T> {
  rows: T[];
  total: number;
  page: number;
  size: number;
  totalPages: number;
}
