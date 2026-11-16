import * as Print from "expo-print";
import { fetchSale } from "@/services/sales";
import { buildReceiptHtml } from "@/tools/receipt";

// Opens the system print dialog with the receipt of one sale. t: i18next's t.
export async function printReceipt(saleId, t, locale) {
  const sale = await fetchSale(saleId);
  const labels = {
    header: t("receiptHeader"),
    sale: t("saleNumber", { number: String(sale.number).padStart(4, "0") }),
    total: t("total"),
    refunded: t("refunded"),
    net: t("netTotal"),
    payment: t("paymentMethod"),
    method: t(sale.payment_method === "card" ? "payCard" : "payCash"),
    thanks: t("receiptThanks"),
  };
  await Print.printAsync({ html: buildReceiptHtml(sale, labels, locale) });
}
