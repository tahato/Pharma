import { useQuery } from "@tanstack/react-query";
import * as Print from "expo-print";
import { router } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Button from "@/components/Button";
import Card from "@/components/Card";
import Chip from "@/components/Chip";
import EmptyState from "@/components/EmptyState";
import ErrorState from "@/components/ErrorState";
import LoadingState from "@/components/LoadingState";
import ScreenHeader from "@/components/ScreenHeader";
import { colors, font, hairline, spacing } from "@/constants/theme";
import { useAuth } from "@/lib/auth";
import { shareCsv } from "@/services/exportFile";
import { fetchReport, fetchSalesForExport } from "@/services/reports";
import { toCsv } from "@/tools/csv";
import { periodStart } from "@/tools/period";
import { buildReportHtml } from "@/tools/reportHtml";
import { formatDA, localDateString } from "@/tools/stock";

const PERIODS = [
  { key: "today", label: "periodToday", days: 0 },
  { key: "week", label: "period7", days: 6 },
  { key: "month", label: "periodMonth", days: 29 },
];

const LOSS_LABEL = {
  expired: "lossExpired",
  adjustment: "lossAdjustment",
  inventory: "lossInventory",
  damaged_return: "lossDamagedReturn",
};

function Line({ label, value, last }) {
  return (
    <View style={[styles.line, last && { borderBottomWidth: 0 }]}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

// Owner only: net sales, margin, best sellers and losses for a period, with a CSV
// of the sales and a printable (PDF) report.
export default function Reports() {
  const { t, i18n } = useTranslation();
  const { isOwner } = useAuth();
  const insets = useSafeAreaInsets();
  const [period, setPeriod] = useState("month");
  const [busy, setBusy] = useState(null); // "csv" | "pdf" | null
  const { days } = PERIODS.find((p) => p.key === period);

  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ["reports", period],
    queryFn: () => fetchReport(days),
    enabled: isOwner,
  });

  const periodText = () => {
    const from = new Date(periodStart(days)).toLocaleDateString(i18n.language);
    const to = new Date().toLocaleDateString(i18n.language);
    return from === to ? from : `${from} - ${to}`;
  };

  const exportCsv = async () => {
    setBusy("csv");
    try {
      const decimal = i18n.language === "fr" ? "," : ".";
      const rows = await fetchSalesForExport(days);
      const csv = toCsv(
        rows,
        [
          { header: t("csvNumber"), value: (r) => r.number },
          { header: t("csvDate"), value: (r) => new Date(r.created_at).toLocaleString(i18n.language) },
          { header: t("csvSeller"), value: (r) => r.seller_name ?? "" },
          { header: t("paymentMethod"), value: (r) => t(r.payment_method === "card" ? "payCard" : "payCash") },
          { header: t("total"), value: (r) => Number(r.total) },
          { header: t("refunded"), value: (r) => Number(r.returned_total) },
          { header: t("netTotal"), value: (r) => Number(r.total) - Number(r.returned_total) },
        ],
        decimal,
      );
      await shareCsv(`ventes-${localDateString()}.csv`, csv);
    } catch {
      Alert.alert(t("exportError"));
    } finally {
      setBusy(null);
    }
  };

  const printReport = async () => {
    setBusy("pdf");
    try {
      const html = buildReportHtml(data, {
        title: t("reports"),
        period: periodText(),
        netSales: t("netSales"),
        salesCount: t("salesCount", { count: data.sales.count }),
        margin: t("marginLabel"),
        refunds: t("refunded"),
        returnsCount: t("returnsCount", { count: data.returnsCount }),
        purchases: t("purchases"),
        deliveriesCount: t("deliveriesCount", { count: data.deliveries }),
        topProducts: t("topProducts"),
        product: t("product"),
        units: t("units"),
        revenue: t("revenue"),
        losses: t("losses"),
        lossKind: t("lossKind"),
        costValue: t("costValue"),
        lossKinds: Object.fromEntries(Object.entries(LOSS_LABEL).map(([k, v]) => [k, t(v)])),
      });
      await Print.printAsync({ html });
    } catch {
      Alert.alert(t("printError"));
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.screen}>
      <ScreenHeader title={t("reports")} onBack={() => router.back()} />
      {!isOwner ? (
        <EmptyState icon="lock-outline" title={t("ownersOnly")} />
      ) : (
        <View style={{ flex: 1 }}>
          <View style={styles.chips}>
            {PERIODS.map((p) => (
              <Chip
                key={p.key}
                label={t(p.label)}
                selected={period === p.key}
                onPress={() => setPeriod(p.key)}
              />
            ))}
          </View>
          {isPending && <LoadingState />}
          {isError && <ErrorState error={error} onRetry={refetch} />}
          {data && (
            <ReportBody
              data={data}
              t={t}
              busy={busy}
              onCsv={exportCsv}
              onPdf={printReport}
              bottom={spacing.lg + insets.bottom}
            />
          )}
        </View>
      )}
    </View>
  );
}

