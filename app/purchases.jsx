import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { FlatList, StyleSheet, Text, View } from "react-native";
import Card from "@/components/Card";
import Chip from "@/components/Chip";
import EmptyState from "@/components/EmptyState";
import ErrorState from "@/components/ErrorState";
import LoadingState from "@/components/LoadingState";
import ScreenHeader from "@/components/ScreenHeader";
import { colors, font, spacing } from "@/constants/theme";
import { useAuth } from "@/lib/auth";
import { fetchPurchases, PURCHASES_LIST_LIMIT } from "@/services/purchases";
import { formatDA } from "@/tools/stock";

const PERIODS = [
  { key: "today", label: "periodToday", days: 0 },
  { key: "week", label: "period7", days: 6 },
  { key: "month", label: "periodMonth", days: 29 },
];

// Owner only: deliveries received and what they cost.
export default function Purchases() {
  const { t, i18n } = useTranslation();
  const { isOwner } = useAuth();
  const [period, setPeriod] = useState("month");
  const { days } = PERIODS.find((p) => p.key === period);
  const { data, isPending, isError, error, refetch, isRefetching } = useQuery({
    queryKey: ["purchases", period],
    queryFn: () => fetchPurchases(days),
    enabled: isOwner,
  });

  return (
    <View style={styles.screen}>
      <ScreenHeader title={t("purchases")} onBack={() => router.back()} />
      {!isOwner ? (
        <EmptyState icon="lock-outline" title={t("ownersOnly")} />
      ) : (
        <FlatList
          data={data?.list ?? []}
          keyExtractor={(r) => r.id}
          contentContainerStyle={styles.list}
          ItemSeparatorComponent={() => <View style={{ height: spacing.sm }} />}
          refreshing={isRefetching}
          onRefresh={refetch}
          ListHeaderComponent={
            <View style={styles.header}>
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
              {data && (
                <Text style={styles.summary}>
                  {t("deliveriesCount", { count: data.deliveries })} · {formatDA(data.totalCost)}
                </Text>
              )}
              {data && data.deliveries > PURCHASES_LIST_LIMIT && (
                <Text style={styles.summary}>{t("latestDeliveries", { count: PURCHASES_LIST_LIMIT })}</Text>
              )}
            </View>
          }
          ListEmptyComponent={
            isPending ? (
              <LoadingState />
            ) : isError ? (
              <ErrorState error={error} onRetry={refetch} />
            ) : (
              <EmptyState icon="truck-delivery-outline" title={t("noPurchases")} />
            )
          }
          renderItem={({ item }) => (
            <Card style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>{item.product_name}</Text>
                <Text style={styles.muted}>
                  {new Date(item.received_at).toLocaleDateString(i18n.language, {
                    day: "numeric",
                    month: "short",
                  })}{" "}
                  · {t("boxes", { count: item.quantity })}
                  {item.supplier_name ? ` · ${item.supplier_name}` : ""}
                </Text>
              </View>
              <View style={styles.amount}>
                {item.unit_cost === null ? (
                  <Text style={styles.muted}>{t("costUnknown")}</Text>
                ) : (
                  <>
                    <Text style={styles.name}>{formatDA(item.quantity * item.unit_cost)}</Text>
                    <Text style={styles.muted}>{formatDA(item.unit_cost)} / {t("box")}</Text>
                  </>
                )}
              </View>
            </Card>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  list: { padding: spacing.lg },
  header: { gap: spacing.md, marginBottom: spacing.md },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  summary: { fontSize: font.small, color: colors.textSecondary },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 56 },
  amount: { alignItems: "flex-end" },
  name: { fontSize: font.body, fontWeight: "500", color: colors.text },
  muted: { fontSize: font.small, color: colors.textSecondary },
});
