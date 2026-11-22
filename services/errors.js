// Maps Supabase / Postgres errors to translation keys.
// Database functions raise short codes as the error message (see CLAUDE.md).
export function errorKey(error) {
  const message = error?.message ?? "";
  if (
    error?.name === "AuthRetryableFetchError" ||
    /network request failed|failed to fetch|fetch failed|timed out|failed to send a request/i.test(message)
  ) {
    return "errNetwork";
  }
  if (/invalid login credentials/i.test(message)) return "errInvalidLogin";
  if (/user already registered|already been registered/i.test(message)) return "errNameTaken";
  if (/password should be at least|weak.password/i.test(message)) return "errWeakPassword";
  if (/signups not allowed/i.test(message)) return "errSignupsClosed";
  if (/rate limit|too many requests/i.test(message)) return "errTooMany";
  if (/unable to validate email|invalid format/i.test(message)) return "errInvalidUsername";
  if (message === "insufficient_stock") return "errInsufficientStock";
  if (message === "expiry_required") return "errExpiryRequired";
  if (message === "batch_not_found") return "errBatchNotFound";
  if (message === "batch_wrong_product") return "errBatchWrong";
  if (message === "batch_expired") return "errBatchExpired";
  if (message === "batch_insufficient") return "errBatchInsufficient";
  if (message === "product_not_found") return "errProductNotFound";
  if (message === "return_exceeds_sold") return "errReturnExceeds";
  if (message === "return_not_allowed") return "errReturnNotAllowed";
  if (message === "invalid_reason") return "errReturnReason";
  if (message === "sale_not_found") return "errSaleNotFound";
  if (message === "invalid_payment_method") return "errPaymentMethod";
  if (message === "day_already_closed") return "errDayClosed";
  if (message === "invalid_day") return "errInvalidDay";
  if (message === "invalid_amount") return "errAmount";
  if (message === "supplier_not_found") return "errSupplierNotFound";
  if (message === "invalid_name") return "errRequired";
  if (message === "item_not_found") return "errItemNotFound";
  if (message === "count_already_open") return "errCountOpen";
  if (message === "count_not_open") return "errCountClosed";
  if (message === "count_conflict") return "errCountConflict";
  if (/suppliers_name_key/.test(message)) return "errSupplierTaken";
  if (message === "username_taken") return "errNameTaken";
  if (message === "invalid_username") return "errInvalidUsername";
  if (message === "weak_password") return "errWeakPassword";
  if (message === "self_action") return "errSelfAction";
  if (message === "target_is_owner") return "errTargetOwner";
  if (message === "last_owner") return "errLastOwner";
  if (message === "forbidden" || error?.code === "42501") return "errForbidden";
  if (error?.code === "23505") return "errBarcodeTaken";
  return "errGeneric";
}

export function errorText(t, error) {
  const key = errorKey(error);
  if (key === "errInsufficientStock" && error?.details) {
    return t("errInsufficientStockFor", { name: error.details });
  }
  if (key === "errCountConflict" && error?.details) {
    return t("errCountConflictFor", { code: error.details });
  }
  return t(key);
}
