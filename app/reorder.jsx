import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Print from "expo-print";
import { router } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Pressable, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Badge from "@/components/Badge";
import BottomSheet from "@/components/BottomSheet";
import Button from "@/components/Button";
import Card from "@/components/Card";
import ErrorState from "@/components/ErrorState";
import HeaderMenu from "@/components/HeaderMenu";
import LoadingState from "@/components/LoadingState";
import ManualItemSheet from "@/components/ManualItemSheet";
import ScreenHeader from "@/components/ScreenHeader";
import Stepper from "@/components/Stepper";
import { colors, font, hairline, spacing } from "@/constants/theme";
import { errorText } from "@/services/errors";
import {
  fetchReorderHistory,
  fetchReorderItems,
  fetchReorderList,
  removeItem,
  setOrdered,
  updateItemQuantity,
} from "@/services/reorder";
import { buildReorderHtml, buildReorderText, groupByOrder } from "@/tools/reorder";
import { formatDA, localDateString } from "@/tools/stock";

const LATE_DAYS = 7;

function CheckBox({ checked, onPress }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} style={styles.check}>
      <MaterialCommunityIcons
        name={checked ? "checkbox-marked" : "checkbox-blank-outline"}
        size={26}
        color={checked ? colors.success : colors.textSecondary}
      />
    </Pressable>
  );
}

// One block per supplier; products without a supplier last.
function bySupplier(rows, noSupplier) {
  const sections = [];
  for (const row of rows) {
    const name = row.supplier_name || noSupplier;
    let s = sections.find((x) => x.name === name);
    if (!s) {
      s = { name, rows: [] };
      sections.push(s);
    }
    s.rows.push(row);
  }
  return [
    ...sections.filter((s) => s.name !== noSupplier),
    ...sections.filter((s) => s.name === noSupplier),
  ];
}

