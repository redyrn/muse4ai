import type { ApiScope } from "../types";

// Permissions are ordered read ⊂ generate ⊂ operator ⊂ staff. Operator is the Android/Windows
// Server Login role: it sees and works every employee task, but cannot read profile memory/files
// or change employees/accounts. Pure.

export const API_SCOPES: readonly ApiScope[] = ["read", "generate", "operator", "staff"];
const RANK: Record<ApiScope, number> = { read: 0, generate: 1, operator: 2, staff: 3 };

/** As Settings shows a key's permission (Vietnamese source text, translated when shown). */
export const API_SCOPE_LABEL: Record<ApiScope, string> = {
  read: "Chỉ xem tình trạng",
  generate: "Tạo và huỷ",
  operator: "Điều hành nhân viên",
  staff: "Quản lý nhân viên",
};

export function isApiScope(v: unknown): v is ApiScope {
  return typeof v === "string" && (API_SCOPES as readonly string[]).includes(v);
}

/** A stored permission this build does not know grants the least. */
export function parseApiScope(v: unknown): ApiScope {
  return isApiScope(v) ? v : "read";
}

export function scopeAllows(have: ApiScope, need: ApiScope): boolean {
  return RANK[have] >= RANK[need];
}

/** The permission a list of granted scope words amounts to (an OAuth grant, a stored app): the widest one in it. */
export function widestScope(scopes: readonly string[]): ApiScope {
  return scopes.includes("staff") ? "staff" : scopes.includes("operator") ? "operator" : scopes.includes("generate") ? "generate" : "read";
}

/** Why a caller may not do something that needs `need` (Vietnamese source text). */
export function scopeRefusal(need: ApiScope): string {
  return need === "staff"
    ? "Khoá này không có quyền quản lý nhân viên — tạo khoá “Quản lý nhân viên”, hoặc kết nối lại ứng dụng và cho phép quyền đó"
    : need === "operator"
      ? "Khoá này không có quyền điều hành nhân viên — ghép thiết bị điều hành, hoặc tạo khoá “Điều hành nhân viên”"
      : "Khoá này chỉ có quyền xem — tạo khoá “Tạo và huỷ” để gửi lượt";
}
