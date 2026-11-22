import { errorKey, errorText } from "@/services/errors";

describe("errorKey", () => {
  test.each([
    [{ message: "insufficient_stock" }, "errInsufficientStock"],
    [{ message: "expiry_required" }, "errExpiryRequired"],
    [{ message: "product_not_found" }, "errProductNotFound"],
    [{ message: "batch_not_found" }, "errBatchNotFound"],
    [{ message: "batch_wrong_product" }, "errBatchWrong"],
    [{ message: "batch_expired" }, "errBatchExpired"],
    [{ message: "batch_insufficient" }, "errBatchInsufficient"],
    [{ message: "return_exceeds_sold" }, "errReturnExceeds"],
    [{ message: "return_not_allowed", code: "42501" }, "errReturnNotAllowed"],
    [{ message: "invalid_reason" }, "errReturnReason"],
    [{ message: "sale_not_found" }, "errSaleNotFound"],
    [{ message: "invalid_payment_method" }, "errPaymentMethod"],
    [{ message: "day_already_closed" }, "errDayClosed"],
    [{ message: "invalid_day" }, "errInvalidDay"],
    [{ message: "invalid_amount" }, "errAmount"],
    [{ message: "supplier_not_found" }, "errSupplierNotFound"],
    [{ message: "invalid_name" }, "errRequired"],
    [{ message: "item_not_found" }, "errItemNotFound"],
    [{ message: "count_already_open" }, "errCountOpen"],
    [{ message: "count_not_open" }, "errCountClosed"],
    [{ message: "count_conflict" }, "errCountConflict"],
    [{ message: 'duplicate key value violates unique constraint "suppliers_name_key"', code: "23505" }, "errSupplierTaken"],
    [{ message: "forbidden" }, "errForbidden"],
    [{ message: "permission denied for table x", code: "42501" }, "errForbidden"],
    [{ message: "duplicate key", code: "23505" }, "errBarcodeTaken"],
    [{ message: "username_taken" }, "errNameTaken"],
    [{ message: "invalid_username" }, "errInvalidUsername"],
    [{ message: "weak_password" }, "errWeakPassword"],
    [{ message: "self_action" }, "errSelfAction"],
    [{ message: "target_is_owner" }, "errTargetOwner"],
    [{ message: "last_owner" }, "errLastOwner"],
    [{ message: "Invalid login credentials" }, "errInvalidLogin"],
    [{ message: "User already registered" }, "errNameTaken"],
    [{ message: "Password should be at least 6 characters." }, "errWeakPassword"],
    [{ message: "Signups not allowed for this instance" }, "errSignupsClosed"],
    [{ message: "email rate limit exceeded" }, "errTooMany"],
    [{ message: "Network request failed" }, "errNetwork"],
    [{ message: "Failed to send a request to the Edge Function" }, "errNetwork"],
    [{ name: "AuthRetryableFetchError", message: "x" }, "errNetwork"],
    [{ message: "something unexpected" }, "errGeneric"],
    [undefined, "errGeneric"],
  ])("%j -> %s", (error, key) => {
    expect(errorKey(error)).toBe(key);
  });
});

describe("errorText", () => {
  const t = (key, vars) => (vars ? `${key}:${vars.name}` : key);
  test("names the product when stock is short", () => {
    expect(errorText(t, { message: "insufficient_stock", details: "Doliprane" })).toBe(
      "errInsufficientStockFor:Doliprane",
    );
  });
  test("falls back to the plain message without a product name", () => {
    expect(errorText(t, { message: "insufficient_stock" })).toBe("errInsufficientStock");
  });
});
