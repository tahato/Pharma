import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Alert, ScrollView, StyleSheet, Text, View } from "react-native";
import Badge from "@/components/Badge";
import Button from "@/components/Button";
import Card from "@/components/Card";
import ErrorState from "@/components/ErrorState";
import LoadingState from "@/components/LoadingState";
import ReturnSheet from "@/components/ReturnSheet";
import ScreenHeader from "@/components/ScreenHeader";
import { colors, font, hairline, spacing } from "@/constants/theme";
import { useAuth } from "@/lib/auth";
import { printReceipt } from "@/services/receipt";
import { fetchSale, returnStatus } from "@/services/sales";
import { formatDA } from "@/tools/stock";

const REASON_LABEL = {
  cashier_error: "returnReasonCashier",
  customer_return: "returnReasonCustomer",
  damaged: "returnReasonDamaged",
  other: "returnReasonOther",
};

export default function SaleDetail() {
  const { t, i18n } = useTranslation();
  const { id } = useLocalSearchParams();
  const { isOwner } = useAuth();
  const insets = useSafeAreaInsets();
  const [sheet, setSheet] = useState(null); // "return" | "cancel" | null
  const [printing, setPrinting] = useState(false);
  const { data: sale, isPending, isError, error, refetch } = useQuery({
    queryKey: ["sale", id],
    queryFn: () => fetchSale(id),
  });

  // A sale can span several batches of the same product: show one line per product.
  const lines = [];
  for (const item of sale?.sale_items ?? []) {
    const name = item.products?.name ?? "";
    const existing = lines.find((l) => l.name === name && l.unitPrice === item.unit_price);
    if (existing) existing.quantity += item.quantity;
    else lines.push({ name, quantity: item.quantity, unitPrice: item.unit_price });
  }

  // Owner only (staff cannot read the costs): margin of the units not returned,
  // over the lines whose cost is known.
  const margin = { value: 0, known: 0, unknown: 0 };
  for (const item of sale?.sale_items ?? []) {
    const returnedQty = (item.sale_return_items ?? []).reduce((s, r) => s + r.quantity, 0);
    const qty = item.quantity - returnedQty;
    if (qty <= 0) continue;
    if (item.sale_item_costs) {
      margin.known += 1;
      margin.value += qty * (Number(item.unit_price) - Number(item.sale_item_costs.unit_cost));
    } else {
      margin.unknown += 1;
    }
  }

  const status = sale ? returnStatus(sale) : "none";
  const returned = Number(sale?.returned_total ?? 0);
  const formatWhen = (iso) =>
    new Date(iso).toLocaleString(i18n.language, { dateStyle: "medium", timeStyle: "short" });

  return (
    <View style={styles.screen}>
      <ScreenHeader
        title={sale ? t("saleNumber", { number: String(sale.number).padStart(4, "0") }) : t("saleDetail")}
        subtitle={sale ? formatWhen(sale.created_at) : undefined}
        onBack={() => router.back()}
      />
      {isPending && <LoadingState />}
      {isError && <ErrorState error={error} onRetry={refetch} />}
      {sale && (
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: spacing.lg + insets.bottom }]}>
          <View style={styles.topRow}>
            {sale.seller_name ? (
              <Text style={styles.seller}>{t("soldBy", { name: sale.seller_name })}</Text>
            ) : null}
            <Badge label={t(sale.payment_method === "card" ? "payCard" : "payCash")} />
            {status === "full" && <Badge label={t("saleCancelled")} tone="danger" />}
            {status === "partial" && <Badge label={t("salePartlyReturned")} tone="warning" />}
          </View>
          <Card>
            {lines.map((l, i) => (
              <View key={`${l.name}-${i}`} style={styles.line}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.name}>{l.name}</Text>
                  <Text style={styles.muted}>
                    {l.quantity} x {formatDA(l.unitPrice)}
                  </Text>
                </View>
                <Text style={styles.name}>{formatDA(l.quantity * Number(l.unitPrice))}</Text>
              </View>
            ))}
            <View style={[styles.line, status === "none" && { borderBottomWidth: 0 }]}>
              <Text style={styles.total}>{t("total")}</Text>
              <Text style={styles.total}>{formatDA(sale.total)}</Text>
            </View>
            {status !== "none" && (
              <>
                <View style={styles.line}>
                  <Text style={styles.muted}>{t("refunded")}</Text>
                  <Text style={[styles.name, { color: colors.danger }]}>
                    - {formatDA(returned)}
                  </Text>
                </View>
                <View style={[styles.line, { borderBottomWidth: 0 }]}>
                  <Text style={styles.total}>{t("netTotal")}</Text>
                  <Text style={styles.total}>{formatDA(Number(sale.total) - returned)}</Text>
                </View>
              </>
            )}
          </Card>

          {isOwner && margin.known > 0 && (
            <Card>
              <View style={[styles.line, { borderBottomWidth: 0 }]}>
                <Text style={styles.muted}>{t("marginLabel")}</Text>
                <Text style={[styles.name, { color: margin.value >= 0 ? colors.success : colors.danger }]}>
                  {formatDA(margin.value)}
                </Text>
              </View>
              {margin.unknown > 0 && (
                <Text style={styles.muted}>{t("linesNoCost", { count: margin.unknown })}</Text>
              )}
            </Card>
          )}

          {(sale.sale_returns?.length ?? 0) > 0 && (
            <>
              <Text style={styles.section}>{t("returnsList")}</Text>
              <Card>
                {sale.sale_returns.map((r, i, all) => (
                  <View
                    key={r.id}
                    style={[styles.line, i === all.length - 1 && { borderBottomWidth: 0 }]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.name}>{t(REASON_LABEL[r.reason] ?? "returnItems")}</Text>
                      <Text style={styles.muted}>
                        {formatWhen(r.created_at)}
                        {r.seller_name ? ` · ${r.seller_name}` : ""}
                      </Text>
                      {r.note ? <Text style={styles.muted}>{r.note}</Text> : null}
                    </View>
                    <Text style={styles.name}>- {formatDA(r.refund_total)}</Text>
                  </View>
                ))}
              </Card>
            </>
          )}

          <Button
            title={t("printReceipt")}
            variant="secondary"
            loading={printing}
            onPress={async () => {
              setPrinting(true);
              try {
                await printReceipt(sale.id, t, i18n.language);
              } catch {
                Alert.alert(t("printError"));
              } finally {
                setPrinting(false);
              }
            }}
          />

          {status === "full" ? (
            <Text style={styles.muted}>{t("fullyReturned")}</Text>
          ) : (
            <View style={styles.actions}>
              <Button title={t("returnItems")} variant="secondary" onPress={() => setSheet("return")} />
              <Button title={t("cancelSale")} variant="danger" onPress={() => setSheet("cancel")} />
            </View>
          )}
        </ScrollView>
      )}
      <ReturnSheet
        visible={sheet !== null}
        mode={sheet ?? "return"}
        sale={sale}
        onClose={() => setSheet(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, gap: spacing.md },
  topRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  seller: { fontSize: font.small, color: colors.textSecondary },
  section: { fontSize: font.small, color: colors.textSecondary, marginTop: spacing.sm },
  actions: { gap: spacing.sm, marginTop: spacing.sm },
  line: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: spacing.md,
    borderBottomColor: colors.border,
    borderBottomWidth: hairline,
  },
  name: { fontSize: font.body, fontWeight: "500", color: colors.text },
  muted: { fontSize: font.small, color: colors.textSecondary },
  total: { flex: 1, fontSize: font.title, fontWeight: "500", color: colors.text },
});