// The order list: products to order (suggested from low stock, plus items added by
// hand), ticked as ordered while they wait for the delivery, and a history.
// A delivery received with "Ajouter" closes the line by itself.
export default function Reorder() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const [quantities, setQuantities] = useState({}); // suggested lines: { [product_id]: qty }
  const [adding, setAdding] = useState(false);
  const [showHistory, setShowHistory] = useState(false); // history sheet
  const [barHeight, setBarHeight] = useState(0);

  const suggested = useQuery({ queryKey: ["reorder", "suggested"], queryFn: fetchReorderList });
  const saved = useQuery({ queryKey: ["reorder", "items"], queryFn: fetchReorderItems });
  const history = useQuery({
    queryKey: ["reorder", "history"],
    queryFn: () => fetchReorderHistory(),
    enabled: showHistory,
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["reorder"] });
  const fail = (e) => Alert.alert(t("loadError"), errorText(t, e));
  const tick = useMutation({ mutationFn: setOrdered, onSuccess: refresh, onError: fail });
  const remove = useMutation({ mutationFn: removeItem, onSuccess: refresh, onError: fail });
  const changeQty = useMutation({ mutationFn: updateItemQuantity, onSuccess: refresh, onError: fail });

  const noSupplier = t("noSupplierGroup");
  const suggestedRows = (suggested.data ?? []).map((i) => ({
    key: `p:${i.product_id}`,
    kind: "suggested",
    item: i,
    name: i.product_name,
    supplier_name: i.supplier_name,
    qty: quantities[i.product_id] ?? i.suggested_qty,
  }));
  const manualRows = (saved.data ?? [])
    .filter((i) => i.status === "to_order")
    .map((i) => ({ key: `m:${i.id}`, kind: "manual", item: i, name: i.name, supplier_name: i.supplier_name, qty: i.quantity }));
  const toOrder = [...suggestedRows, ...manualRows];
  const toOrderSections = bySupplier(toOrder, noSupplier);
  const ordered = (saved.data ?? []).filter((i) => i.status === "ordered");

  const known = suggestedRows.filter((r) => r.item.unit_cost !== null);
  const estimate = known.reduce((sum, r) => sum + r.qty * r.item.unit_cost, 0);

  const title = `${t("reorder")} - ${localDateString()}`;
  const groups = groupByOrder(
    toOrder.map((r) => ({
      product_id: r.key,
      product_name: r.name,
      supplier_name: r.supplier_name,
      suggested_qty: r.qty,
    })),
    {},
    noSupplier,
  );

  const share = async () => {
    try {
      await Share.share({ message: buildReorderText(groups, title) });
    } catch {
      Alert.alert(t("exportError"));
    }
  };
  const print = async () => {
    try {
      await Print.printAsync({ html: buildReorderHtml(groups, title) });
    } catch {
      Alert.alert(t("printError"));
    }
  };

  const tickRow = (row) =>
    tick.mutate(
      row.kind === "manual"
        ? { itemId: row.item.id, ordered: true }
        : {
            itemId: null,
            productId: row.item.product_id,
            quantity: row.qty,
            supplierId: row.item.supplier_id,
            ordered: true,
          },
    );

  const confirmDelete = (row) =>
    Alert.alert(
      t(row.kind === "suggested" ? "ignoreAsk" : "deleteLineAsk"),
      t(row.kind === "suggested" ? "ignoreBody" : "deleteLineBody", { name: row.name }),
      [
        { text: t("cancel"), style: "cancel" },
        {
          text: t(row.kind === "suggested" ? "ignore" : "delete"),
          style: "destructive",
          onPress: () =>
            remove.mutate(
              row.kind === "suggested" ? { productId: row.item.product_id } : { itemId: row.item.id },
            ),
        },
      ],
    );

  const confirmDeleteOrdered = (line) =>
    Alert.alert(t("deleteLineAsk"), t("deleteLineBody", { name: line.name }), [
      { text: t("cancel"), style: "cancel" },
      { text: t("delete"), style: "destructive", onPress: () => remove.mutate({ itemId: line.id }) },
    ]);

  const daysWaiting = (iso) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000));
  const day = (iso) => new Date(iso).toLocaleDateString(i18n.language, { day: "numeric", month: "short" });

  const loading = suggested.isPending || saved.isPending;
  const failed = suggested.isError || saved.isError;
  const nothing = !loading && !failed && toOrder.length === 0 && ordered.length === 0;

  return (
    <View style={styles.screen}>
      <ScreenHeader
        title={t("reorder")}
        onBack={() => router.back()}
        right={
          <HeaderMenu
            items={[{ label: t("showHistory"), icon: "history", onPress: () => setShowHistory(true) }]}
          />
        }
      />
      {loading && <LoadingState />}
      {failed && (
        <ErrorState
          error={suggested.error ?? saved.error}
          onRetry={() => {
            suggested.refetch();
            saved.refetch();
          }}
        />
      )}
      {!loading && !failed && (
        <>
          <ScrollView contentContainerStyle={styles.content}>
            {nothing && <Text style={styles.empty}>{t("noReorderBody")}</Text>}

            {toOrderSections.map((section) => (
              <View key={section.name} style={{ gap: spacing.sm }}>
                <Text style={styles.section}>{section.name}</Text>
                <Card>
                  {section.rows.map((row, i) => (
                    <View
                      key={row.key}
                      style={[styles.line, i === section.rows.length - 1 && { borderBottomWidth: 0 }]}
                    >
                      <CheckBox checked={false} onPress={() => tickRow(row)} />
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={styles.name}>{row.name}</Text>
                        {row.kind === "suggested" ? (
                          <Text style={styles.muted}>
                            {t("stockOfMin", { qty: row.item.qty, min: row.item.min_stock })} ·{" "}
                            {t("soldLast30", { count: row.item.sold_30d })}
                          </Text>
                        ) : (
                          <View style={styles.badges}>
                            <Badge label={t("manualItem")} />
                            {row.item.note ? <Text style={styles.muted}>{row.item.note}</Text> : null}
                          </View>
                        )}
                      </View>
                      <Stepper
                        value={row.qty}
                        onChange={(v) => {
                          const next = Math.max(1, v);
                          if (row.kind === "suggested") {
                            setQuantities((q) => ({ ...q, [row.item.product_id]: next }));
                          } else {
                            changeQty.mutate({ itemId: row.item.id, quantity: next });
                          }
                        }}
                      />
                      <Pressable onPress={() => confirmDelete(row)} hitSlop={8} style={styles.check}>
                        <MaterialCommunityIcons name="trash-can-outline" size={22} color={colors.danger} />
                      </Pressable>
                    </View>
                  ))}
                </Card>
              </View>
            ))}
            {known.length > 0 && (
              <Text style={styles.muted}>{t("reorderEstimate", { amount: formatDA(estimate) })}</Text>
            )}

            {ordered.length > 0 && (
              <View style={{ gap: spacing.sm }}>
                <Text style={styles.section}>{t("orderedWaiting")}</Text>
                <Card>
                  {ordered.map((line, i) => {
                    const days = daysWaiting(line.ordered_at);
                    return (
                      <View
                        key={line.id}
                        style={[styles.line, i === ordered.length - 1 && { borderBottomWidth: 0 }]}
                      >
                        <CheckBox
                          checked
                          onPress={() => tick.mutate({ itemId: line.id, ordered: false })}
                        />
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text style={styles.name}>{line.name}</Text>
                          <Text style={styles.muted}>
                            {t("boxes", { count: line.quantity })}
                            {line.supplier_name ? ` · ${line.supplier_name}` : ""}
                            {line.ordered_by_name ? ` · ${line.ordered_by_name}` : ""}
                          </Text>
                          <View style={styles.badges}>
                            <Badge
                              label={t("waitingDays", { count: days })}
                              tone={days >= LATE_DAYS ? "danger" : "primary"}
                            />
                            {line.is_manual && <Badge label={t("manualItem")} />}
                          </View>
                        </View>
                        <Pressable onPress={() => confirmDeleteOrdered(line)} hitSlop={8} style={styles.check}>
                          <MaterialCommunityIcons name="trash-can-outline" size={22} color={colors.danger} />
                        </Pressable>
                      </View>
                    );
                  })}
                </Card>
                <Text style={styles.muted}>{t("orderedHint")}</Text>
              </View>
            )}

          </ScrollView>
          {toOrder.length > 0 && (
            <View
              style={[styles.bottom, { paddingBottom: spacing.md + insets.bottom }]}
              onLayout={(e) => setBarHeight(e.nativeEvent.layout.height)}
            >
              <Button title={t("shareList")} onPress={share} />
              <Button title={t("printList")} variant="secondary" onPress={print} />
            </View>
          )}
          <Pressable
            style={[
              styles.fab,
              { bottom: (toOrder.length > 0 ? barHeight : insets.bottom) + spacing.lg },
            ]}
            onPress={() => setAdding(true)}
          >
            <MaterialCommunityIcons name="plus" size={28} color={colors.onPrimary} />
          </Pressable>
        </>
      )}
      <ManualItemSheet visible={adding} onClose={() => setAdding(false)} />
      <BottomSheet visible={showHistory} onClose={() => setShowHistory(false)}>
        <Text style={styles.sheetTitle}>{t("orderHistory")}</Text>
        {history.isPending && <LoadingState />}
        {history.isError && <ErrorState error={history.error} onRetry={history.refetch} />}
        {history.data?.length === 0 && <Text style={styles.muted}>{t("noOrderHistory")}</Text>}
        {history.data?.map((h, i, all) => (
          <View key={h.id} style={[styles.line, i === all.length - 1 && { borderBottomWidth: 0 }]}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.name}>{h.name}</Text>
              <Text style={styles.muted}>
                {t("boxes", { count: h.quantity })}
                {h.supplier_name ? ` · ${h.supplier_name}` : ""}
              </Text>
              <Text style={styles.muted}>
                {h.ordered_at ? `${t("orderedOn", { date: day(h.ordered_at) })} · ` : ""}
                {day(h.closed_at)}
                {h.closed_by_name ? ` · ${h.closed_by_name}` : ""}
              </Text>
            </View>
            <Badge
              label={t(h.status === "received" ? "orderReceived" : "orderCancelled")}
              tone={h.status === "received" ? "success" : "warning"}
            />
          </View>
        ))}
        <Button title={t("close")} variant="secondary" onPress={() => setShowHistory(false)} />
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg, paddingBottom: 96, gap: spacing.md },
  sheetTitle: { fontSize: font.title, fontWeight: "500", color: colors.text },
  fab: {
    position: "absolute",
    right: spacing.lg,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    elevation: 4,
  },
  section: { fontSize: font.small, color: colors.textSecondary },
  line: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.md,
    borderBottomColor: colors.border,
    borderBottomWidth: hairline,
  },
  check: { minWidth: 36, minHeight: 36, alignItems: "center", justifyContent: "center" },
  badges: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: spacing.xs },
  name: { fontSize: font.body, fontWeight: "500", color: colors.text },
  muted: { fontSize: font.small, color: colors.textSecondary },
  empty: { fontSize: font.body, color: colors.textSecondary, textAlign: "center", paddingVertical: spacing.xl },
  bottom: {
    backgroundColor: colors.surface,
    borderTopColor: colors.border,
    borderTopWidth: hairline,
    padding: spacing.md,
    gap: spacing.sm,
  },
});