function ReportBody({ data, t, busy, onCsv, onPdf, bottom }) {
  const { sales, profit } = data;
  return (
    <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottom }]}>
      <Card>
        <Line
          label={t("netSales")}
          value={`${t("salesCount", { count: sales.count })} · ${formatDA(sales.total)}`}
        />
        <Line label={t("marginLabel")} value={formatDA(profit.margin)} />
        {profit.linesWithoutCost > 0 && (
          <Text style={styles.muted}>{t("linesNoCost", { count: profit.linesWithoutCost })}</Text>
        )}
        <Line
          label={t("refunded")}
          value={`${t("returnsCount", { count: data.returnsCount })} · ${formatDA(data.refunded)}`}
        />
        <Line
          label={t("purchases")}
          value={`${t("deliveriesCount", { count: data.deliveries })} · ${formatDA(data.purchasesCost)}`}
          last
        />
      </Card>

      <Text style={styles.section}>{t("topProducts")}</Text>
      <Card>
        {data.top.length === 0 && <Text style={styles.muted}>{t("noSales")}</Text>}
        {data.top.map((p, i) => (
          <View key={p.id} style={[styles.line, i === data.top.length - 1 && { borderBottomWidth: 0 }]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{p.name}</Text>
              <Text style={styles.muted}>
                {t("unitsSold", { count: p.units })} · {formatDA(p.revenue)}
              </Text>
            </View>
            <Text style={styles.value}>{formatDA(p.margin)}</Text>
          </View>
        ))}
      </Card>

      <Text style={styles.section}>{t("losses")}</Text>
      <Card>
        {data.losses.map((l, i) => (
          <View key={l.kind} style={[styles.line, i === data.losses.length - 1 && { borderBottomWidth: 0 }]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{t(LOSS_LABEL[l.kind])}</Text>
              <Text style={styles.muted}>{t("boxes", { count: l.units })}</Text>
            </View>
            <Text style={styles.value}>{formatDA(l.costValue)}</Text>
          </View>
        ))}
      </Card>
      {data.losses.some((l) => l.linesWithoutCost > 0) && (
        <Text style={styles.muted}>{t("lossNoCostNote")}</Text>
      )}

      <Button title={t("exportSalesCsv")} variant="secondary" onPress={onCsv} loading={busy === "csv"} />
      <Button title={t("printReport")} variant="secondary" onPress={onPdf} loading={busy === "pdf"} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  chips: { flexDirection: "row", gap: spacing.sm, padding: spacing.lg, paddingBottom: 0 },
  content: { padding: spacing.lg, gap: spacing.md },
  section: { fontSize: font.small, color: colors.textSecondary, marginTop: spacing.sm },
  line: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
    paddingVertical: spacing.md,
    borderBottomColor: colors.border,
    borderBottomWidth: hairline,
  },
  label: { fontSize: font.body, color: colors.text, flex: 1 },
  value: { fontSize: font.body, fontWeight: "500", color: colors.text },
  name: { fontSize: font.body, fontWeight: "500", color: colors.text },
  muted: { fontSize: font.small, color: colors.textSecondary },
});
